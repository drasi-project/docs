"""Black-box transport/lifecycle regression tests, not live Drasi proof.

Set DRASI_SSE_CLI to the tutorial-built binary before running unittest discovery.
"""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import signal
import subprocess
import tempfile
import threading
import unittest


BINARY = os.environ.get("DRASI_SSE_CLI")


@unittest.skipUnless(BINARY, "set DRASI_SSE_CLI to a locally built tutorial binary")
class CliTests(unittest.TestCase):
    def setUp(self):
        self.requests = []
        self.payload = (
            'data: {"output":{"alias":"q","component":"c","port":"out"},'
            '"sequence":1,"publishedAt":1,"changes":[]}\n\n'
        ).encode()
        self.content_type = "text/event-stream; charset=utf-8"
        self.snapshot = [{"operation": "ADD", "identity": {"namespace": "n", "id": "1"},
                          "after": {"MessageText": "Hello World", "Count": 2}}]
        self.position = "0"
        self.snapshot_failures = 0
        self.create_status = 201
        self.create_body = b'{"success":true,"data":{"revision":2}}'
        self.delete_status = 200
        self.keep_open = False
        self.connected = threading.Event()
        self.release = threading.Event()
        case = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                payload = self.rfile.read(int(self.headers["Content-Length"]))
                case.requests.append(("POST", self.path, json.loads(payload)))
                self.send_response(case.create_status)
                self.end_headers()
                self.wfile.write(case.create_body)

            def do_DELETE(self):
                case.requests.append(("DELETE", self.path, None))
                self.send_response(case.delete_status)
                self.end_headers()
                self.wfile.write(b'{"success":true}')

            def do_GET(self):
                case.requests.append(("GET", self.path, None))
                if self.path.startswith("/snapshot/"):
                    if case.snapshot_failures:
                        case.snapshot_failures -= 1
                        self.send_response(503)
                        self.end_headers()
                        self.wfile.write(b"The output snapshot is not ready")
                        return
                    body = json.dumps(case.snapshot).encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("x-drasi-output-position", case.position)
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return
                self.send_response(200)
                self.send_header("Content-Type", case.content_type)
                self.end_headers()
                self.wfile.write(case.payload)
                self.wfile.flush()
                case.connected.set()
                if case.keep_open:
                    case.release.wait(10)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.port = self.server.server_port
        self.base = f"http://127.0.0.1:{self.port}"
        self.addCleanup(self.stop_server)

    def stop_server(self):
        self.release.set()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)

    def command(self, *extra, direct=False):
        if direct:
            mode = ["--sse-url", f"{self.base}/events"]
        else:
            mode = [
                "--server", self.base, "--instance", "selected", "--query", "q",
                "--sse-port", str(self.port),
            ]
        return [BINARY, *mode, *extra]

    def execute(self, *extra, direct=False):
        return subprocess.run(
            self.command(*extra, direct=direct),
            text=True, capture_output=True, timeout=20,
        )

    def assert_cleanup(self):
        post = next(item for item in self.requests if item[0] == "POST")
        self.assertEqual(post[1], "/api/v1/instances/selected/reactions")
        self.assertEqual(post[2]["kind"], "drasi.reaction/sse")
        self.assertEqual(post[2]["inputs"], ["q"])
        expected = f"{post[1]}/{post[2]['name']}"
        self.assertIn(("DELETE", expected, None), self.requests)
        return post[2]

    def outputs(self, stdout):
        decoder, values, rest = json.JSONDecoder(), [], stdout.lstrip()
        while rest:
            value, end = decoder.raw_decode(rest)
            values.append(value)
            rest = rest[end:].lstrip()
        return values

    def test_snapshot_then_later_changes_log_and_disconnect_cleanup(self):
        self.position = "1"
        already = {"output": {"alias": "q"}, "sequence": 1, "changes": [{"operation": "ADD"}]}
        later = {"output": {"alias": "q"}, "sequence": 2, "changes": [
            {"operation": "REPLACE", "identity": {"namespace": "n", "id": "1"},
             "before": {"name": "café"}, "after": {"large": 18446744073709551615}}]}
        self.payload = (
            'data: {"type":"heartbeat","ts":1}\r\n\r\n'
            f"data: {json.dumps(already)}\r\n\r\n"
            f"data: {json.dumps(later)}\r\n\r\n"
        ).encode()
        with tempfile.TemporaryDirectory() as directory:
            log = Path(directory) / "events.json"
            result = self.execute("--log-file", str(log))
            self.assertEqual(log.read_text(), result.stdout)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("SSE stream closed", result.stderr)
        self.assertIn("1 current row(s) at position 1", result.stderr)
        snapshot, change = self.outputs(result.stdout)
        self.assertEqual(snapshot, self.snapshot)
        self.assertEqual(change["sequence"], 2)
        self.assertEqual(change["changes"][0]["after"]["large"], 2**64 - 1)
        self.assertEqual(self.assert_cleanup()["config"]["host"], "127.0.0.1")
        paths = [path for method, path, _ in self.requests if method == "GET"]
        self.assertEqual(paths, ["/events", "/snapshot/q"])

    def test_snapshot_only_waits_until_ready_and_removes_the_reaction(self):
        self.snapshot_failures = 2
        result = self.execute("--snapshot")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.outputs(result.stdout), [self.snapshot])
        self.assert_cleanup()
        paths = [path for method, path, _ in self.requests if method == "GET"]
        self.assertEqual(paths, ["/snapshot/q"] * 3)

    def test_existing_endpoint_is_never_created_or_deleted(self):
        payload = {
            "output": {"alias": "items", "component": "source", "port": "out"},
            "sequence": 42, "publishedAt": 123, "changes": [
                {"operation": "PATCH", "identity": {"namespace": "s", "id": "1"},
                 "after": {"name": None}, "removedProperties": ["old"]},
                {"operation": "DELETE", "identity": {"namespace": "s", "id": "1"}},
            ],
        }
        self.payload = ("data: " + json.dumps(payload) + "\n\n").encode()
        result = self.execute(direct=True)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(json.loads(result.stdout), payload)
        self.assertEqual(self.requests, [("GET", "/events", None)])

    def test_malformed_json_and_wrong_content_type_fail_after_cleanup(self):
        for payload, content_type, diagnostic in [
            (b"data: not-json\n\n", "text/event-stream", "Invalid JSON"),
            (b"data: \xff\n\n", "text/event-stream", "Invalid UTF-8"),
            (b"data: {}\n", "text/event-stream", "incomplete event"),
            (b"<html>wrong endpoint</html>", "text/html", "Expected text/event-stream"),
        ]:
            with self.subTest(diagnostic=diagnostic):
                self.requests.clear()
                self.payload = payload
                self.content_type = content_type
                result = self.execute()
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn(diagnostic, result.stderr)
                self.assert_cleanup()

    def test_bad_log_path_does_not_create_a_reaction(self):
        with tempfile.TemporaryDirectory() as directory:
            result = self.execute("--log-file", str(Path(directory) / "missing/events.json"))
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("Could not open event log", result.stderr)
        self.assertEqual(self.requests, [])

    def test_ambiguous_create_failure_is_reported_without_retry(self):
        self.create_status = 500
        self.create_body = b'{"code":"PERSISTENCE_FAILED","message":"applied but persistence failed"}'
        result = self.execute()
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("PERSISTENCE_FAILED", result.stderr)
        self.assertIn("Creation was not confirmed", result.stderr)
        self.assertEqual(len(self.requests), 1)
        self.assertEqual(self.requests[0][0], "POST")
        self.assertIn(self.requests[0][2]["name"], result.stderr)
        self.assertEqual(result.stdout, "")

    def test_ctrl_c_and_sigterm_cleanup_and_cleanup_failure_exit_status(self):
        self.keep_open = True
        for delete_status, exit_status, stop in [
                (200, 0, signal.SIGINT), (500, 1, signal.SIGINT), (200, 0, signal.SIGTERM)]:
            with self.subTest(delete_status=delete_status, signal=stop):
                self.requests.clear()
                self.connected.clear()
                self.delete_status = delete_status
                process = subprocess.Popen(
                    self.command(), text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                )
                try:
                    self.assertTrue(self.connected.wait(5), "CLI did not connect")
                    lines, closed = [], 0
                    while closed < 2:
                        line = process.stdout.readline()
                        lines.append(line)
                        if line == "":
                            break
                        if line in ("]\n", "}\n"):
                            closed += 1
                    process.send_signal(stop)
                    stdout, stderr = process.communicate(timeout=10)
                    stdout = "".join(lines) + stdout
                finally:
                    if process.poll() is None:
                        process.kill()
                        process.communicate()
                self.assertEqual(process.returncode, exit_status, stderr)
                snapshot, change = self.outputs(stdout)
                self.assertEqual(snapshot, self.snapshot)
                self.assertEqual(change["sequence"], 1)
                self.assert_cleanup()
                if delete_status == 500:
                    self.assertIn("Failed to delete reaction", stderr)


if __name__ == "__main__":
    unittest.main()
