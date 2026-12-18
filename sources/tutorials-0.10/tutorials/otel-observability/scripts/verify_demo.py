#!/usr/bin/env python3
# Copyright 2026 The Drasi Authors.
# Licensed under the Apache License, Version 2.0.
"""Exercise the actual running OTel store/Collector/policy/dashboard scenario.

Reads every query through the dashboard SSE reaction: its snapshots for the
current rows and its event stream for the alert transitions. Changes only the
helper's owned run. Start Server separately, then run this script from any
directory.
"""

import json
import os
import subprocess
import sys
import threading
import time
import urllib.request

import demo


def stream_events(path, connected, stop):
    """Appends each frame of the dashboard reaction's event stream to `path`."""
    url = f"http://127.0.0.1:{os.environ['DASHBOARD_SSE_PORT']}/events"
    with urllib.request.urlopen(url, timeout=60) as response, path.open("a") as output:
        connected.set()
        for line in response:
            if stop.is_set():
                return
            line = line.decode().strip()
            if line.startswith("data:"):
                output.write(line[5:].strip() + "\n")
                output.flush()


def main():
    demo.environment()
    demo.ownership()
    demo.check()
    output = demo.state() / "verification"
    output.mkdir(exist_ok=True)
    snapshots = {}

    def observe(name, query, predicate, timeout=90):
        def ready():
            rows = demo.results(query)
            if predicate(rows):
                snapshots[name] = rows
                (output / "results.json").write_text(json.dumps({
                    "complete": False, "observations": snapshots,
                }, indent=2) + "\n")
                return True
            return False
        demo.wait_until(name, ready, timeout)
        print(f"PASS {name}: {snapshots[name]}", flush=True)
        return snapshots[name]

    def checkout(rows, version, high=False):
        return len(rows) == 1 and rows[0]["service"] == "checkout" \
            and rows[0]["deployVersion"] == version \
            and (rows[0]["latencyMs"] > 750 if high else 100 < rows[0]["latencyMs"] < 750)

    def empty(rows):
        return rows == []

    def alert(rows):
        return len(rows) == 1 and rows[0]["service"] == "checkout"

    def dependencies(rows):
        return len(rows) == 2 and {(row["fromService"], row["toService"]) for row in rows} == {
            ("frontend", "checkout"), ("checkout", "payments"),
        }

    events = output / "dashboard-events.jsonl"
    events.write_text("")
    connected, stop = threading.Event(), threading.Event()
    failure = []

    def watch():
        try:
            stream_events(events, connected, stop)
        except OSError as error:
            failure.append(error)

    watcher = threading.Thread(target=watch, daemon=True)
    watcher.start()
    try:
        demo.wait_until("dashboard event stream", lambda: connected.is_set() or bool(failure), 15)
        if failure:
            raise RuntimeError(f"Dashboard event stream failed: {failure[0]}")
        demo.kubectl("scale", "deployment/checkout", "--replicas=1")
        demo.roll("v41")
        demo.control("delay/400")
        demo.control("heartbeat/on")
        demo.set_slo(750)
        observe("three live service rows", "current-health",
                lambda rows: len(rows) == 3
                and {row["service"]: row["deployVersion"] for row in rows}
                == {"frontend": "v1", "checkout": "v41", "payments": "v1"}
                and all(row["deployVersion"] == row["rolloutVersion"] for row in rows))
        observe("healthy checkout v41", "checkout-health", lambda rows: checkout(rows, "v41"))
        observe("healthy SLO", "slo-alert", empty)
        observe("live CLIENT-span dependencies", "service-dependencies", dependencies)
        observe("positive checkout pulse", "checkout-heartbeat",
                lambda rows: len(rows) == 1 and rows[0]["pulse"] > 0)
        observe("healthy heartbeat", "missing-heartbeat", empty)

        demo.roll("v42")
        observe("rolled checkout v42", "checkout-health", lambda rows: checkout(rows, "v42", True))
        observe("rollout SLO Added", "slo-alert", lambda rows: alert(rows) and rows[0]["deployVersion"] == "v42")
        observe("rollout notice Added", "slo-alert-notices", lambda rows: len(rows) == 1
            and (rows[0]["service"], rows[0]["deployVersion"], float(rows[0]["thresholdMs"]))
            == ("checkout", "v42", 750.0))
        demo.roll("v41")
        observe("recovered checkout v41", "checkout-health", lambda rows: checkout(rows, "v41"))
        observe("rollout SLO Removed", "slo-alert", empty)
        observe("rollout notice Removed", "slo-alert-notices", empty)

        for iteration in range(2):
            demo.set_slo(100)
            started = time.monotonic()
            while time.monotonic() - started < 3:
                if demo.results("slo-alert"):
                    raise RuntimeError("SLO alert fired before its five-second sustained window")
                time.sleep(0.2)
            observe(f"policy cycle {iteration + 1} Added", "slo-alert",
                    lambda rows: alert(rows) and float(rows[0]["thresholdMs"]) == 100)
            if time.monotonic() - started < 4.5:
                raise RuntimeError("Policy alert did not sustain its condition for five seconds")
            demo.set_slo(750)
            observe(f"policy cycle {iteration + 1} Removed", "slo-alert", empty)

        demo.control("heartbeat/off")
        observe("explicit missing heartbeat Added", "missing-heartbeat", alert)
        demo.control("heartbeat/on")
        observe("explicit missing heartbeat Removed", "missing-heartbeat", empty)
        demo.kubectl("scale", "deployment/checkout", "--replicas=0")
        observe("absent exporter timer Added", "missing-heartbeat", alert, 45)
        observe("CLIENT-span edges expired", "service-dependencies", empty, 95)
        demo.kubectl("scale", "deployment/checkout", "--replicas=1")
        demo.roll("v41")
        observe("restored exporter timer Removed", "missing-heartbeat", empty)
        observe("restored dependency edges", "service-dependencies", dependencies)

        for query in demo.QUERIES:
            rows = demo.results(query)
            snapshots["dashboard " + query] = rows
            if query in ("slo-alert", "slo-alert-notices", "missing-heartbeat") and rows:
                raise RuntimeError(f"Dashboard retained resolved alert rows: {query}: {rows}")
            if query == "checkout-health" and not checkout(rows, "v41"):
                raise RuntimeError(f"Dashboard checkout KPI is not the recovered v41 row: {rows}")

        if failure or not watcher.is_alive():
            raise RuntimeError(f"Dashboard event stream stopped before verification completed: {failure}")
        frames = [json.loads(line) for line in events.read_text().splitlines() if line]
        for query in ("slo-alert", "missing-heartbeat"):
            changes = [change for frame in frames if frame.get("output", {}).get("alias") == query
                       for change in frame.get("changes", [])]
            operations = {change["operation"] for change in changes}
            if not {"ADD", "DELETE"} <= operations:
                raise RuntimeError(f"Dashboard did not stream both ADD and DELETE for {query}: {operations}")
            identities = {json.dumps(change["identity"], sort_keys=True) for change in changes
                          if change["operation"] in ("ADD", "DELETE")}
            if len(identities) != 1:
                raise RuntimeError(f"Alert identity changed across add/remove cycles: {query}: {identities}")
        (output / "results.json").write_text(json.dumps({
            "complete": True, "observations": snapshots,
        }, indent=2) + "\n")
        print(f"PASS complete store scenario and live dashboard transitions. Evidence: {output}")
    finally:
        stop.set()

if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        sys.exit(1)
