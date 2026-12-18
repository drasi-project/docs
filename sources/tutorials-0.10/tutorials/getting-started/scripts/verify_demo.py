#!/usr/bin/env python3
# Copyright 2026 The Drasi Authors. Licensed under the Apache License, Version 2.0.
"""Execute the eight-step walkthrough on fresh owned data, including durable restart."""

import argparse
import json
import os
import queue
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid

import demo


def wait_for(description, predicate, timeout=60):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        try:
            last = predicate()
            if last:
                return last
        except (urllib.error.URLError, TimeoutError, RuntimeError) as error:
            last = str(error)
        time.sleep(0.5)
    raise AssertionError(f"{description} not satisfied within {timeout}s; last result: {last!r}")


def selected(query, **values):
    return [row for row in demo.snapshot(query)
            if all(str(row.get(key)) == str(value) for key, value in values.items())]


def add(collection, name):
    demo.api(collection, method="POST", yaml=(demo.TUTORIAL / f"configs/{name}.yaml").read_text())
    wait_for(f"{name} running", lambda: demo.statuses().get(name) == "Running")


def location(identifier, name, place, status="online", operation="insert"):
    demo.push({"operation": operation, "element": {
        "type": "node", "id": identifier, "labels": ["UserLocation"],
        "properties": {"name": name, "location": place, "status": status},
    }})


def stop(process):
    if process.poll() is None:
        process.send_signal(signal.SIGTERM)
        try:
            process.wait(timeout=60)
        except subprocess.TimeoutExpired as error:
            process.kill()
            process.wait()
            raise RuntimeError("Owned process did not stop normally") from error
    if process.returncode not in (0, 130, -signal.SIGINT, -signal.SIGTERM):
        raise RuntimeError(f"Owned process exited with {process.returncode}")


class Stream:
    """Run `demo.py stream` and also read its reaction's event stream."""

    def __init__(self, query, directory):
        self.query = query
        self.directory = directory
        self.frames = queue.Queue()
        self.received = []
        self.response = None
        self.stopping = threading.Event()

    def __enter__(self):
        self.log = (self.directory / f"{self.query}-cli.log").open("w")
        self.process = subprocess.Popen(
            [sys.executable, str(demo.TUTORIAL / "scripts/demo.py"), "stream", self.query],
            stdout=self.log, stderr=subprocess.STDOUT, env=os.environ.copy(), cwd=demo.TUTORIAL,
        )
        try:
            def connect():
                if self.process.poll() is not None:
                    raise AssertionError(f"CLI exited; see {self.log.name}")
                self.response = urllib.request.urlopen(
                    f"http://127.0.0.1:{os.environ['SSE_PORT']}/events", timeout=120)
                return self.response
            wait_for("SSE connection", connect)
            wait_for("CLI snapshot", lambda: "Changes follow" in
                     (self.directory / f"{self.query}-cli.log").read_text())
            self.thread = threading.Thread(target=self.read, daemon=True)
            self.thread.start()
            return self
        except BaseException:
            stop(self.process)
            self.log.close()
            raise

    def read(self):
        try:
            for raw in self.response:
                if self.stopping.is_set():
                    break
                line = raw.decode().strip()
                if not line.startswith("data:"):
                    continue
                body = json.loads(line[5:].strip())
                if body.get("type") == "heartbeat":
                    continue
                if body["output"]["alias"] != self.query or not isinstance(body.get("changes"), list):
                    raise AssertionError(f"Unexpected SSE frame: {body}")
                self.received.append(body)
                self.frames.put(body)
        except (OSError, ValueError, KeyError, AttributeError, AssertionError) as error:
            if not self.stopping.is_set():
                self.frames.put(error)

    def change(self, description, predicate, timeout=60):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                body = self.frames.get(timeout=max(0.01, deadline - time.monotonic()))
            except queue.Empty:
                break
            if isinstance(body, Exception):
                raise body
            for change in body["changes"]:
                if predicate(change):
                    if not change.get("identity", {}).get("id"):
                        raise AssertionError(f"Missing row identity: {change}")
                    return change
        raise AssertionError(f"No SSE change for {description}; frames: {self.received}")

    def __exit__(self, *_):
        self.stopping.set()
        try:
            stop(self.process)
            self.thread.join(timeout=5)
            self.response.close()
            wait_for("CLI removes its temporary reaction",
                     lambda: not any(name.startswith("sse-cli-") for name in demo.statuses()))
        finally:
            self.log.close()
            (self.directory / f"{self.query}-events.json").write_text(
                json.dumps(self.received, indent=2) + "\n")


