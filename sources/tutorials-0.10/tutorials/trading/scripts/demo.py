#!/usr/bin/env python3
# Copyright 2026 The Drasi Authors.
# Licensed under the Apache License, Version 2.0.
"""Run the existing sibling Server Trading application on an isolated local database."""

import argparse
import json
import os
from pathlib import Path
import re
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import time
import uuid
from urllib.error import URLError
from urllib.request import Request, urlopen


TUTORIAL = Path(__file__).resolve().parents[1]
LEARNING = TUTORIAL.parents[1]
SERVER = LEARNING.parent / "drasi-server"
EXAMPLE = SERVER / "examples/trading"
APP = EXAMPLE / "app"
STATE = TUTORIAL / ".runtime"
INSTANCE = "trading-server"
# The app's SSE reaction, which streams every Trading query to the dashboard.
TRADING_REACTION = "sse-stream"
TRADING_QUERY_NAMES = {
    "watchlist-query", "portfolio-query", "top-gainers-query", "top-losers-query",
    "high-volume-query", "price-ticker-query", "sector-performance-query",
    "portfolio-summary-query", "active-orders-query", "stale-orders-query",
    "expiring-orders-query",
}
TRADING_SOURCE_NAMES = {"postgres-stocks", "postgres-broker", "price-feed"}
PLUGINS = (
    "drasi-continuous-model-query",
    "drasi-source-postgres", "drasi-bootstrap-provider-postgres",
    "drasi-source-http", "drasi-bootstrap-provider-http", "drasi-reaction-sse",
)


def command(args, *, cwd=EXAMPLE, env=None, data=None):
    return subprocess.run(
        list(map(str, args)), cwd=cwd, env=env, input=data,
        text=True, capture_output=True, check=True, timeout=600,
    ).stdout.strip()


def local_build():
    sys.path.insert(0, str(LEARNING / "scripts"))
    import local_build as shared
    return shared


def build():
    if (STATE / "server.lock").exists():
        raise RuntimeError("Stop this tutorial before rebuilding; server.lock is present")
    local_build().build(STATE, PLUGINS, server_repo=SERVER)
    binary, plugins = local_build().verified_build(STATE, PLUGINS)
    print("Building the @drasi/react package and type-checking the Trading app...", flush=True)
    command(["npm", "run", "build"], cwd=SERVER / "dev-tools/react")
    command([APP / "node_modules/.bin/tsc", "--noEmit"], cwd=APP)
    print(f"Matching local Trading build ready: {binary}")


def verified_build():
    return local_build().verified_build(STATE, PLUGINS)


def server_config(port, app_origin):
    """The example's sources-only configuration, bound to loopback on `port`,
    allowing cross-origin requests only from the app at `app_origin`."""
    text = (EXAMPLE / "server/trading-sources-only.yaml").read_text()
    if "        id: trading-server\n" not in text or re.search(r"^      (continuousModels|reactions):", text, re.M):
        raise RuntimeError("Trading server configuration must declare only the trading-server sources")
    for pattern, value in ((r"^host: .*$", "host: 127.0.0.1"), (r"^port: .*$", f"port: {int(port)}"),
                           (r"^persistConfig: .*$", "persistConfig: false"),
                           (r"^corsAllowedOrigins: .*$", f"corsAllowedOrigins: [{json.dumps(app_origin)}]")):
        text, count = re.subn(pattern, value, text, flags=re.M)
        if count != 1:
            raise RuntimeError(f"Expected one top-level {value.split(':')[0]} setting in the Trading configuration")
    return text


def request(url, body=None, method=None):
    req = Request(url, data=None if body is None else json.dumps(body).encode(),
                  headers={"Content-Type": "application/json"}, method=method)
    with urlopen(req, timeout=10) as response:
        return json.load(response)


