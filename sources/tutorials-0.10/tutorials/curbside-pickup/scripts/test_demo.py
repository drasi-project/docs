#!/usr/bin/env python3
# Copyright 2026 The Drasi Authors. Licensed under Apache-2.0.
"""Run with python3 -m unittest discover -s scripts -p 'test_*.py'."""

import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import demo


class DemoTests(unittest.TestCase):
    def setUp(self):
        self.environment = patch.dict(os.environ, {}, clear=True)
        self.environment.start()
        self.addCleanup(self.environment.stop)
        demo.load_environment()

    def test_default_ports_are_local_and_distinct(self):
        self.assertEqual(os.environ["SERVER_HOST"], "127.0.0.1")
        self.assertEqual(os.environ["POSTGRES_PORT"], os.environ["POSTGRES_HOST_PORT"])
        self.assertEqual(os.environ["MYSQL_PORT"], os.environ["MYSQL_HOST_PORT"])
        self.assertEqual(demo.container("mysql"), "curbside-pickup-cg-mysql")

    def test_rejects_mismatched_database_ports(self):
        os.environ["MYSQL_HOST_PORT"] = "9999"
        with self.assertRaisesRegex(ValueError, "must match"):
            demo.load_environment()

    def test_rejects_overlapping_ports(self):
        os.environ["WEBUI_PORT"] = os.environ["DASHBOARD_PORT"]
        with self.assertRaisesRegex(ValueError, "distinct"):
            demo.load_environment()

    def test_rejects_external_database(self):
        os.environ["MYSQL_HOST"] = "example.com"
        with self.assertRaisesRegex(ValueError, "local database"):
            demo.load_environment()

    def test_rejects_unowned_container_before_compose(self):
        with patch.object(demo, "engine", return_value="podman"), \
                patch.object(demo, "run", side_effect=[
                    demo.container("postgres") + "\n",
                    json.dumps([{"Config": {"Labels": {}}}]),
                ]), patch.object(demo, "compose") as compose:
            with self.assertRaisesRegex(RuntimeError, "unowned container"):
                demo.database()
            compose.assert_not_called()

    def test_rejects_different_run_owner(self):
        labels = {"io.drasi.curbside-pickup.path": str(demo.TUTORIAL),
                  "io.drasi.curbside-pickup.run": "/different/run"}
        with patch.object(demo, "engine", return_value="podman"), \
                patch.object(demo, "run", side_effect=[
                    demo.container("mysql") + "\n",
                    json.dumps([{"Config": {"Labels": labels}}]),
                ]):
            with self.assertRaisesRegex(RuntimeError, "unowned container"):
                demo.check_ownership()

    def test_cleanup_preserves_volumes_by_default(self):
        with tempfile.TemporaryDirectory() as directory, \
                patch.object(demo, "state_dir", return_value=Path(directory)), \
                patch.object(demo, "check_ownership"), patch.object(demo, "compose") as compose:
            (Path(directory) / "data/index").mkdir(parents=True)
            demo.cleanup()
            compose.assert_called_once_with("down")
            self.assertTrue((Path(directory) / "data/index").is_dir())

    def test_cleanup_requires_explicit_volume_flag(self):
        with tempfile.TemporaryDirectory() as directory, \
                patch.object(demo, "state_dir", return_value=Path(directory)), \
                patch.object(demo, "check_ownership"), patch.object(demo, "compose") as compose:
            (Path(directory) / "data/index").mkdir(parents=True)
            demo.cleanup(True)
            compose.assert_called_once_with("down", "--volumes")
            # Saved query state belongs to the deleted databases.
            self.assertFalse((Path(directory) / "data").exists())

    def test_cleanup_refuses_running_demo(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            (path / "server.lock").write_text("123\n")
            with patch.object(demo, "state_dir", return_value=path), \
                    patch.object(demo, "compose") as compose:
                with self.assertRaisesRegex(RuntimeError, "Stop this demo"):
                    demo.cleanup(True)
                compose.assert_not_called()

    def test_existing_database_is_never_reseeded(self):
        with patch.object(demo, "check_ownership"), \
                patch.object(demo, "engine", return_value="podman"), \
                patch.object(demo.subprocess, "run"), \
                patch.object(demo, "compose"), \
                patch.object(demo, "postgres", return_value="1") as postgres, \
                patch.object(demo, "mysql", return_value="1") as mysql:
            demo.database()
            for call in (*postgres.call_args_list, *mysql.call_args_list):
                self.assertNotIn("DROP TABLE", call.args[0])
                self.assertNotIn("INSERT INTO", call.args[0])

    def runtime(self, **changes):
        return {"success": True, "data": dict({
            "instanceId": demo.INSTANCE, "running": True, "revision": 1,
            "components": [{"name": name, "status": "Running"} for name in demo.COMPONENTS],
        }, **changes)}

    def test_wrong_runtime_is_not_ready(self):
        with patch.object(demo, "get_json", return_value=self.runtime(instanceId="another-instance")):
            with self.assertRaisesRegex(RuntimeError, "this instance"):
                demo.check()

    def test_all_components_and_console_must_be_ready(self):
        missing = self.runtime()
        missing["data"]["components"].pop()
        with patch.object(demo, "get_json", return_value=missing):
            with self.assertRaisesRegex(RuntimeError, "Missing components"):
                demo.check()
        with patch.object(demo, "get_json", side_effect=[self.runtime(), {"connecting": True}]):
            with self.assertRaisesRegex(RuntimeError, "not connected"):
                demo.check()
        console = {"orders": [], "vehicles": [], "log": []}
        with patch.object(demo, "get_json", side_effect=[self.runtime(), console]):
            self.assertEqual(set(demo.check()["components"]), demo.COMPONENTS)

    def test_join_fans_out_and_timer_can_cancel(self):
        import yaml
        config = yaml.safe_load((demo.TUTORIAL / "server-config.yaml").read_text())
        self.assertFalse(config["autoInstallPlugins"])
        self.assertNotIn("plugins", config)
        definition = config["instances"][0]["definition"]
        self.assertEqual(definition["defaults"], {"stateStore": {"continuousModels": "durable"}})
        queries = definition["continuousModels"]
        self.assertEqual(set(queries), set(demo.QUERIES))
        self.assertEqual([name for name, query in queries.items() if "joins" in query["config"]],
                         ["pickup-state"])
        self.assertEqual(queries["pickup-state"]["config"]["result"], {"label": "Pickup"})
        for name in ("delivery", "delay"):
            self.assertEqual(queries[name]["inputs"], ["pickup-state"])
        self.assertIn("p.orderStatus <> 'ready' AND p.vehicleLocation = 'Curbside'",
                      queries["delay"]["config"]["query"])
        self.assertEqual(definition["reactions"]["dashboard"]["inputs"], list(demo.PANELS))
        self.assertEqual(demo.COMPONENTS, {*definition["sources"], *queries,
                                           *definition["reactions"]})


if __name__ == "__main__":
    unittest.main()