def refusal(path, text, method="POST"):
    """Send the YAML `text` and return the Server's 400 refusal body; fail if accepted."""
    try:
        demo.api(path, method=method, yaml=text)
    except RuntimeError as error:
        message = str(error)
        if ": HTTP 400: " not in message:
            raise
        return json.loads(message.split(": HTTP 400: ", 1)[1])
    raise AssertionError(f"{method} {path} accepted:\n{text}")


def issues(refused):
    return [(issue["location"], issue.get("rule")) for issue in refused["issues"]]


def exported_definition():
    """The instance's definition as YAML, as the reader exports it in Step 8."""
    url = f"http://127.0.0.1:{os.environ['SERVER_PORT']}/api/v1/instances/{demo.INSTANCE}/definition"
    request = urllib.request.Request(url, headers={"Accept": "application/yaml"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read().decode()


def edit(text, old, new):
    """Make the same text edit as the reader in Step 8."""
    if text.count(old) != 1:
        raise AssertionError(f"Expected exactly one {old!r} in:\n{text}")
    return text.replace(old, new)


def converged():
    runtime = demo.api("runtime")
    components = [item for item in runtime["components"] if not item.get("owner")]
    return runtime["converged"] and all(item["status"] == "Running" for item in components) and runtime


def free_ports():
    probes = []
    try:
        for _ in range(5):
            probe = socket.socket()
            probe.bind(("127.0.0.1", 0))
            probes.append(probe)
        return [str(probe.getsockname()[1]) for probe in probes]
    finally:
        for probe in probes:
            probe.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-id", default=f"getting-started-check-{uuid.uuid4().hex[:10]}")
    args = parser.parse_args()
    os.environ["DRASI_RUN_ID"] = args.run_id
    for key, port in zip(("POSTGRES_PORT", "SERVER_PORT", "SSE_PORT", "HTTP_PORT", "VIEWER_PORT"),
                         free_ports()):
        os.environ[key] = port
    demo.environment()
    directory = demo.state()
    if directory.exists():
        raise RuntimeError(f"Acceptance requires a new run directory: {directory}")
    demo.local_build().verified_build(demo.build_state(), demo.PLUGINS)
    demo.cli_build(verify=True)
    directory.mkdir(parents=True)
    checks = []
    server = None
    logs = []

    def passed(name):
        checks.append(name)
        print(f"PASS: {name}", flush=True)

    def launch(name):
        log = (directory / name).open("w")
        logs.append(log)
        process = subprocess.Popen(
            [sys.executable, str(demo.TUTORIAL / "scripts/demo.py"), "start"],
            stdout=log, stderr=subprocess.STDOUT, env=os.environ.copy(), cwd=demo.TUTORIAL)
        def ready():
            if process.poll() is not None:
                raise AssertionError(f"Server exited; see {log.name}")
            return "READY:" in (directory / name).read_text()
        try:
            wait_for("Server readiness", ready, 180)
        except BaseException:
            stop(process)
            raise
        return process

    error = None
    try:
        demo.database()
        server = launch("server.log")
        wait_for("four bootstrap rows", lambda: len(demo.snapshot("all-messages")) == 4)
        passed("step 3: four Message rows read through a temporary SSE reaction")

        with Stream("all-messages", directory) as stream:
            demo.sql("""INSERT INTO "Message" ("From","Message") VALUES ('You','My first message!');""")
            added = stream.change("insert", lambda c: c["operation"] == "ADD" and c["after"]["From"] == "You")
            demo.sql("""UPDATE "Message" SET "Message"='My first UPDATED message!' WHERE "From"='You';""")
            updated = stream.change("update", lambda c: c["operation"] == "REPLACE"
                                    and c["after"]["From"] == "You")
            assert updated["before"]["Message"] == "My first message!", updated
            assert updated["after"]["Message"] == "My first UPDATED message!", updated
            assert updated["identity"] == added["identity"]
            demo.sql("""DELETE FROM "Message" WHERE "From"='You';""")
            deleted = stream.change("delete", lambda c: c["operation"] == "DELETE"
                                    and c["before"]["From"] == "You")
            assert deleted["identity"] == added["identity"]
            wait_for("delete in results", lambda: not selected("all-messages", From="You"))
        output = (directory / "server.log").read_text()
        for line in ("Output 'all-messages' sequence",
                     '[ADD] {"From":"You","Message":"My first message!"',
                     "[UPDATE] ", "[DELETE] "):
            assert line in output, f"Missing Log Reaction line {line!r}"
        passed("step 3: insert/update/delete in the Log Reaction and over SSE, one row identity")

        add("continuous-models", "hello-world-senders")
        try:
            demo.api("reactions/log-reaction", method="PUT",
                     yaml=(demo.TUTORIAL / "configs/log-reaction.yaml").read_text())
            raise AssertionError("Changing a reaction's inputs in place was accepted")
        except RuntimeError as refused:
            assert "cannot change while it is built" in str(refused), refused
        demo.api("reactions/log-reaction?replace=true", method="PUT",
                 yaml=(demo.TUTORIAL / "configs/log-reaction.yaml").read_text())
        wait_for("log-reaction running", lambda: demo.statuses().get("log-reaction") == "Running")
        wait_for("chained initial snapshot", lambda: selected("hello-world-senders", Sender="Brian Kernighan"))
        demo.sql("""INSERT INTO "Message" ("From","Message") VALUES
                    ('Alice','Hello World'), ('Bob','Goodbye World');""")
        wait_for("Alice filtered", lambda: selected("hello-world-senders", Sender="Alice"))
        wait_for("Bob in upstream", lambda: selected("all-messages", From="Bob"))
        assert not selected("hello-world-senders", Sender="Bob")
        view = demo.graph()
        for line in ("  my-postgres-bootstrap -> my-postgres  (bootstrap)\n",
                     "  my-postgres -> all-messages\n",
                     "  all-messages -> hello-world-senders\n",
                     "  all-messages -> log-reaction\n", "  hello-world-senders -> log-reaction\n"):
            assert line in view + "\n", f"Missing {line!r} in graph view:\n{view}"
        (directory / "graph-step-4.txt").write_text(view + "\n")
        passed("step 4: chained query from the upstream's current rows; reaction recreated; graph")

        add("continuous-models", "message-counts")
        wait_for("Hello World count 2", lambda: selected("message-counts", MessageText="Hello World", Count=2))
        with Stream("message-counts", directory) as stream:
            demo.sql("""INSERT INTO "Message" ("From","Message") VALUES ('Eve','Hello World');""")
            increase = stream.change("count 2 to 3", lambda c: c["operation"] == "REPLACE"
                                     and c["after"] == {"MessageText": "Hello World", "Count": 3})
            assert increase["before"] == {"MessageText": "Hello World", "Count": 2}
            demo.sql("""DELETE FROM "Message" WHERE "From"='Eve';""")
            decrease = stream.change("count 3 to 2", lambda c: c["operation"] == "REPLACE"
                                     and c["after"] == {"MessageText": "Hello World", "Count": 2})
            assert decrease["identity"] == increase["identity"]
        cli = (directory / "message-counts-cli.log").read_text()
        assert "Snapshot of query 'message-counts': 4 current row(s)" in cli, cli
        passed("step 5: snapshot, then count transitions 2 -> 3 -> 2 over SSE")

        add("continuous-models", "inactive-senders")
        with Stream("inactive-senders", directory) as stream:
            wait_for("Alice initial inactivity", lambda: selected("inactive-senders", MessageFrom="Alice"), 60)
            for message in ("About to go inactive", "Active again"):
                began = time.monotonic()
                demo.sql('INSERT INTO "Message" ("From","Message") VALUES (\'Alice\', :\'message\');',
                         variables={"message": message})
                stream.change("Alice active", lambda c: c["operation"] == "DELETE"
                              and c["before"]["MessageFrom"] == "Alice")
                stream.change("Alice inactive without another write", lambda c: c["operation"] == "ADD"
                              and c["after"]["MessageFrom"] == "Alice", 60)
                assert time.monotonic() - began >= 19.9, "Inactivity appeared before the 20-second window"
        passed("step 6: two active/idle cycles with the 20-second timer")

        add("sources", "location-tracker")
        add("continuous-models", "messages-with-location")
        assert not demo.snapshot("messages-with-location"), "Join has rows before any location"
        demo.push(json.loads((demo.TUTORIAL / "configs/locations.json").read_text()))
        wait_for("initial Brian join", lambda: selected("messages-with-location", Sender="Brian Kernighan",
                                                       Location="Building A, Floor 3", Status="online"))
        with Stream("messages-with-location", directory) as stream:
            location("brian", "Brian Kernighan", "Conference Room B", "away", "update")
            moved = stream.change("Brian moves", lambda c: c["operation"] == "REPLACE"
                                  and c["after"]["Sender"] == "Brian Kernighan")
            assert moved["before"]["Location"] == "Building A, Floor 3"
            assert moved["after"]["Location"] == "Conference Room B"
            assert moved["after"]["Status"] == "away"
            demo.sql("""INSERT INTO "Message" ("From","Message") VALUES ('Carol','Good morning!');""")
            wait_for("Carol upstream", lambda: selected("all-messages", From="Carol"))
            assert not selected("messages-with-location", Sender="Carol")
            location("carol", "Carol", "Home Office")
            stream.change("Carol joins", lambda c: c["operation"] == "ADD"
                          and c["after"]["Sender"] == "Carol" and c["after"]["Location"] == "Home Office")
            demo.sql("""UPDATE "Message" SET "Message"='Good afternoon!' WHERE "From"='Carol';""")
            stream.change("Carol message update", lambda c: c["operation"] == "REPLACE"
                          and c["after"]["Sender"] == "Carol" and c["after"]["Message"] == "Good afternoon!")
        view = demo.graph()
        assert "  location-tracker -> messages-with-location\n" in view + "\n", view
        assert "  all-messages -> messages-with-location\n" in view + "\n", view
        passed("step 7: HTTP and PostgreSQL changes both propagate through the chained join")

        before = demo.api("runtime")
        ids = {item["name"]: item["id"] for item in before["components"] if not item.get("owner")}
        exported = exported_definition()
        (directory / "definition.yaml").write_text(exported)
        durable = edit(exported, "version: 1\n",
                       "version: 1\ndefaults:\n  stateStore:\n    continuousModels: durable\n")
        # A durable join is refused before anything is stored: the HTTP Source
        # cannot replay what the join would miss across a restart.
        for method, path in (("POST", "definition/preview"), ("PUT", "definition")):
            refused = refusal(path, durable, method)
            assert issues(refused) == [
                ("continuousModels.messages-with-location.inputs[1].from", "M1.a")], refused
        assert demo.api("runtime")["revision"] == before["revision"], "a refused change was stored"
        durable = edit(durable, "  messages-with-location:\n",
                       "  messages-with-location:\n    stateStore: memory\n")
        (directory / "definition.yaml").write_text(durable)
        preview = demo.api("definition/preview", method="POST", yaml=durable)
        plans = {op["after"]["name"]: (op["plan"]["mode"], op["plan"]["data"])
                 for op in preview["operations"] if "plan" in op}
        queries = ("all-messages", "hello-world-senders", "message-counts", "inactive-senders",
                   "messages-with-location")
        assert plans == {name: ("recreate", "rebootstrap") for name in queries}, plans
        assert demo.api("runtime")["revision"] == before["revision"], "a preview was stored"
        applied = demo.api("definition", method="PUT", yaml=durable)
        assert applied["change"]["revision"] == before["revision"] + 1, applied["change"]["revision"]
        after = wait_for("the moved queries running", converged)
        assert {item["name"]: item["id"] for item in after["components"]
                if not item.get("owner")} == ids, "a component's ID changed"
        exported = exported_definition()
        assert "defaults:\n  stateStore:\n    continuousModels: durable\n" in exported, exported
        wait_for("rebuilt filter", lambda: selected("hello-world-senders", Sender="Alice")
                 and selected("hello-world-senders", Sender="Brian Kernighan"))
        assert not demo.snapshot("messages-with-location"), "The rebuilt in-memory join kept HTTP data"
        demo.sql("""INSERT INTO "Message" ("From","Message") VALUES ('Frank','Hello World');""")
        wait_for("Frank after the move", lambda: selected("hello-world-senders", Sender="Frank"))
        wait_for("Log Reaction prints Frank", lambda: '"Sender":"Frank"}' in (directory / "server.log").read_text())
        senders = {"Alice", "Antoninus", "Bob", "Brian Kernighan", "Buzz Lightyear", "Carol", "David", "Frank"}
        saved = wait_for("every sender inactive after the move", lambda: (
            rows := demo.snapshot("inactive-senders")) and {row["MessageFrom"] for row in rows} == senders
            and rows, 60)
        demo.push(json.loads((demo.TUTORIAL / "configs/locations.json").read_text()))
        wait_for("locations sent again", lambda: selected("messages-with-location", Sender="Brian Kernighan",
                                                         Location="Building A, Floor 3"))
        passed("step 8: the durable join refused; the running queries moved to the durable store, same IDs")

        stop(server)
        server = None
        demo.sql("""INSERT INTO "Message" ("From","Message") VALUES ('Dana','Hello World');""")
        server = launch("restart.log")
        # Resumed, not rebuilt: a rebuilt query would record the start time and
        # list nobody for 20 seconds.
        wait_for("inactivity kept across the restart", lambda: (
            rows := demo.snapshot("inactive-senders")) and all(row in rows for row in saved), 10)
        wait_for("offline message applied", lambda: selected("hello-world-senders", Sender="Dana"))
        wait_for("count includes Dana", lambda: selected("message-counts", MessageText="Hello World", Count=4))
        restarted = (directory / "restart.log").read_text()
        assert '"Sender":"Dana"}' in restarted and '"Sender":"Alice"}' not in restarted, restarted
        assert not demo.snapshot("messages-with-location")
        location("carol", "Carol", "Home Office")
        wait_for("HTTP location resent", lambda: selected("messages-with-location", Sender="Carol",
                                                       Message="Good afternoon!", Location="Home Office"))
        wait_for("Dana inactive after the restart", lambda: selected("inactive-senders", MessageFrom="Dana"), 60)
        passed("step 8: a change made while stopped reached the durable queries; timer ran")
    except BaseException as caught:
        error = caught
        raise
    finally:
        try:
            if server is not None:
                stop(server)
            demo.cleanup(remove_volumes=True)
        except BaseException as cleanup_error:
            if error is None:
                error = cleanup_error
            raise
        finally:
            for log in logs:
                log.close()
            (directory / "acceptance.json").write_text(json.dumps({
                "passed": error is None, "checks": checks, "error": str(error) if error else None,
                "instance": demo.INSTANCE,
            }, indent=2) + "\n")
    print(f"Live acceptance passed. Evidence: {directory}")


if __name__ == "__main__":
    main()
