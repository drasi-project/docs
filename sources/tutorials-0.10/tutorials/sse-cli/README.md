# Drasi SSE CLI

Watch a continuous query while changing its source data. Query results leave
Drasi Server only through reactions, so the CLI adds one for you:

- **Watch** (default): add a temporary **SSE reaction** that reads the query,
  print the query's current rows (the reaction's snapshot), then every later
  change, and remove the reaction when you press Ctrl-C.
- **Snapshot** (`--snapshot`): the same, but print the current rows and exit.
- **Existing endpoint** (`--sse-url`): observe an SSE endpoint that already
  exists, without changing the server.

This helper is built from this repository, not from Server's separate
`examples/sse-cli`. It prints the JSON the endpoint sends, without
converting it.

## Build the local helper

Drasi Server is built from source for these tutorials; follow
[Getting Drasi Server](../../README.md#getting-drasi-server) to install the
prerequisites and clone the three repositories side by side on the matching
branch. Then build and start a Server instance with a running query and the
`drasi-reaction-sse` plugin, for example with the
[Getting Started tutorial](../getting-started). The instance must accept new
reactions through the API (Server must not be read-only).

The helper needs Python 3, `rustup` and Rust `1.95.0`. From
`learning-drasi-server/`:

```bash
python3 tutorials/sse-cli/scripts/build.py \
  --destination tutorials/sse-cli/bin/drasi-sse-cli \
  --state tutorials/sse-cli/bin/provenance.json

python3 tutorials/sse-cli/scripts/build.py \
  --destination tutorials/sse-cli/bin/drasi-sse-cli \
  --state tutorials/sse-cli/bin/provenance.json \
  --verify-only
```

The builder first runs `cargo fetch --locked` for this tutorial's manifest,
which downloads only the crate versions its committed `Cargo.lock` names, and
then builds that manifest with `--offline --locked -j 1`. It defaults to
`../drasi-server/target` and the debug profile; `--target-dir`,
`--profile release`, and `--toolchain` are explicit overrides. It does not
install a toolchain: a missing toolchain is an error.
Coordinate access to the shared target directory when other builds are running.
Do not inherit a cross-compilation target into a local build.

`--destination` is the exact installed executable path, and `--state` is the
provenance JSON path. For example, Getting Started can choose its own
`tutorials/getting-started/bin/drasi-sse-cli` and adjacent provenance file.
The receipt records the build command, compiler, source/lockfile SHA256 values,
and installed executable SHA256. `--verify-only` checks this checkout and that
installed binary without invoking Cargo. Rebuild after changing CLI sources.
This receipt covers the CLI only, not Server or plugin provenance.

## Trigger and observe a change

Keep the [Getting Started](../getting-started) server running. In another
terminal (Getting Started's `python3 scripts/demo.py stream <query>` runs the
same command):

```bash
tutorials/sse-cli/bin/drasi-sse-cli \
  --server http://127.0.0.1:8180 \
  --instance getting-started-server \
  --query message-counts --sse-port 8181
```

The CLI reports on stderr:

```text
Creating SSE reaction 'sse-cli-488bed436efe' for query 'message-counts'... done.
Connected to SSE stream at http://127.0.0.1:8181/events
Snapshot of query 'message-counts': 4 current row(s) at position 0.
Changes follow (Ctrl-C to stop).
```

Between the last two lines it prints the snapshot on stdout: a JSON array with
one `ADD` per current row. Then perform the tutorial's next message insert,
update, or delete in its database terminal and watch the change arrive. The
CLI is an observer, not a replacement source or a row cache. Press **Ctrl-C**
to stop; the CLI removes its reaction (`Reaction 'sse-cli-...' deleted.`).
Status messages go to stderr; only JSON data goes to stdout.

An aggregate such as `message-counts` reports a changed count as a `REPLACE`
of its row, and a row leaving a query is a `DELETE` even if its source row was
updated rather than deleted.

To print only the current rows, add `--snapshot`. The CLI adds the reaction,
reads its snapshot, removes the reaction and exits.

## What the CLI prints

Each item of the snapshot array is one current row:

```json
{
  "operation": "ADD",
  "identity": {
    "namespace": "drasi.output/a2a760abdb4f2e4057648a3c66220f0401c13ea34577f1bc83217da7aeff7229",
    "id": "1e5882894543c3ce"
  },
  "after": {"Count": 2, "MessageText": "Hello World"},
  "element": {"kind": "node", "labels": ["MessageCount"]},
  "effectiveFrom": 1796835730458
}
```

Each later event is one batch of changes of the query's output:

```json
{
  "output": {"alias": "message-counts", "component": "4d19e013-ddde-457e-ad09-6c5a12d5d892", "port": "out"},
  "sequence": 1,
  "publishedAt": 1796835732123,
  "changes": [
    {
      "operation": "REPLACE",
      "identity": {
        "namespace": "drasi.output/a2a760abdb4f2e4057648a3c66220f0401c13ea34577f1bc83217da7aeff7229",
        "id": "1e5882894543c3ce"
      },
      "before": {"Count": 2, "MessageText": "Hello World"},
      "after": {"Count": 3, "MessageText": "Hello World"},
      "element": {"kind": "node", "labels": ["MessageCount"]},
      "effectiveFrom": 1796835732112
    }
  ]
}
```

The CLI pretty-prints these, with keys sorted. Fields:

| Field | Meaning |
| --- | --- |
| `operation` | `ADD`, `REPLACE` (a full new row), `PATCH` (only the properties being set) or `DELETE` |
| `identity` | The row's identity; a later change to the same row carries the same identity |
| `before`, `after` | The row before and after the change, where the change has them |
| `output.alias` | The reaction's input, here the query's name |
| `output.component` | The ID Server assigned to the query |
| `sequence` | The change's position in that output |
| `publishedAt` | When the reaction published it (Unix milliseconds), not business time |

The CLI preserves nested objects, lists, nulls, large numbers, and every field
the endpoint sends. It does not apply patches, merge a row cache, or infer
missing images.

### How the snapshot and the stream fit together

The CLI opens the reaction's `/events` stream first, then reads
`/snapshot/<query>`. The snapshot's `x-drasi-output-position` header says
which `sequence` it already includes, so the CLI skips stream events up to
that position: no change is lost or printed twice between the two. A reaction
answers `503` until its input is ready; the CLI retries the snapshot for up to
60 seconds.

## Command-line contract

```text
drasi-sse-cli --server URL --instance ID --query NAME [--snapshot] [OPTIONS]
drasi-sse-cli --sse-url URL [--debug] [--log-file FILE]
```

| Option | Meaning |
| --- | --- |
| `-s`, `--server` | Server API base URL; alternatively `DRASI_SERVER_URL` |
| `-i`, `--instance` | Instance containing the query; alternatively `DRASI_INSTANCE_ID` |
| `-q`, `--query` | Name of the query; alternatively `DRASI_QUERY` |
| `--snapshot` | Print the current rows and exit |
| `-p`, `--sse-port` | Temporary reaction's HTTP port, default `8090`; choose an unused nonzero port |
| `--sse-host` | Reaction bind IP, default **`127.0.0.1`** |
| `--sse-url` | Connect to an existing endpoint; no creation or deletion |
| `-d`, `--debug` | Show heartbeats, skipped events and SSE protocol lines on stderr |
| `-l`, `--log-file` | Append the same pretty-printed JSON as stdout to a file |
| `-h`, `--help` | Show full usage |

`--sse-url` is a separate mode and cannot be combined with `--server`,
`--instance`, `--query` (including their environment variables),
`--snapshot`, `--sse-port`, or `--sse-host`.

The reaction binds loopback by default rather than exposing query results to the
network. The CLI connects to `http://<server-host>:<sse-port>/`; this listener
is separate from the API port and serves HTTP even if the API uses HTTPS. A
reaction on any other address needs the reaction's own authentication, which
the CLI does not configure. If Server is remote, prefer an authenticated
tunnel or proxy to an existing endpoint with `--sse-url`. For IPv6 loopback,
use `--sse-host ::1` and an appropriate `[::1]` Server URL.

To watch two queries, run two terminals with different unused `--sse-port`
values. Creation and deletion both address the selected instance; the CLI
never removes a reaction it did not add.

```bash
tutorials/sse-cli/bin/drasi-sse-cli \
  -s http://127.0.0.1:8180 -i getting-started-server -q message-counts \
  --log-file events.json | jq '.changes[]?'
```

The log is a sequence of pretty-printed JSON values (the snapshot array, then
one object per event), not a single JSON array or one-line NDJSON. Tools such
as `jq` can read that sequence.

### Existing endpoint

For an already-configured SSE reaction, such as a tutorial's `dashboard`
reaction:

```bash
tutorials/sse-cli/bin/drasi-sse-cli --sse-url http://127.0.0.1:8381/events
```

No instance or query is involved, and nothing is created or deleted. The CLI
prints each event as it arrives, starting with the next change; read the
reaction's `/snapshot/<input>` yourself if you need the current rows.

## Transport, cleanup, and limits

The CLI adds the reaction with
`POST /api/v1/instances/<instance>/reactions`: a unique `sse-cli-<id>` name,
`kind: drasi.reaction/sse`, `inputs: [<query>]`, and the chosen host,
port and `ssePath: /events`. Server acknowledges the reaction before its
listener accepts connections, so the CLI retries refused connections for up to
30 seconds. On exit it sends
`DELETE /api/v1/instances/<instance>/reactions/<name>`.

The parser assembles complete SSE events across HTTP chunks, handles UTF-8
characters split between chunks, LF/CRLF/CR line endings, and joins multiple
`data:` lines. Heartbeats of the form `{"type":"heartbeat","ts":123}` are
excluded from stdout/logs; debug mode shows their timestamp.

Ctrl-C (or SIGTERM) after creation closes the connection and deletes **only
this CLI's** reaction. Stream, JSON, UTF-8, stdout/log write, and cleanup
failures produce diagnostics and a nonzero exit status. Opening a bad log path
fails before creating a reaction. A failed create request reports the
generated reaction name to inspect if the server completed an ambiguous
request. Forced termination or an unreachable server can prevent cleanup; list
the instance's reactions (`GET .../reactions`) and delete only the
`sse-cli-...` one.

The CLI does **not** silently reconnect when the stream ends: a server close
may mean missed changes, so it reports failure. Run it again to start from a
new snapshot.

## Contributor checks

From `learning-drasi-server/`, with exclusive access to the shared Rust target:

```bash
rustup run 1.95.0 cargo fmt --manifest-path tutorials/sse-cli/Cargo.toml --check
rustup run 1.95.0 cargo test --manifest-path tutorials/sse-cli/Cargo.toml \
  --target-dir ../drasi-server/target --offline --locked -j 1

DRASI_SSE_CLI="$PWD/tutorials/sse-cli/bin/drasi-sse-cli" \
  PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover \
  -s tutorials/sse-cli/tests -v
```

Rust tests cover framing, mode selection, binding, the reaction body, and
payload preservation. Python tests run the CLI against a locally owned mock
server: snapshot handover, `--snapshot`, logging, errors, Ctrl-C and SIGTERM
cleanup, and the connect-only mode. These are regression checks, **not live
Drasi proof**. For live validation, run Getting Started's
`bash scripts/run-end-to-end.sh`: it drives the CLI against real source
changes and confirms its temporary reactions disappear.
