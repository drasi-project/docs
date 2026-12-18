#!/usr/bin/env python3
# Copyright 2026 The Drasi Authors. Licensed under the Apache License, Version 2.0.
"""Small checks that do not build Rust or start any services."""

import json
import io
import os
from pathlib import Path
import socket
import tempfile
import unittest
import urllib.error
from unittest.mock import Mock, patch

import yaml

import demo

# Every configuration keeps the instance's configuration under the run's data/.
STORE = {"kind": "redb", "path": "./data/configuration.redb", "keyFile": "./data/configuration.key"}


class TutorialTests(unittest.TestCase):
    def setUp(self):
        self.environment = patch.dict(os.environ, {
            "DRASI_RUN_ID": "getting-started-unit",
            "POSTGRES_PORT": "5532", "SERVER_PORT": "8180",
            "SSE_PORT": "8181", "HTTP_PORT": "8182", "VIEWER_PORT": "5173",
        })
        self.environment.start()

    def tearDown(self):
        self.environment.stop()

    def test_config_sequence_matches_request_bodies(self):
        previous = {}
        expected = ["all-messages", "hello-world-senders", "message-counts", "inactive-senders"]
        for step in range(3, 7):
            path = demo.TUTORIAL / f"configs/getting-started-step-{step}.yaml"
            config = yaml.safe_load(path.read_text())
            self.assertFalse(config["autoInstallPlugins"])
            self.assertEqual(config["host"], "127.0.0.1")
            self.assertNotIn("plugins", config)
            entry, = config["instances"]
            # The Source's durable data is keyed by its ID, which the
            # configuration store keeps across restarts.
            self.assertEqual(entry["configurationStore"], STORE)
            definition = entry["definition"]
            self.assertEqual(definition["instance"]["id"], demo.INSTANCE)
            # The queries keep their indexes in memory until Step 8.
            self.assertNotIn("defaults", definition)
            queries = definition["continuousModels"]
            self.assertEqual(list(queries), expected[:step - 2])
            for name, query in previous.items():
                self.assertEqual(queries[name], query)
            for name, query in queries.items():
                self.assertEqual(query["kind"], "drasi.continuous-model/query")
                self.assertTrue(query["config"]["result"]["label"])
                if name != "all-messages":
                    body = yaml.safe_load((demo.TUTORIAL / f"configs/{name}.yaml").read_text())
                    self.assertEqual(body.pop("name"), name)
                    self.assertEqual(body, query)
            previous = queries
            reaction = definition["reactions"]["log-reaction"]
            self.assertEqual(reaction["inputs"], ["all-messages"] if step == 3
                             else ["all-messages", "hello-world-senders"])
        body = yaml.safe_load((demo.TUTORIAL / "configs/log-reaction.yaml").read_text())
        self.assertEqual(body.pop("name"), "log-reaction")
        self.assertEqual(body, reaction)
        complete = yaml.safe_load((demo.TUTORIAL / "server-config.yaml").read_text())
        self.assertEqual(complete["instances"][0]["configurationStore"], STORE)
        definition = complete["instances"][0]["definition"]
        # Step 8: durable query storage, except the join fed by the HTTP Source.
        self.assertEqual(definition["defaults"], {"stateStore": {"continuousModels": "durable"}})
        queries = definition["continuousModels"]
        self.assertEqual(list(queries), expected + ["messages-with-location"])
        self.assertEqual({name: q.get("stateStore") for name, q in queries.items()},
                         {name: None for name in expected} | {"messages-with-location": "memory"})
        for name, query in previous.items():
            self.assertEqual(queries[name], query)
        join = dict(queries["messages-with-location"])
        join.pop("stateStore")
        body = yaml.safe_load((demo.TUTORIAL / "configs/messages-with-location.yaml").read_text())
        self.assertEqual(body.pop("name"), "messages-with-location")
        self.assertEqual(body, join)
        self.assertEqual(join["inputs"], ["all-messages", "location-tracker"])
        source = yaml.safe_load((demo.TUTORIAL / "configs/location-tracker.yaml").read_text())
        self.assertEqual(source.pop("name"), "location-tracker")
        self.assertEqual(definition["sources"]["location-tracker"], source)
        self.assertEqual(previous["inactive-senders"]["inputs"], ["my-postgres"])
        for name in ("message-counts", "hello-world-senders"):
            self.assertEqual(previous[name]["inputs"], ["all-messages"])

    def test_locations_are_http_source_insert_events(self):
        events = json.loads((demo.TUTORIAL / "configs/locations.json").read_text())
        self.assertEqual([event["element"]["id"] for event in events],
                         ["brian", "buzz", "antoninus", "david"])
        for event in events:
            self.assertEqual(event["operation"], "insert")
            self.assertEqual(event["element"]["labels"], ["UserLocation"])

    def test_viewer_uses_query_flag_not_the_continuous_model_role_or_kind(self):
        runtime = {"components": [
            {"name": "custom-query", "role": "continuousModel",
             "kind": "example.continuous-model/query", "continuousQuery": True},
            {"name": "not-flagged", "role": "continuousModel",
             "kind": "drasi.continuous-model/query"},
            {"name": "arithmetic", "role": "continuousModel",
             "kind": "drasi.continuous-model/arithmetic"},
            {"name": "owned", "role": "continuousModel", "continuousQuery": True,
             "owner": "drasi-server"},
        ]}
        viewer = Mock()
        with patch.dict("sys.modules", {"live_viewer": viewer}), \
                patch.object(demo, "api", side_effect=[runtime, {}, {}]) as api, \
                patch.object(demo, "free_port"), \
                patch.object(demo, "ephemeral_port", return_value=12345):
            demo.viewer()
        self.assertEqual(api.call_args_list[0].args, ("runtime",))
        self.assertEqual(api.call_args_list[1].kwargs["body"]["inputs"], ["custom-query"])
        self.assertEqual(viewer.serve.call_args.args[2], ["custom-query"])
        self.assertEqual(api.call_args_list[2].kwargs["method"], "DELETE")

    def test_database_initialization_never_drops_existing_data(self):
        sql = (demo.TUTORIAL / "database/init.sql").read_text().upper()
        self.assertNotIn("DROP TABLE", sql)
        self.assertNotIn("PG_DROP_REPLICATION_SLOT", sql)
        self.assertNotIn("PG_CREATE_LOGICAL_REPLICATION_SLOT", sql)
        self.assertIn('CREATE TABLE "MESSAGE"', sql)
        # The PostgreSQL Source refuses a publication that publishes TRUNCATE.
        self.assertIn("PUBLISH = 'INSERT, UPDATE, DELETE'", sql)

    def test_environment_rejects_unsafe_names_and_conflicting_ports(self):
        with patch.dict(os.environ, {"DRASI_RUN_ID": "../someone-else"}):
            with self.assertRaisesRegex(ValueError, "DRASI_RUN_ID"):
                demo.environment()
        with patch.dict(os.environ, {"HTTP_PORT": "8180"}):
            with self.assertRaisesRegex(ValueError, "distinct"):
                demo.environment()
        with patch.dict(os.environ, {"HTTP_PORT": "08180"}):
            with self.assertRaisesRegex(ValueError, "distinct"):
                demo.environment()
        with patch.dict(os.environ, {"HTTP_PORT": "70000"}):
            with self.assertRaisesRegex(ValueError, "TCP port"):
                demo.environment()

    def test_refuses_unowned_containers_and_volumes(self):
        for kind, name, record in (
            ("container", demo.container(), {"Config": {"Labels": {}}}),
            ("volume", demo.volume(), {"Labels": {demo.LABEL: "/another/run"}}),
        ):
            with self.subTest(kind=kind), patch.object(
                demo, "run", side_effect=[name + "\n", json.dumps([record])]
            ):
                with self.assertRaisesRegex(RuntimeError, "unowned"):
                    demo.owned(kind, name)

    def test_cleanup_checks_both_owners_before_removing_anything(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(
            demo, "state", return_value=Path(directory)
        ), patch.object(demo, "owned", side_effect=[True, RuntimeError("unowned volume")]), patch.object(
            demo, "run"
        ) as run:
            with self.assertRaisesRegex(RuntimeError, "unowned volume"):
                demo.cleanup(True)
            run.assert_not_called()

    def test_cleanup_preserves_volume_by_default(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(
            demo, "state", return_value=Path(directory)
        ), patch.object(demo, "owned", return_value=True), patch.object(demo, "run") as run:
            (Path(directory) / "data/index").mkdir(parents=True)
            demo.cleanup()
            self.assertEqual([call.args[0] for call in run.call_args_list],
                             [["podman", "stop", demo.container()], ["podman", "rm", demo.container()]])
            self.assertTrue((Path(directory) / "data/index").is_dir())

    def test_removing_the_database_also_removes_its_saved_query_state(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(
            demo, "state", return_value=Path(directory)
        ), patch.object(demo, "owned", return_value=True), patch.object(demo, "run") as run:
            (Path(directory) / "data/index").mkdir(parents=True)
            demo.cleanup(True)
            self.assertIn(["podman", "volume", "rm", demo.volume()],
                          [call.args[0] for call in run.call_args_list])
            self.assertFalse((Path(directory) / "data").exists())

    def test_cleanup_refuses_an_active_server_lock(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(
            demo, "state", return_value=Path(directory)
        ), patch.object(demo, "owned") as owned:
            (Path(directory) / "server.lock").write_text("12345\n")
            with self.assertRaisesRegex(RuntimeError, "foreground Server"):
                demo.cleanup(True)
            owned.assert_not_called()

    def test_existing_working_configuration_is_not_overwritten(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(
            demo, "state", return_value=Path(directory)
        ), patch.object(demo, "local_build") as helper:
            helper.return_value.verified_build.return_value = (Path("server"), Path("plugins"))
            config = Path(directory) / "getting-started.yaml"
            config.write_text("user configuration\n")
            with self.assertRaisesRegex(RuntimeError, "do not overwrite API changes"):
                demo.start(demo.TUTORIAL / "configs/getting-started-step-3.yaml")
            self.assertEqual(config.read_text(), "user configuration\n")

    def test_environment_does_not_execute_dotenv_content(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(
            demo, "TUTORIAL", Path(directory)
        ):
            (Path(directory) / ".env").write_text("source ~/.profile\n")
            with self.assertRaisesRegex(ValueError, "NAME=value"):
                demo.environment()

    def test_port_probe_still_rejects_a_live_listener(self):
        with socket.socket() as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind(("127.0.0.1", 0))
            listener.listen(1)
            with self.assertRaises(OSError):
                demo.free_port(listener.getsockname()[1])

    def test_sql_values_are_passed_as_psql_variables(self):
        with patch.object(demo, "owned", return_value=True), patch.object(
            demo, "run", return_value="8\nINSERT 0 1"
        ) as run:
            demo.sql("SELECT :'sender';", variables={"sender": "O'Brien; DROP TABLE Message;"})
            argv = run.call_args.args[0]
            self.assertIn("sender=O'Brien; DROP TABLE Message;", argv)
            self.assertEqual(run.call_args.kwargs["stdin"], "SELECT :'sender';")
            self.assertIn("ON_ERROR_STOP=1", argv)

    def test_runtime_check_requires_the_instance_and_running_components(self):
        running = [{"name": name, "status": "Running"} for name in sorted(demo.REQUIRED)]
        for runtime, message in (
            ({"instanceId": "other", "running": True, "components": running}, "instance"),
            ({"instanceId": demo.INSTANCE, "running": False, "components": running}, "instance"),
            ({"instanceId": demo.INSTANCE, "running": True, "components": running[1:]}, "Missing"),
            ({"instanceId": demo.INSTANCE, "running": True, "revision": 2, "components": [
                *running, {"name": "message-counts", "status": "Starting"}]}, "running"),
        ):
            with patch.object(demo, "api", return_value=runtime):
                with self.assertRaisesRegex(RuntimeError, message):
                    demo.check()
        live_view = {"name": "drasi-server.live-view", "status": "Error", "owner": "drasi-server"}
        with patch.object(demo, "api", return_value={
                "instanceId": demo.INSTANCE, "running": True, "revision": 2,
                "components": [*running, live_view]}):
            self.assertEqual(set(demo.check()["components"]), demo.REQUIRED)

    def test_results_read_a_temporary_reaction_and_always_remove_it(self):
        calls = []

        def api(path, *, method="GET", body=None, **_):
            calls.append((method, path, body))
            return {}
        snapshot = io.BytesIO(json.dumps([
            {"operation": "ADD", "identity": {"id": "1"}, "after": {"MessageId": 1}}]).encode())
        with patch.object(demo, "api", side_effect=api), patch.object(
                demo.urllib.request, "urlopen", return_value=snapshot):
            self.assertEqual(demo.snapshot("all-messages"), [{"MessageId": 1}])
        (create, path, body), (delete, removed, _) = calls
        self.assertEqual((create, path, delete), ("POST", "reactions", "DELETE"))
        self.assertEqual(body["inputs"], ["all-messages"])
        self.assertEqual(body["kind"], "drasi.reaction/sse")
        self.assertEqual(removed, f"reactions/{body['name']}")
        calls.clear()
        with patch.object(demo, "api", side_effect=api), patch.object(
                demo.urllib.request, "urlopen", side_effect=urllib.error.HTTPError(
                    "http://127.0.0.1", 500, "boom", {}, io.BytesIO(b""))):
            with self.assertRaisesRegex(RuntimeError, "Snapshot"):
                demo.snapshot("all-messages")
        self.assertEqual([call[0] for call in calls], ["POST", "DELETE"])
        with self.assertRaisesRegex(ValueError, "query name"):
            demo.snapshot("../reactions")

    def test_api_preserves_applied_but_not_persisted_error_without_retry(self):
        error = urllib.error.HTTPError(
            "http://127.0.0.1", 500, "Internal Server Error", {},
            io.BytesIO(b'{"code":"PERSISTENCE_FAILED","message":"change applied in memory"}'),
        )
        with patch.object(demo.urllib.request, "urlopen", side_effect=error) as request:
            with self.assertRaisesRegex(RuntimeError, "PERSISTENCE_FAILED"):
                demo.api("reactions", method="POST", body={"kind": "log"})
            self.assertEqual(request.call_count, 1)


if __name__ == "__main__":
    unittest.main()
