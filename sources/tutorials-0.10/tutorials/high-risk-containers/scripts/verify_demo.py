#!/usr/bin/env python3
# Copyright 2026 The Drasi Authors.
# Licensed under the Apache License, Version 2.0.
"""Compare the inventory, findings and dashboard with real PostgreSQL/Pod data.

Read-only by default. --exercise drives the published flow and restores its
inputs; use an isolated run and stop other writers before exercising it.
"""

import argparse
import contextlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import urllib.request

import demo

# pod-containers is not on the dashboard; the check reads it through a
# temporary SSE reaction of its own.
INVENTORY_PORT = None


def request(path, method, body=None):
    port = demo.ownership()["ports"]["SERVER_PORT"]
    data = json.dumps(body).encode() if body is not None else None
    with urllib.request.urlopen(urllib.request.Request(
            f"http://127.0.0.1:{port}/api/v1/instances/{demo.INSTANCE}/{path}", data=data,
            method=method, headers={"Content-Type": "application/json"}), timeout=60) as response:
        return json.load(response)


@contextlib.contextmanager
def inventory_reaction():
    global INVENTORY_PORT
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        INVENTORY_PORT = probe.getsockname()[1]
    name = f"verify-inventory-{os.urandom(4).hex()}"
    request("reactions", "POST", {
        "name": name, "kind": "drasi.reaction/sse", "inputs": ["pod-containers"],
        "config": {"host": "127.0.0.1", "port": INVENTORY_PORT}})
    try:
        yield
    finally:
        request(f"reactions/{name}", "DELETE")


def snapshot(query):
    """A reaction's snapshot of `query`: its current rows as ADD changes."""
    port = (INVENTORY_PORT if query == "pod-containers"
            else demo.ownership()["ports"]["DASHBOARD_SSE_PORT"])
    changes = demo.get_json(f"http://127.0.0.1:{port}/snapshot/{query}")
    keys = [change["identity"]["id"] for change in changes]
    if len(set(keys)) != len(keys):
        raise AssertionError(f"Duplicate row identities in {query}: {keys}")
    return changes


def sources():
    demo.verify_namespace()
    pods = json.loads(demo.kubectl("get", "pods", "-o", "json", capture=True))["items"]
    risks = json.loads(demo.sql('''SELECT coalesce(json_agg(row_to_json(r)), '[]'::json)
                                 FROM (SELECT * FROM "RiskyImage" ORDER BY "Id") r;'''))
    return pods, risks


def expected_results(pods, risks):
    inventory = [
        {"pod": pod["metadata"]["name"], "namespace": pod["metadata"]["namespace"],
         "container": container["name"], "image": container["image"]}
        for pod in pods for container in pod["spec"]["containers"]
    ]
    findings = [
        dict(container, reason=risk["Reason"], mitigation=risk["Mitigation"])
        for container in inventory for risk in risks if container["image"] == risk["Image"]
    ]
    return {"pod-containers": inventory, "high-risk-containers": findings}


def assert_rows(actual, expected, label):
    canonical = lambda rows: sorted(json.dumps(row, sort_keys=True) for row in rows)
    if canonical(actual) != canonical(expected):
        raise AssertionError(f"{label}: actual {actual!r} != expected {expected!r}")


def capture(name):
    demo.check()
    pods, risks = sources()
    expected = expected_results(pods, risks)
    deadline = time.monotonic() + 60
    while True:
        try:
            actual, changes = {}, {}
            for query in ("pod-containers", "high-risk-containers"):
                changes[query] = snapshot(query)
                actual[query] = [change["after"] for change in changes[query]]
                assert_rows(actual[query], expected[query], query)
            print(f"PASS {name}: {len(actual['pod-containers'])} containers, "
                  f"{len(actual['high-risk-containers'])} findings; dashboard reaction matches")
            return {"scenario": name, "expected": expected, "actual": actual,
                    "dashboard": changes["high-risk-containers"], "pods": pods, "risks": risks}
        except (AssertionError, OSError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.5)


def count(snapshot, expected):
    actual = len(snapshot["actual"]["high-risk-containers"])
    if actual != expected:
        raise AssertionError(f"Expected {expected} findings, got {actual}")


def exercise():
    pods, risks = sources()
    if {pod["metadata"]["name"] for pod in pods} != {"my-app-1", "my-app-2"}:
        raise RuntimeError("--exercise requires exactly the two tutorial Pods")
    if {risk["Id"] for risk in risks} != {1, 2}:
        raise RuntimeError("--exercise requires only the two seeded risk rows; reset first")
    for pod in pods:
        if [item["name"] for item in pod["spec"]["containers"]] != ["app"]:
            raise RuntimeError("--exercise requires the original single-container Pods")
    evidence = []
    try:
        demo.reset(101)
        baseline = capture("initial single risk")
        count(baseline, 1)
        evidence.append(baseline)
        demo.add_risk("ghcr.io/drasi-project/my-app:0.2", "Critical Bug", "Update to latest version", 101)
        added = capture("new risk: my-app-2 appears")
        count(added, 2)
        evidence.append(added)
        demo.add_risk("ghcr.io/drasi-project/my-app:0.2", "Critical Bug (confirmed)", "Upgrade to :0.3", 101)
        updated = capture("risk update propagates without duplicate findings")
        count(updated, 2)
        before = {row["after"]["pod"]: row["identity"]["id"] for row in added["dashboard"]}
        after = {row["after"]["pod"]: row["identity"]["id"] for row in updated["dashboard"]}
        if before != after:
            raise AssertionError("Risk property update changed the dashboard finding identity")
        evidence.append(updated)
        demo.upgrade("my-app-2", "ghcr.io/drasi-project/my-app:0.3")
        upgraded = capture("safe Pod image removes my-app-2")
        count(upgraded, 1)
        evidence.append(upgraded)
        demo.reset(101)
        reset = capture("reset restores the original flow")
        count(reset, 1)
        evidence.append(reset)
        demo.sql('DELETE FROM "RiskyImage" WHERE "Id" = 1;')
        clear = capture("all-clear dashboard after removing the matching risk")
        count(clear, 0)
        evidence.append(clear)
    finally:
        for risk in risks:
            demo.add_risk(risk["Image"], risk["Reason"], risk["Mitigation"], risk["Id"])
        demo.sql('DELETE FROM "RiskyImage" WHERE "Id" = 101;')
        for pod in pods:
            demo.upgrade(pod["metadata"]["name"], pod["spec"]["containers"][0]["image"])
    evidence.append(capture("original inputs restored"))
    return evidence


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exercise", action="store_true")
    parser.add_argument("--output", type=Path, help="Write observed source/results evidence as JSON")
    args = parser.parse_args()
    try:
        demo.environment()
        with inventory_reaction():
            observations = exercise() if args.exercise else [capture("current state")]
        if args.output:
            args.output.write_text(json.dumps(observations, indent=2) + "\n")
    except (OSError, ValueError, KeyError, RuntimeError, AssertionError, subprocess.CalledProcessError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
