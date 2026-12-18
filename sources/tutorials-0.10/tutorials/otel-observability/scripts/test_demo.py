#!/usr/bin/env python3
# Copyright 2026 The Drasi Authors.
# Licensed under the Apache License, Version 2.0.
"""Fast safety and graph-contract checks; live verification is separate."""

import os
import socket
import tempfile
import unittest
from unittest.mock import patch

import demo


class DemoTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.environment = patch.dict(os.environ, {
            "DRASI_DEMO_DIR": self.directory.name,
            **demo.PORTS, "K8S_NAMESPACE": "otel-test",
        }, clear=True)
        self.environment.start()
        self.addCleanup(self.environment.stop)
        self.engine = patch.object(demo, "engine", return_value="podman")
        self.engine.start()
        self.addCleanup(self.engine.stop)

    def test_unique_owned_names_and_settings(self):
        owner = demo.ownership(create=True)
        self.assertEqual(demo.ownership(), owner)
        self.assertTrue(owner["cluster"].startswith("otel-cg-"))
        os.environ["SERVER_PORT"] = "49999"
        with self.assertRaisesRegex(RuntimeError, "port/namespace"):
            demo.ownership()

    def test_otlp_token_is_private_and_stable(self):
        token = demo.otlp_token()
        self.assertRegex(token, r"^[0-9a-f]{48}$")
        self.assertEqual(demo.otlp_token(), token)
        self.assertEqual((demo.state() / "otlp-token").stat().st_mode & 0o777, 0o600)

    def test_reject_cached_wrong_checkout_variant(self):
        image = {"Config": {"Env": ["SERVICE_NAME=checkout", "SERVICE_VERSION=v41", "WORK_MS=400"]}}
        demo.verify_image(image, "checkout", "v41", 400)
        with self.assertRaisesRegex(RuntimeError, "incorrect"):
            demo.verify_image(image, "checkout", "v42", 920)

    def test_collector_sends_the_token_the_source_requires(self):
        import yaml
        collector = list(yaml.safe_load_all((demo.TUTORIAL / "k8s/collector.yaml").read_text()))
        relay = yaml.safe_load(collector[0]["data"]["relay.yaml"])
        self.assertEqual(relay["exporters"]["otlp/drasi"]["headers"],
                         {"authorization": "Bearer ${env:DRASI_OTLP_TOKEN}"})
        container = collector[1]["spec"]["template"]["spec"]["containers"][0]
        self.assertEqual(container["env"], [{"name": "DRASI_OTLP_TOKEN", "valueFrom": {
            "secretKeyRef": {"name": "drasi-otlp-token", "key": "token"}}}])
        otel = definition()["sources"]["otel"]["config"]
        self.assertEqual(otel["authToken"], "${env:OTEL_AUTH_TOKEN}")
        self.assertEqual(otel["grpcPort"], "${env:OTEL_GRPC_PORT:-14317}")

    def test_port_probe_rejects_listener_but_allows_restart(self):
        with socket.socket() as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind(("0.0.0.0", 0))
            port = listener.getsockname()[1]
            listener.listen(1)
            os.environ["SERVER_PORT"] = str(port)
            with self.assertRaisesRegex(RuntimeError, "SERVER_PORT"):
                demo.check_ports("SERVER_PORT")
            with socket.create_connection(("127.0.0.1", port)) as client:
                connection, _ = listener.accept()
                connection.close()
                self.assertEqual(client.recv(1), b"")
        demo.check_ports("SERVER_PORT")

    def test_refuse_foreign_container(self):
        owner = demo.ownership(create=True)
        with patch.object(demo, "resource", return_value={"Config": {"Labels": {}}}):
            with self.assertRaisesRegex(RuntimeError, "unowned"):
                demo.check_resource(owner, "container", owner["container"])

    def test_accept_owned_volume(self):
        owner = demo.ownership(create=True)
        item = {"Labels": {demo.LABEL: owner["id"]}}
        with patch.object(demo, "resource", return_value=item):
            self.assertEqual(demo.check_resource(owner, "volume", owner["volume"]), item)

    def test_refuse_replaced_cluster(self):
        owner = demo.ownership(create=True)
        owner["nodeIds"] = ["original-id"]
        with patch.object(demo, "cluster_nodes", return_value=[{"name": "node"}]), \
                patch.object(demo, "node_ids", return_value=["replacement-id"]):
            with self.assertRaisesRegex(RuntimeError, "container identities"):
                demo.check_cluster(owner)

    def test_cleanup_refuses_running_server(self):
        (demo.state() / "server.lock").write_text("123\n")
        with self.assertRaisesRegex(RuntimeError, "foreground"):
            demo.cleanup()

    def test_cleanup_preserves_volume_by_default(self):
        owner = demo.ownership(create=True)
        with patch.object(demo, "check_cluster", return_value=[]), \
                patch.object(demo, "check_resource", return_value={"owned": True}), \
                patch.object(demo, "run") as run:
            demo.cleanup()
        run.assert_called_once_with(["podman", "rm", "-f", owner["container"]])

    def test_policy_update_requires_exactly_one_row(self):
        with patch.object(demo, "sql", return_value="UPDATE 0"):
            with self.assertRaisesRegex(RuntimeError, "exactly one"):
                demo.set_slo(100)

    def test_finite_control_values(self):
        for value in ("nan", "inf", "-1", "1; DROP TABLE policy"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                demo.number(value)
        self.assertEqual(demo.number("750"), 750)

    def test_shell_and_powershell_compatibility(self):
        self.assertEqual(demo.compatibility(["roll-checkout.ps1", "-Version", "v41"]), ["roll", "v41"])
        self.assertEqual(demo.compatibility(["cleanup.sh", "--volumes"]), ["cleanup", "--volumes"])
        self.assertEqual(demo.compatibility(["cleanup.ps1", "-RemoveVolumes"]), ["cleanup", "--volumes"])
        self.assertEqual(demo.compatibility(["download.sh"]), ["build"])
        self.assertEqual(demo.compatibility(["stop-heartbeat.ps1"]), ["heartbeat", "off"])

    def test_instance_runtime_identity_is_required(self):
        with patch.object(demo, "get_json", return_value={
            "success": True, "data": {"instanceId": "foreign", "running": True, "components": []},
        }):
            with self.assertRaisesRegex(RuntimeError, "runtime identity"):
                demo.check()

    def test_every_component_must_be_running(self):
        components = [{"name": name, "status": "Running"} for name in demo.COMPONENTS]
        components[0]["status"] = "Starting"
        with patch.object(demo, "get_json", return_value={"success": True, "data": {
                "instanceId": demo.INSTANCE, "running": True, "revision": 1, "components": components}}):
            with self.assertRaisesRegex(RuntimeError, "not running"):
                demo.check()

    def test_query_results_are_the_dashboard_snapshot_rows(self):
        demo.environment()
        snapshot = [{"operation": "ADD", "identity": ["k"], "after": {"service": "checkout"}}]
        with patch.object(demo, "get_json", return_value=snapshot) as get:
            self.assertEqual(demo.results("checkout-health"), [{"service": "checkout"}])
        self.assertEqual(get.call_args.args[0], "http://127.0.0.1:8381/snapshot/checkout-health")
        with self.assertRaisesRegex(ValueError, "does not serve"):
            demo.results("unknown")

    def test_relay_sends_owned_namespace_deployments_to_the_k8s_source(self):
        demo.environment()
        owner = demo.ownership(create=True)
        with patch.object(demo.subprocess, "Popen") as popen:
            demo.relay()
        command = popen.call_args.args[0]
        self.assertEqual(command[2:6], [
            "--resource", "deployments", "--push-url",
            f"http://127.0.0.1:8380/api/v1/instances/{demo.INSTANCE}/sources/k8s/push"])
        self.assertEqual(command[command.index("--context") + 1], "k3d-" + owner["cluster"])
        self.assertEqual(command[command.index("--namespace") + 1], "otel-test")

    def test_kubectl_always_scopes_namespace_and_kubeconfig(self):
        demo.environment()
        demo.ownership(create=True)
        with patch.object(demo, "check_cluster", return_value=[{"name": "owned"}]), \
                patch.object(demo, "run") as run:
            demo.kubectl("get", "pods")
        command = run.call_args.args[0]
        self.assertEqual(command[1:5], [
            "--kubeconfig", str(demo.state() / "kubeconfig.yaml"), "--namespace", "otel-test",
        ])

    def test_query_metrics_sum_phases_and_change_kinds_by_query_name(self):
        common = ('component_role="continuousModel",component_kind="drasi.continuous-model/query",'
                  'graph_id="g",instance_id="otel-observability-server"')
        text = "\n".join([
            "# TYPE drasi_query_results_emitted counter",
            f'drasi_component_info{{component_id="q1",{common},component_name="slo-alert"}} 1',
            'drasi_component_info{component_id="s1",component_role="source",'
            'component_kind="drasi.source/otel",component_name="otel"} 1',
            'drasi_component_info{component_id="m1",component_role="continuousModel",'
            'component_kind="drasi.continuous-model/arithmetic",component_name="sum"} 1',
            'drasi_query_events_processed{component_id="m1"} 99',
            f'drasi_query_events_processed{{component_id="q1",{common},phase="bootstrap"}} 2',
            f'drasi_query_events_processed{{component_id="q1",{common},phase="steady"}} 10',
            f'drasi_query_results_emitted{{change_kind="add",component_id="q1",{common}}} 2',
            f'drasi_query_results_emitted{{change_kind="update",component_id="q1",{common}}} 1',
            f'drasi_query_results_emitted{{change_kind="add",component_id="q2",{common}}} 7',
        ])
        self.assertEqual(demo.query_metrics(text), {"slo-alert": (12, 3)})

    def test_optional_webhook_reaction_ignores_latency_samples(self):
        import yaml
        lines = (demo.TUTORIAL / "server-config.yaml").read_text().splitlines()
        start = lines.index("        # discord-alerts:")
        block = [line.replace("# ", "", 1) for line in lines[start:] if line.startswith("        #")]
        reaction = yaml.safe_load("\n".join(block))["discord-alerts"]
        self.assertEqual(reaction["kind"], "drasi.reaction/http")
        self.assertEqual(reaction["inputs"], ["slo-alert-notices", "missing-heartbeat"])
        routes = reaction["config"]["outputTemplates"]["routes"]
        self.assertEqual(set(routes["slo-alert-notices"]), {"added", "updated", "deleted"})
        notices = definition()["continuousModels"]["slo-alert-notices"]["config"]["query"]
        self.assertNotIn("latencyMs", notices)

    def test_helper_components_match_the_definition(self):
        graph = definition()
        names = {*graph["sources"], *graph["continuousModels"], *graph["reactions"]}
        self.assertEqual(demo.COMPONENTS, names)
        self.assertEqual(graph["reactions"]["dashboard"]["inputs"], list(demo.DASHBOARD))
        self.assertIn("autoInstallPlugins: false", (demo.TUTORIAL / "server-config.yaml").read_text())
        requests = (demo.TUTORIAL / "requests.http").read_text()
        self.assertNotIn("/computation", requests)
        self.assertNotIn("/results", requests)


def definition():
    import yaml
    config = yaml.safe_load((demo.TUTORIAL / "server-config.yaml").read_text())
    return config["instances"][0]["definition"]


if __name__ == "__main__":
    unittest.main()