def available_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def wait_for(description, check, children=(), timeout=60):
    deadline = time.monotonic() + timeout
    last_error = None
    while time.monotonic() < deadline:
        for name, process, _log in children:
            if process.poll() is not None:
                raise RuntimeError(f"{name} exited with {process.returncode}; inspect its run log")
        try:
            if check():
                print(f"Ready: {description}", flush=True)
                return
        except (URLError, ConnectionError, TimeoutError) as error:
            last_error = error
        time.sleep(0.2)
    raise RuntimeError(f"Timed out waiting for {description}; last connection error: {last_error}")


def runtime_ready(body):
    return (body.get("success") is True
            and body.get("data", {}).get("instanceId") == INSTANCE
            and body["data"].get("running") is True)


def components(server_url):
    """Name -> component identity, role, kind, query flag and status from the runtime."""
    body = request(server_url + f"/api/v1/instances/{INSTANCE}/runtime")
    if not runtime_ready(body):
        raise RuntimeError(f"Expected {INSTANCE} to be running: {body}")
    return {item["name"]: item for item in body["data"]["components"] if not item.get("owner")}


def trading_ready(server_url):
    """True once the app's queries and SSE reaction are merged and every query runs."""
    current = components(server_url)
    queries = {name for name, item in current.items()
               if item["role"] == "continuousModel" and item.get("continuousQuery") is True}
    failed = sorted(name for name in queries if current[name]["status"] == "Error")
    if failed:
        raise RuntimeError(f"Trading queries failed: {failed}")
    return (TRADING_QUERY_NAMES <= queries and TRADING_SOURCE_NAMES <= set(current)
            and TRADING_REACTION in current
            and all(current[name]["status"] == "Running"
                    for name in (*TRADING_QUERY_NAMES, *TRADING_SOURCE_NAMES, TRADING_REACTION)))


def snapshot(sse_url, query, timeout=60):
    """The current rows of `query`, from an SSE reaction's snapshot route."""
    deadline = time.monotonic() + timeout
    while True:
        try:
            with urlopen(f"{sse_url}/snapshot/{query}", timeout=10) as response:
                return [change["after"] for change in json.load(response)]
        except URLError as error:
            if getattr(error, "code", None) not in (None, 404, 429, 503) or time.monotonic() >= deadline:
                raise RuntimeError(f"Snapshot of {query} failed: {error}") from error
            time.sleep(0.25)


