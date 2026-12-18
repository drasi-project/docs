# Copyright 2026 The Drasi Authors.
# Licensed under the Apache License, Version 2.0.

import copy
import json
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch

import demo
import exercise


class TutorialContractTests(unittest.TestCase):
    def test_runtime_requires_exact_instance_and_running(self):
        body = {"success": True, "data": {"instanceId": "trading-server", "running": True}}
        self.assertTrue(demo.runtime_ready(body))
        for key, value in [("instanceId", "another-instance"), ("running", False)]:
            wrong = copy.deepcopy(body)
            wrong["data"][key] = value
            self.assertFalse(demo.runtime_ready(wrong))
        self.assertFalse(demo.runtime_ready({**body, "success": False}))

    def test_uses_existing_source_application_and_matching_plugins(self):
        self.assertTrue((demo.EXAMPLE / "server/trading-sources-only.yaml").is_file())
        self.assertTrue((demo.APP / "scripts/qualify-setup.ts").is_file())
        self.assertEqual(demo.EXAMPLE, demo.LEARNING.parent / "drasi-server/examples/trading")
        self.assertEqual(set(demo.PLUGINS), {
            "drasi-continuous-model-query",
            "drasi-source-postgres", "drasi-bootstrap-provider-postgres",
            "drasi-source-http", "drasi-bootstrap-provider-http",
            "drasi-reaction-sse",
        })
        self.assertEqual(len(demo.PLUGINS), len(set(demo.PLUGINS)))

    def test_server_config_binds_loopback_on_the_run_port(self):
        text = demo.server_config(55100, "http://127.0.0.1:55104")
        self.assertRegex(text, r"(?m)^host: 127\.0\.0\.1$")
        self.assertRegex(text, r'(?m)^corsAllowedOrigins: \["http://127\.0\.0\.1:55104"\]$')
        self.assertRegex(text, r"(?m)^port: 55100$")
        self.assertRegex(text, r"(?m)^persistConfig: false$")
        self.assertNotRegex(text, r"(?m)^host: 0\.0\.0\.0$")

    def test_trading_ready_needs_every_query_and_the_reaction_running(self):
        names = {*demo.TRADING_QUERY_NAMES, *demo.TRADING_SOURCE_NAMES, demo.TRADING_REACTION}
        def runtime(status=None, missing=None):
            items = [{"name": name, "id": name,
                      "role": "continuousModel" if name in demo.TRADING_QUERY_NAMES else "source",
                      "kind": "drasi.continuous-model/query" if name in demo.TRADING_QUERY_NAMES
                      else "drasi.source/http",
                      "continuousQuery": name in demo.TRADING_QUERY_NAMES,
                      "status": (status or {}).get(name, "Running")}
                     for name in names if name != missing]
            return {"success": True, "data": {"instanceId": demo.INSTANCE, "running": True,
                                              "components": items}}
        with patch.object(demo, "request", return_value=runtime()):
            self.assertTrue(demo.trading_ready("http://127.0.0.1:1"))
        with patch.object(demo, "request", return_value=runtime(missing=demo.TRADING_REACTION)):
            self.assertFalse(demo.trading_ready("http://127.0.0.1:1"))
        with patch.object(demo, "request", return_value=runtime({"watchlist-query": "Starting"})):
            self.assertFalse(demo.trading_ready("http://127.0.0.1:1"))
        with patch.object(demo, "request", return_value=runtime({"watchlist-query": "Error"})), \
                self.assertRaisesRegex(RuntimeError, "watchlist-query"):
            demo.trading_ready("http://127.0.0.1:1")
        unflagged = runtime()
        for item in unflagged["data"]["components"]:
            item.pop("continuousQuery")
        with patch.object(demo, "request", return_value=unflagged):
            self.assertFalse(demo.trading_ready("http://127.0.0.1:1"))

    def test_chain_consumes_projected_result_and_label(self):
        alert, count = exercise.definitions()
        self.assertEqual(alert["inputs"], ["price-ticker-query"])
        self.assertEqual(count["inputs"], ["tutorial-price-alerts"])
        self.assertEqual(alert["name"], "tutorial-price-alerts")
        self.assertEqual(count["name"], "tutorial-price-alert-count")
        self.assertIn("p:PriceAlert", count["config"]["query"])
        self.assertEqual(alert["config"]["result"], {"label": "PriceAlert"})
        for query in (alert, count):
            self.assertEqual(query["kind"], "drasi.continuous-model/query")

    def test_documented_chained_query_matches_the_executed_declaration(self):
        readme = (demo.TUTORIAL / "README.md").read_text()
        declarations = [json.loads(block) for block in re.findall(r"```json\n(.*?)\n```", readme, re.S)]
        alert, _ = exercise.definitions()
        self.assertIn(alert, declarations)
        for script in re.findall(r"python3 (scripts/[a-z_]+\.py)", readme):
            self.assertTrue((demo.TUTORIAL / script).is_file(), script)

    def test_exercise_refuses_unowned_random_or_remote_runs(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(exercise, "STATE", Path(directory)):
            work = Path(directory) / "run-owned"
            work.mkdir()
            record = {"instance": demo.INSTANCE, "random_prices": False, "container": "a" * 64,
                      "urls": {"server": "http://127.0.0.1:12345"}}
            path = work / "endpoints.json"
            path.write_text(json.dumps(record))
            with patch.object(exercise, "command", return_value="run-owned") as inspect:
                self.assertEqual(exercise.owned_run(work), record)
                self.assertEqual(inspect.call_args[0][0][0:2], ["podman", "inspect"])
            for change in [
                {"random_prices": True}, {"instance": "unrelated"},
                {"urls": {"server": "https://example.com"}},
            ]:
                path.write_text(json.dumps({**record, **change}))
                with self.assertRaises(ValueError), patch.object(exercise, "command") as inspect:
                    exercise.owned_run(work)
                inspect.assert_not_called()
            path.write_text(json.dumps(record))
            with patch.object(exercise, "command", return_value="another-run"), self.assertRaises(ValueError):
                exercise.owned_run(work)
            with self.assertRaises(ValueError):
                exercise.owned_run(Path(directory))

    def test_dead_child_is_not_reported_as_ready(self):
        process = unittest.mock.Mock()
        process.poll.return_value = 1
        with self.assertRaisesRegex(RuntimeError, "server exited"):
            demo.wait_for("runtime", lambda: True, [("server", process, None)])

    def run_with_mocked_services(self, *, fail_api=False):
        calls = []
        processes = []
        container = "a" * 64

        def execute(arguments, **kwargs):
            arguments = list(map(str, arguments))
            calls.append((arguments, kwargs))
            if arguments[:2] == ["podman", "run"]:
                return container
            if arguments[:2] == ["podman", "port"]:
                return "127.0.0.1:55123"
            return "{}"

        def spawn(*args, **kwargs):
            process = unittest.mock.Mock()
            process.poll.return_value = None
            processes.append((process, args, kwargs))
            return process

        with tempfile.TemporaryDirectory() as directory:
            state = Path(directory) / "state"
            def listing(url, *args, **kwargs):
                names = sorted({*demo.TRADING_SOURCE_NAMES, *demo.TRADING_QUERY_NAMES})
                return {"success": True, "data": {"instanceId": demo.INSTANCE, "running": True, "components": [
                    {"id": f"10000000-0000-4000-8000-{index:012d}", "name": name,
                     "role": "continuousModel" if name in demo.TRADING_QUERY_NAMES else "source",
                     "continuousQuery": name in demo.TRADING_QUERY_NAMES,
                     "status": "Running"}
                    for index, name in enumerate(names, 1)
                ]}}
            with patch.object(demo, "STATE", state), \
                    patch.object(demo, "verified_build", return_value=(Path("/local/server"), Path("/local/plugins"))), \
                    patch.object(demo, "command", side_effect=execute), \
                    patch.object(demo, "available_port", side_effect=range(55100, 55105)), \
                    patch.object(demo, "wait_for", side_effect=[None, RuntimeError("API unavailable")] if fail_api else None), \
                    patch.object(demo, "request", side_effect=listing), \
                    patch.object(demo.subprocess, "Popen", side_effect=spawn), \
                    patch.object(demo.time, "sleep", side_effect=KeyboardInterrupt), \
                    patch("builtins.print"):
                if fail_api:
                    with self.assertRaisesRegex(RuntimeError, "API unavailable"):
                        demo.run(True)
                else:
                    demo.run(True)
                self.assertFalse((state / "server.lock").exists())
                if not fail_api:
                    record = json.loads(next(state.glob("run-*/endpoints.json")).read_text())
                    self.assertEqual(record["container"], container)
                    self.assertFalse(record["random_prices"])
            return calls, processes, container

    def test_foreground_run_uses_owned_resources_and_cleans_up_on_interrupt(self):
        calls, processes, container = self.run_with_mocked_services()
        run = next(arguments for arguments, _ in calls if arguments[:2] == ["podman", "run"])
        self.assertIn("127.0.0.1::5432", run)
        self.assertIn("--tmpfs", run)
        self.assertNotIn("--volume", run)
        self.assertEqual(calls[-1][0], ["podman", "rm", "--force", container])
        self.assertEqual(len(processes), 3)  # API, Server, actual Vite app; no random price process.
        for process, _args, kwargs in processes:
            self.assertTrue(kwargs["start_new_session"])
            process.terminate.assert_called_once()
            process.wait.assert_called_once_with(timeout=60)
        app_env = processes[-1][2]["env"]
        self.assertEqual(app_env["VITE_TRADING_API_URL"], "http://127.0.0.1:55103")
        self.assertEqual(app_env["VITE_DRASI_SERVER_URL"], "http://127.0.0.1:55100")
        self.assertEqual(app_env["VITE_TRADING_APP_ORIGIN"], "http://127.0.0.1:55104")
        setup = next(arguments for arguments, _ in calls if "scripts/qualify-setup.ts" in arguments)
        self.assertEqual(setup[:3], ["node", "--import", "tsx"])

    def test_failed_api_is_reported_and_only_owned_database_is_removed(self):
        calls, processes, container = self.run_with_mocked_services(fail_api=True)
        self.assertEqual(calls[-1][0], ["podman", "rm", "--force", container])
        self.assertEqual(len(processes), 1)
        processes[0][0].terminate.assert_called_once()


if __name__ == "__main__":
    unittest.main()