def run(no_prices):
    binary, plugins = verified_build()
    STATE.mkdir(parents=True, exist_ok=True)
    lock = STATE / "server.lock"
    # One foreground owner; never infer permission to take over another run.
    with lock.open("x") as stream:
        stream.write(str(os.getpid()))
    children = []
    container = None
    work = Path(tempfile.mkdtemp(prefix="run-", dir=STATE))

    def interrupt(_signum, _frame):
        raise KeyboardInterrupt

    previous_termination = signal.signal(signal.SIGTERM, interrupt)
    try:
        ports = {}
        while len(ports) < 5:
            candidate = available_port()
            if candidate not in ports.values():
                ports[("server", "source", "sse", "api", "app")[len(ports)]] = candidate
        urls = {name: f"http://127.0.0.1:{number}" for name, number in ports.items()}
        container = command([
            "podman", "run", "--detach", "--name", f"trading-tutorial-{work.name}",
            "--label", f"drasi.tutorial.trading={work.name}",
            "--publish", "127.0.0.1::5432", "--tmpfs", "/var/lib/postgresql/data:rw",
            "--env", "POSTGRES_DB=trading_demo", "--env", f"POSTGRES_PASSWORD={secrets.token_hex(24)}",
            "docker.io/library/postgres:16-alpine", "-c", "wal_level=logical",
            "-c", "max_replication_slots=32", "-c", "max_wal_senders=32",
        ])
        if len(container) != 64 or any(char not in "0123456789abcdef" for char in container):
            raise RuntimeError("Podman did not return a concrete owned container ID")

        def postgres_ready():
            result = subprocess.run(["podman", "exec", container, "pg_isready",
                                     "-h", "127.0.0.1", "-U", "postgres"],
                                    capture_output=True, timeout=10)
            return result.returncode == 0

        wait_for("fresh PostgreSQL", postgres_ready)
        command(["podman", "exec", "-i", container, "psql", "-X", "-q",
                 "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "trading_demo"],
                data=(EXAMPLE / "database/init.sql").read_text())
        address = command(["podman", "port", container, "5432/tcp"])
        if not address.startswith("127.0.0.1:"):
            raise RuntimeError(f"PostgreSQL must be loopback-only, got {address}")
        password = secrets.token_hex(24)
        command(["podman", "exec", "-i", container, "psql", "-X", "-q",
                 "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "trading_demo"],
                data=f"ALTER USER drasi_user PASSWORD '{password}';")
        env = {**os.environ,
               "POSTGRES_HOST": "127.0.0.1", "POSTGRES_PORT": address.rsplit(":", 1)[1],
               "POSTGRES_DB": "trading_demo", "POSTGRES_USER": "drasi_user", "POSTGRES_PASSWORD": password,
               "TRADING_STOCKS_SLOT": "drasi_trading_slot", "TRADING_STOCKS_PUBLICATION": "drasi_trading_pub",
               "TRADING_BROKER_SLOT": "drasi_broker_slot", "TRADING_BROKER_PUBLICATION": "drasi_broker_pub",
               "TRADING_API_HOST": "127.0.0.1", "TRADING_API_PORT": str(ports["api"]),
               "TRADING_SNAPSHOT_URL": urls["api"] + "/api/initial-prices",
               "DRASI_HTTP_PRICE_FEED_HOST": "127.0.0.1", "DRASI_HTTP_PRICE_FEED_PORT": str(ports["source"]),
               "DRASI_SERVER_URL": urls["server"], "DRASI_INSTANCE_ID": INSTANCE,
               "TRADING_PRICE_SOURCE_URL": urls["source"],
               "VITE_DRASI_SERVER_URL": urls["server"], "VITE_TRADING_API_URL": urls["api"],
               "VITE_TRADING_SSE_HOST": "127.0.0.1", "VITE_TRADING_SSE_PORT": str(ports["sse"]),
               "VITE_TRADING_SSE_URL": urls["sse"] + "/events",
               "VITE_TRADING_APP_ORIGIN": urls["app"]}

        def start(name, args, cwd=work):
            log = (work / f"{name}.log").open("w")
            process = subprocess.Popen(list(map(str, args)), cwd=cwd, env=env,
                                       stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
            children.append((name, process, log))

        start("trading-api", [sys.executable, EXAMPLE / "mock-generator/trading_api.py"])
        wait_for("Trading API", lambda: request(urls["api"] + "/health")["status"] == "healthy", children)
        config_path = work / "server.yaml"
        config_path.write_text(server_config(ports["server"], urls["app"]))
        start("server", [binary, "--config", config_path, "--plugins-dir", plugins, "--skip-verification"])
        wait_for("trading-server running",
                 lambda: runtime_ready(request(urls["server"] + f"/api/v1/instances/{INSTANCE}/runtime")),
                 children)
        # The app merges its eleven queries and SSE reaction into the instance.
        setup = command(["node", "--import", "tsx", "scripts/qualify-setup.ts"], cwd=APP, env=env)
        (work / "app-setup.log").write_text(setup + "\n")
        wait_for("Trading queries and SSE reaction running", lambda: trading_ready(urls["server"]),
                 children, timeout=180)
        start("app", ["node", APP / "node_modules/vite/bin/vite.js",
                      "--host", "127.0.0.1", "--port", ports["app"], "--strictPort"], cwd=APP)

        def app_ready():
            with urlopen(urls["app"], timeout=5) as response:
                return response.status == 200

        wait_for("Trading dashboard", app_ready, children)
        identities = {name: item["id"] for name, item in components(urls["server"]).items()}
        if not no_prices:
            start("prices", [sys.executable, EXAMPLE / "mock-generator/simple_price_generator.py"])
        (work / "endpoints.json").write_text(json.dumps(
            {"instance": INSTANCE, "urls": urls, "container": container, "owner_pid": os.getpid(),
             "components": identities,
             "random_prices": not no_prices}, indent=2) + "\n")
        print(f"\nDashboard: {urls['app']}\nRun directory: {work}\n"
              "Ctrl+C stops only this run and removes its disposable database. Logs are retained.", flush=True)
        while True:
            for name, process, _log in children:
                if process.poll() is not None:
                    raise RuntimeError(f"{name} exited with {process.returncode}; see {work / (name + '.log')}")
            time.sleep(1)
    except KeyboardInterrupt:
        print("\nStopping owned Trading run...", flush=True)
    finally:
        failures = []
        for name, process, log in reversed(children):
            try:
                if process.poll() is None:
                    process.terminate()
                    process.wait(timeout=60)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=10)
                failures.append(f"{name} required forced termination")
            finally:
                log.close()
        if container and len(container) == 64 and all(char in "0123456789abcdef" for char in container):
            try:
                command(["podman", "rm", "--force", container])
            except subprocess.CalledProcessError as error:
                failures.append(f"Owned database cleanup failed: {error.stderr}")
        lock.unlink()
        signal.signal(signal.SIGTERM, previous_termination)
        if failures:
            raise RuntimeError("; ".join(failures))


def verify(work):
    record = json.loads((work / "endpoints.json").read_text())
    if not trading_ready(record["urls"]["server"]):
        raise RuntimeError("Expected all eleven Trading queries and the SSE reaction to be Running")
    observations = {query: snapshot(record["urls"]["sse"], query) for query in sorted(TRADING_QUERY_NAMES)}
    if len(observations["price-ticker-query"]) != 50 or len(observations["portfolio-query"]) != 8:
        raise RuntimeError("Expected full 50-price seed and eight demo positions before editing")
    if len(observations["portfolio-summary-query"]) != 1:
        raise RuntimeError("Portfolio summary must contain one authoritative current row")
    (work / "snapshots.json").write_text(json.dumps(observations, indent=2) + "\n")
    print(f"All eleven queries running; full initial snapshots saved to {work / 'snapshots.json'}")


def graph(work):
    record = json.loads((work / "endpoints.json").read_text())
    api = record["urls"]["server"] + f"/api/v1/instances/{INSTANCE}"
    definition, runtime = request(api + "/definition"), request(api + "/runtime")
    if definition.get("success") is not True or runtime.get("success") is not True:
        raise RuntimeError(f"Could not read the instance: {definition} {runtime}")
    sys.path.insert(0, str(LEARNING / "scripts"))
    import graph_view
    print(graph_view.render(definition["data"], runtime["data"], INSTANCE))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("build", help="Build matching local Server, plugins and the React package")
    runner = actions.add_parser("run", help="Run the real app against fresh isolated Podman data")
    runner.add_argument("--no-prices", action="store_true", help="Keep bootstrap prices for deterministic exercises")
    checker = actions.add_parser("verify", help="Read and save the initial real query snapshots")
    checker.add_argument("run_directory", type=Path)
    grapher = actions.add_parser("graph", help="Print the running instance's components and connections")
    grapher.add_argument("run_directory", type=Path)
    args = parser.parse_args()
    if args.action == "build":
        build()
    elif args.action == "run":
        run(args.no_prices)
    elif args.action == "graph":
        graph(args.run_directory.resolve())
    else:
        verify(args.run_directory.resolve())


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        print(f"{Path(error.cmd[0]).name} failed (exit {error.returncode}):\n{error.stderr}", file=sys.stderr)
        sys.exit(1)
    except (OSError, ValueError, RuntimeError) as error:
        print(f"Trading tutorial failed: {error}", file=sys.stderr)
        sys.exit(1)
