<!-- DO NOT EDIT. Generated from _index.md by scripts/render-tutorials.py. Edit _index.md and run `python3 scripts/render-tutorials.py`. -->

Drasi Server keeps query results up to date as data changes. You describe what
matters with a Continuous Query, then connect a Reaction to act on changes to
its results. This tutorial builds a live message monitor: first show every
message, then filter, count, detect inactivity, and join messages to locations
received from a different system.

You will insert, update, and delete database rows yourself and watch the result
changes in the console and an SSE terminal. The scenario uses five queries,
two Sources, a Log Reaction, and temporary SSE Reactions. There is no application
code to write.

| Step | What you do |
| --- | --- |
| [1. Set up](#step-1-of-8-set-up-your-environment) | Build the current local Server, Core plugins, and SSE CLI |
| [2. Start the database](#step-2-of-8-set-up-the-tutorial-database) | Load four sample messages into PostgreSQL |
| [3. Run the first query](#step-3-of-8-run-your-first-drasi-server) | See inserts, updates, and deletes through `all-messages` |
| [4. Filter messages](#step-4-of-8-add-a-continuous-query-with-criteria) | Add `hello-world-senders` and see it in the running graph |
| [5. Count messages](#step-5-of-8-add-an-aggregation-query-and-stream-it) | Add `message-counts` and stream its changes through SSE |
| [6. Detect inactivity](#step-6-of-8-add-time-based-detection) | Watch `inactive-senders` change without new database writes |
| [7. Join locations](#step-7-of-8-add-cross-source-joins) | Join the message feed with live HTTP location updates |
| [8. Keep query state](#step-8-of-8-keep-query-state-across-restarts) | Move the running queries to durable storage, then restart Server and see them resume instead of rebuilding |

**One graph definition describes the whole instance.** Drasi Server hosts
DrasiLib instances, and each instance is described by one *graph definition*:
a YAML document that lists its `sources`, `bootstrapProviders`,
`continuousModels` (a Continuous Query is a continuous model of kind
`drasi.continuous-model/query`), `reactions` and `stateStores`. Each component is keyed by
its name, and its `inputs` name the components it reads. Server builds the
running graph from that definition, and every change you make through the API
is a change to the definition.

An `inputs` entry names any upstream component, not just a Source. You will
reuse the `all-messages` query's output for filtering, counting, and joining,
instead of repeating the message projection or introducing another connector.

**Results leave the graph only through reactions.** There is no API that reads
a query's rows directly. To look at a query, you add a reaction that reads it:
the Log Reaction prints changes, and an SSE Reaction serves the query's current
rows (its snapshot) and then every change. The `results` and `stream` helpers
below add a temporary SSE Reaction for you and remove it afterwards.

## Step 1 of 8: Set Up Your Environment
This tutorial runs Drasi Server built from source. Follow
[Getting Drasi Server](../../README.md#getting-drasi-server) to install the
prerequisites and clone `drasi-core`, `drasi-server` and
`learning-drasi-server` side by side on the matching branch:

```text
drasi/
  drasi-core/
  drasi-server/
  learning-drasi-server/
    tutorials/getting-started/
    tutorials/sse-cli/
```

This tutorial also needs `curl` and a running **Podman** (on macOS, start your
Podman machine first). On Windows, follow the bash commands in WSL2 or use the
[local Dev Container](dev-container/). The first build can take much longer
than the walkthrough; reserve enough disk space for Rust build artifacts.
The [local source build page](download-binary/) summarises these steps; a
standard single-repository [Codespace is not sufficient](github-codespace/).

In a terminal, change to `learning-drasi-server/tutorials/getting-started`.
**All commands below run from this directory**, not from `drasi-server/`.

```bash
cp .env.example .env
python3 scripts/demo.py build
python3 scripts/demo.py build-cli
python3 scripts/demo.py verify-build
```

`build` compiles Server and six plugins: the PostgreSQL Source and its
Bootstrap Provider, the HTTP Source, the Log and SSE Reactions, and
`drasi-continuous-model-query`, which runs continuous queries
(`drasi.continuous-model/query`). Server loads plugins only at startup and creates a
query only when the query plugin is loaded. The query plugin includes the
standard middleware and JQ support. The RocksDB store that the Source uses from
Step 3, and the queries from Step 8, is part of Server itself. The build records
source/build provenance and copies the exact artifacts to a private
hash-checked bundle. `build-cli` builds this
repository's `tutorials/sse-cli`, installs a private copy, and records its
provenance. Every start verifies the bundle; every `stream` command verifies
the CLI. After editing either checkout or the CLI, rebuild the corresponding
artifacts.

Both commands use `../../../drasi-server/target` for Cargo output unless you set
`CARGO_TARGET_DIR`. Do not share a Cargo target with another simultaneous
build. The helper compiles one crate at a time (`CARGO_BUILD_JOBS=1`) to limit
memory use; export a larger `CARGO_BUILD_JOBS` value to build faster when your
machine has the memory.

The `.env` defaults select run `getting-started-cg`, PostgreSQL port `5532`,
Server API `8180`, SSE `8181`, HTTP Source `8182`, and viewer `5173`.
Everything binds to `127.0.0.1`. For another run, choose a new `DRASI_RUN_ID`
**and five free ports** before starting. Helpers read `.env` in each terminal;
the curl examples and `requests.http` use the defaults, so adjust their URLs if
you change ports. `POSTGRES_PASSWORD` is the password Server reads for the
PostgreSQL Source; the database credentials in the sample are for this isolated
local database only.

Use **Terminal 1** for Server, **Terminal 2** for SQL and REST calls, and
**Terminal 3** for SSE. The helper scripts keep process and container ownership
separate from the query concepts you are learning.

## Step 2 of 8: Set Up the Tutorial Database
Start the database:

```bash
python3 scripts/demo.py database
```

The helper creates a labeled Podman container and volume owned by this run
(PostgreSQL 16 with logical replication), and loads `database/init.sql` into an
empty database. The script creates the `drasi_pub` publication for inserts,
updates and deletes. It refuses resources owned by another run and **never
resets or reseeds an existing database**. It needs no shared container network
or Compose provider.

The `Message` table contains:

| Field | Type | Purpose |
| --- | --- | --- |
| MessageId | integer | Unique message identifier |
| From | varchar(50) | Sender |
| Message | varchar(200) | Message text |
| CreatedAt | timestamp | Database insertion time |

Verify the data:

```bash
python3 scripts/demo.py sql 'SELECT "MessageId", "From", "Message" FROM "Message" ORDER BY "MessageId";'
```

```text
1|Buzz Lightyear|To infinity and beyond!
2|Brian Kernighan|Hello World
3|Antoninus|I am Spartacus
4|David|I am Spartacus
```

The `sql` helper sends your SQL to `psql` inside the **owned** container with
`ON_ERROR_STOP=1`. It also accepts SQL on stdin, which avoids shell quoting
problems in the exercises below.

## Step 3 of 8: Run Your First Drasi Server
`configs/getting-started-step-3.yaml` is a Server configuration with one
instance, `getting-started-server`. Its graph definition has a PostgreSQL
Source `my-postgres`, its bootstrap provider, one query and `log-reaction`:

```yaml
instances:
  - configurationStore:
      kind: redb
      path: ./data/configuration.redb
      keyFile: ./data/configuration.key
    definition:
      version: 1
      instance:
        id: getting-started-server
      stateStores:
        durable:
          kind: drasi.state-store/rocksdb
          config:
            path: ./data/durable
      sources:
        my-postgres:
          kind: drasi.source/postgres-changes
          stateStore: durable
          bootstrap:
            provider: my-postgres-bootstrap
          config:
            host: 127.0.0.1
            port: ${env:POSTGRES_PORT:-5532}
            database: getting_started
            user: drasi_user
            password: ${env:POSTGRES_PASSWORD}
            sslMode: disable
            publication: drasi_pub
            coordinatedSnapshot: true
            persistent: true
            tables: [Message]
            tableKeys:
              - table: Message
                keyColumns: [MessageId]
      bootstrapProviders:
        my-postgres-bootstrap:
          kind: drasi.bootstrap-provider/postgres-coordinated-changes
      continuousModels:
        all-messages:
          kind: drasi.continuous-model/query
          inputs: [my-postgres]
          config:
            language: gql
            query: |
              MATCH (m:Message)
              RETURN m.MessageId AS MessageId, m.From AS From, m.Message AS Message
            result:
              label: Message
      reactions:
        log-reaction:
          kind: drasi.reaction/log
          inputs: [all-messages]
          config:
            output: stdout
            format: compact
            includeHeader: true
```

Each component has a `kind`, the plugin that runs it, and a `config` that the
plugin validates. `${env:NAME}` reads an environment variable each time Server
starts; the helper supplies `POSTGRES_PORT` and `POSTGRES_PASSWORD` from `.env`.

The Source reads existing rows through its paired bootstrap provider and then
follows database changes through logical replication. It creates and owns its
own replication slot, and keeps its position in that slot in the `durable`
store, RocksDB files under `data/durable` in the run directory, so it never
misses a change while Server is stopped. `coordinatedSnapshot: true` lets every
new reader start from a consistent snapshot while the Source keeps streaming.

`all-messages` names no store, so it keeps its indexes in memory, the store
that always exists. In Step 8 you will move the running queries to the
`durable` store as well.

The durable store keeps each component's data under the component's ID, which
Server gives each component. `configurationStore` keeps the instance's
configuration, with those IDs, in a file under `data/` in the run directory, so
the Source has the same ID, and finds its position, after a restart. Server
checks this before it stores anything. Without a configuration store it refuses
a component that keeps data in a durable store and has no `id` of its own (rule
`M1.i`), because the component would get a new ID at every start and never find
that data again. The other way out is `predictableComponentIds: true` beside
`definition`: Server then derives each such ID from the component's name, kind,
inputs, store and the settings that decide its stored state, so the ID is the
same at every start without a configuration store, and a change of those
settings starts the component's state afresh. This tutorial keeps the store.

`all-messages` is a GQL query. `MATCH` selects every `Message` node and
`RETURN` projects three fields. There is no filter, so its result set is every
message, kept current. A relational row is represented as a graph node; you can
use GQL or openCypher (the default `language`) to query it.

**`result.label` names the result nodes published by this query.** Each result
node has the returned fields, a stable identity, and label `Message`. It is a
new result node, not the original PostgreSQL node with all of its properties.
Later queries can match this label by naming `all-messages` in `inputs`.

In **Terminal 1**:

```bash
python3 scripts/demo.py start
```

On first start this copies the step-3 configuration to
`.runtime/getting-started-cg/getting-started.yaml`, and Server seeds the
instance's configuration store from its definition. From then on the store
holds the configuration: you change the instance through the API, and later
starts continue from what the store holds. API changes are also written back to
the working copy because `persistConfig: true`; the checked-in reference
configurations are never modified.

Server loads only the local hash-checked plugin directory.
`autoInstallPlugins: false` stops Server from downloading plugins. `--skip-verification`
is used only for this unsigned local development bundle, not arbitrary
downloaded plugins. Missing or changed artifacts are an error, not a reason to
download replacements. The optional Web UI is disabled (`enableUi: false`); it
is not required for this walkthrough.

Wait for `READY: getting-started-server`, then verify in **Terminal 2**:

```bash
python3 scripts/demo.py check
curl --fail-with-body http://127.0.0.1:8180/api/v1/instances/getting-started-server/runtime
```

The runtime response names the instance, whether it runs, the definition's
`revision`, and each component's status:

```json
{"success":true,"data":{"instanceId":"getting-started-server","runtime":"computationGraph",
 "running":true,"revision":1,"converged":true,"components":[
  {"name":"all-messages","id":"…","role":"continuousQuery","status":"Running"},
  {"name":"log-reaction","id":"…","role":"reaction","status":"Running"},
  {"name":"my-postgres","id":"…","role":"source","status":"Running"}]},"error":null}
```

`/health` alone does not establish that this instance and its components are
running. If startup fails, read the Server error; do not stop unrelated
processes to free a port.

To see the definition Server is running, export it:

```bash
curl --fail-with-body -H 'Accept: application/yaml' \
  http://127.0.0.1:8180/api/v1/instances/getting-started-server/definition
```

### View the current results

```bash
python3 scripts/demo.py results all-messages
```

There should be four rows, including:

```json
{"From": "Brian Kernighan", "Message": "Hello World", "MessageId": 2}
```

`results` adds a temporary SSE Reaction that reads `all-messages`, reads that
reaction's snapshot of the query (`GET /snapshot/all-messages` on the
reaction's own port), prints each row, and removes the reaction. Results are
current state, not an event history. Ordering is not guaranteed.

### Cause an insert, update, and delete

In **Terminal 2**, insert your first message:

```bash
python3 scripts/demo.py sql <<'SQL'
INSERT INTO "Message" ("From", "Message") VALUES ('You', 'My first message!');
SQL
```

In Terminal 1, the Log Reaction prints an `ADD` from `all-messages`:

```text
[8b051bea-…] Output 'all-messages' sequence 1 (1 changes):
[8b051bea-…]   [ADD] {"From":"You","Message":"My first message!","MessageId":5}
```

Each line starts with the ID of `log-reaction`, which Server assigned; the
header names the query and the position of the change in its output.

Now update it:

```bash
python3 scripts/demo.py sql <<'SQL'
UPDATE "Message" SET "Message" = 'My first UPDATED message!' WHERE "From" = 'You';
SQL
```

The Log Reaction prints `UPDATE`, with the old row, `->`, and the new row.
Finally:

```bash
python3 scripts/demo.py sql <<'SQL'
DELETE FROM "Message" WHERE "From" = 'You';
SQL
```

It prints `DELETE`. After each operation, run `results all-messages` again
to see the matching current state. IDs and log ordering can vary. These
examples assume the fresh database; using a sender name avoids depending on
the next serial ID.

**Checkpoint:** you caused all three changes and observed both current query
results and reaction notifications. A change to the Source generates a
notification only when it changes the query's result.

## Step 4 of 8: Add a Continuous Query with Criteria
Who sent messages containing exactly `Hello World`? Add a query to the running
Server without restarting. The request body, `configs/hello-world-senders.yaml`,
is the query's definition entry with its `name`:

```yaml
name: hello-world-senders
kind: drasi.continuous-model/query
inputs: [all-messages]
config:
  query: |
    MATCH (m:Message)
    WHERE m.Message = 'Hello World'
    RETURN m.MessageId AS Id, m.From AS Sender
  result:
    label: HelloWorldSender
```

This is **direct query chaining**. The input is `all-messages`, not
`my-postgres`. The new query starts from the upstream query's current rows and
then consumes its changes. It needs neither a second PostgreSQL connection nor
an intermediate re-ingestion Source. `WHERE` filters the result; `RETURN`
renames the fields to `Id` and `Sender`. In Terminal 2:

```bash
curl --fail-with-body -X POST http://127.0.0.1:8180/api/v1/instances/getting-started-server/continuous-models \
  -H 'Content-Type: application/yaml' --data-binary @configs/hello-world-senders.yaml
```

The response (`201 Created`) carries the new `revision` of the instance's
configuration, the `change` Server recorded, and the `component` as stored:

```json
{"success":true,"data":{"revision":4,"change":{…},
 "component":{"name":"hello-world-senders","kind":"drasi.continuous-model/query","version":"1",
  "inputs":["all-messages"],"config":{…}}},"error":null}
```

`revision` counts every accepted change to the instance's configuration,
including the temporary reactions `results` added and removed. Each change is
also in the instance's journal (`GET .../changes`). The response means Server
accepted the change; the query is running when `check` lists it as `Running`.

Now make the Log Reaction print both queries. The Log Reaction binds its
`inputs` when it is built, so a plain `PUT` that changes them is refused with
`component 'log-reaction' binds its own inputs, which cannot change while it
is built`. The `replace=true` directive tells Server to recreate the reaction
with its new inputs instead. Send the new entry
(`configs/log-reaction.yaml`) with it:

```bash
curl --fail-with-body -X PUT \
  'http://127.0.0.1:8180/api/v1/instances/getting-started-server/reactions/log-reaction?replace=true' \
  -H 'Content-Type: application/yaml' --data-binary @configs/log-reaction.yaml
python3 scripts/demo.py results hello-world-senders
```

Brian Kernighan is already in the current results: `{"Id": 2, "Sender": "Brian Kernighan"}`.
The Log Reaction prints the changes that happen after it starts; it does not
replay changes made before it existed.

### See the graph

Server built a graph from the definition. Print it:

```bash
python3 scripts/demo.py graph
```

```text
Graph getting-started-server (revision 8)

Components:
  my-postgres-bootstrap  bootstrap provider  -
  my-postgres            source              Running
  all-messages           continuous query    Running
  hello-world-senders    continuous query    Running
  log-reaction           reaction            Running

Connections:
  my-postgres-bootstrap -> my-postgres  (bootstrap)
  my-postgres -> all-messages
  all-messages -> hello-world-senders
  all-messages -> log-reaction
  hello-world-senders -> log-reaction
```

The helper reads the instance's definition (`GET .../definition`) for the
connections, each component's `inputs` and `bootstrap`, and its runtime
(`GET .../runtime`) for each component's status. A bootstrap provider has no
status of its own: it runs when a reader asks for starting rows.

`all-messages -> hello-world-senders` carries both what the new query needed
to start, the current `all-messages` rows, and every later change. That is how
a query added to a running graph starts from the upstream query's current
results instead of an empty state.

Now insert Alice's matching message and Bob's non-matching message:

```bash
python3 scripts/demo.py sql <<'SQL'
INSERT INTO "Message" ("From", "Message") VALUES ('Alice', 'Hello World');
INSERT INTO "Message" ("From", "Message") VALUES ('Bob', 'Goodbye World');
SQL
```

The Log Reaction prints an `ADD` for Alice from both queries and an `ADD` for
Bob only from `all-messages`. Check the filtered results again: Brian and Alice
appear; Bob does not. `configs/getting-started-step-4.yaml` is the reference
after this step.

**Checkpoint:** one query's output now feeds both a reaction and another query,
and the same database changes drive both result sets.

## Step 5 of 8: Add an Aggregation Query and Stream It
`message-counts` counts how many times each message text appears
(`configs/message-counts.yaml`):

```yaml
name: message-counts
kind: drasi.continuous-model/query
inputs: [all-messages]
config:
  query: |
    MATCH (m:Message)
    RETURN m.Message AS MessageText, count(m) AS Count
  result:
    label: MessageCount
```

The non-aggregate field `MessageText` defines each group. Drasi maintains
`Count` incrementally as messages enter, leave, or change groups. This query
reuses the same labeled message projection as the filter.

```bash
curl --fail-with-body -X POST http://127.0.0.1:8180/api/v1/instances/getting-started-server/continuous-models \
  -H 'Content-Type: application/yaml' --data-binary @configs/message-counts.yaml
python3 scripts/demo.py results message-counts
```

At this point `Hello World` has count `2` (Brian and Alice), and `I am Spartacus`
has count `2`. No repeated database scans are needed for subsequent updates.

### Stream result changes

An SSE Reaction (`drasi.reaction/sse`) serves the queries it reads to
connected clients: `/events` streams every change, and `/snapshot/<query>`
returns a query's current rows. Its plugin was already built and loaded in
Step 1. The local SSE CLI adds a
temporary SSE Reaction, prints the query's current rows and then every change,
and removes its reaction when you stop it.

In **Terminal 3**:

```bash
python3 scripts/demo.py stream message-counts
```

This verifies and runs the locally built CLI with:
`--server http://127.0.0.1:8180 --instance getting-started-server
--query message-counts --sse-port 8181 --sse-host 127.0.0.1`.
The instance argument matters: component APIs are instance-scoped.
It first prints `Snapshot of query 'message-counts': 4 current row(s)` and the
rows; wait for `Changes follow` before changing data.

In Terminal 2:

```bash
python3 scripts/demo.py sql <<'SQL'
INSERT INTO "Message" ("From", "Message") VALUES ('Eve', 'Hello World');
SQL
```

The stream shows the count changing from `2` to `3`:

```json
{
  "changes": [
    {
      "after": {"Count": 3, "MessageText": "Hello World"},
      "before": {"Count": 2, "MessageText": "Hello World"},
      "effectiveFrom": 1796834430411,
      "element": {"kind": "node", "labels": ["MessageCount"]},
      "identity": {"id": "1e5882894543c3ce", "namespace": "drasi.output/e9ee20e9…"},
      "operation": "REPLACE"
    }
  ],
  "output": {"alias": "message-counts", "component": "bf24286e-…", "port": "out"},
  "publishedAt": 1796834430467,
  "sequence": 1
}
```

Every change names its `operation` (`ADD`, `REPLACE`, `PATCH` or `DELETE`),
the row's `identity`, and the `before` and `after` rows it carries. Use the
`identity`, not the row's values, to match a change to a row you already have.
`output` names the query (`alias`) and `sequence` is the change's position in
the query's output. `publishedAt` is when the reaction published the change,
in milliseconds.

Delete Eve's message:

```bash
python3 scripts/demo.py sql <<'SQL'
DELETE FROM "Message" WHERE "From" = 'Eve';
SQL
```

The same row, with the same `identity`, changes from `3` back to `2`. Check
`results message-counts` to confirm. Press **Ctrl+C in Terminal 3** before
moving to the next stream. `configs/getting-started-step-5.yaml` intentionally
omits the temporary reaction.

The CLI opens the event stream before it reads the snapshot and skips the
changes the snapshot already holds, so nothing falls between them. The stream
is **live observation, not durable replay**: if it disconnects, run the CLI
again to start from a new snapshot.

## Step 6 of 8: Add Time-Based Detection
`inactive-senders` detects people whose latest observed message change was at
least 20 seconds ago. A time condition alone would only be re-evaluated when
data changes. `drasi.trueLater` schedules another evaluation so that a sender
can become inactive even when no further data arrives
(`configs/inactive-senders.yaml`):

```yaml
name: inactive-senders
kind: drasi.continuous-model/query
inputs: [my-postgres]
config:
  query: |
    MATCH (m:Message)
    WITH m.From AS MessageFrom, max(drasi.changeDateTime(m)) AS LastMessageTimestamp
    WHERE LastMessageTimestamp <= datetime.realtime() - duration({ seconds: 20 })
      OR drasi.trueLater(LastMessageTimestamp <= datetime.realtime() - duration({ seconds: 20 }),
                         LastMessageTimestamp + duration({ seconds: 20 }))
    RETURN MessageFrom, LastMessageTimestamp
  result:
    label: InactiveSender
```

This query deliberately reads **`my-postgres` directly**.
`drasi.changeDateTime(m)` measures the Source node's change timestamp, not
`CreatedAt` or the time a projected query result was published. Chaining this
query through `all-messages` would change those semantics. Editing an existing
message also counts as activity; this is not a durable record of when somebody
last sent a message, and deleting rows removes them from the calculation.

```bash
curl --fail-with-body -X POST http://127.0.0.1:8180/api/v1/instances/getting-started-server/continuous-models \
  -H 'Content-Type: application/yaml' --data-binary @configs/inactive-senders.yaml
```

In Terminal 3:

```bash
python3 scripts/demo.py stream inactive-senders
```

When the query starts, it reads the existing rows and records that time as
each row's change time, so the snapshot is empty: no sender is inactive yet.
About 20 seconds after you created the query, the stream shows an `ADD` for
every sender, and `python3 scripts/demo.py results inactive-senders` in
Terminal 2 lists all of them, including Alice. Every row shows the same
`LastMessageTimestamp`: the load time.

Make Alice active:

```bash
python3 scripts/demo.py sql <<'SQL'
INSERT INTO "Message" ("From", "Message") VALUES ('Alice', 'About to go inactive');
SQL
```

Alice leaves the inactive set (`DELETE`). **Wait 20 seconds without another
write**. Alice enters it again (`ADD`) with the new `LastMessageTimestamp`:

```json
{
  "after": {"LastMessageTimestamp": "2026-12-09T16:44:06.810+00:00", "MessageFrom": "Alice"},
  "identity": {"id": "8ebbd07edab823c4", "namespace": "drasi.output/206d359c…"},
  "operation": "ADD",
  …
}
```

Now send another message:

```bash
python3 scripts/demo.py sql <<'SQL'
INSERT INTO "Message" ("From", "Message") VALUES ('Alice', 'Active again');
SQL
```

Alice leaves immediately and returns after another idle interval. The `DELETE`
change carries the previous row in `before`; actual timestamps and identities
will differ. It is the timer, not a polling loop or another database change,
that adds Alice back.

Stop the SSE CLI with Ctrl+C. The reference is
`configs/getting-started-step-6.yaml`.

## Step 7 of 8: Add Cross-Source Joins
Add an HTTP Source named `location-tracker` (`configs/location-tracker.yaml`).
It listens on its own port and turns each event it receives into a graph
change:

```yaml
name: location-tracker
kind: drasi.source/http
config:
  host: 127.0.0.1
  port: ${env:HTTP_PORT:-8182}
```

Its plugin was built in Step 1. In Terminal 2:

```bash
curl --fail-with-body -X POST http://127.0.0.1:8180/api/v1/instances/getting-started-server/sources \
  -H 'Content-Type: application/yaml' --data-binary @configs/location-tracker.yaml
```

The join query reads the message **query output** and the new **Source output**
(`configs/messages-with-location.yaml`):

```yaml
name: messages-with-location
kind: drasi.continuous-model/query
inputs: [all-messages, location-tracker]
config:
  query: |
    MATCH (m:Message)-[:FROM_USER]->(u:UserLocation)
    RETURN m.MessageId AS Id, m.Message AS Message,
           m.From AS Sender, u.location AS Location, u.status AS Status
  joins:
    - id: FROM_USER
      keys:
        - {label: Message, property: From}
        - {label: UserLocation, property: name}
  result:
    label: LocatedMessage
```

`FROM_USER` is a virtual relationship between equal `Message.From` and
`UserLocation.name` values. No relationship is written back to either system.
Both inputs publish the same kind of graph changes, so a result node from
`all-messages` joins just like a node from a Source.

Like every query so far, the join keeps its indexes in memory. Step 8 shows
why it has to stay there when the other queries move to the durable store.
Add it:

```bash
curl --fail-with-body -X POST http://127.0.0.1:8180/api/v1/instances/getting-started-server/continuous-models \
  -H 'Content-Type: application/yaml' --data-binary @configs/messages-with-location.yaml
python3 scripts/demo.py results messages-with-location
```

The result is empty: the HTTP Source has received no locations yet, and it
keeps nothing it could give a new reader. Send the four initial locations in
`configs/locations.json`:

```bash
curl --fail-with-body -X POST \
  http://127.0.0.1:8180/api/v1/instances/getting-started-server/sources/location-tracker/push \
  -H 'Content-Type: application/json' --data-binary @configs/locations.json
python3 scripts/demo.py results messages-with-location
```

Server's `push` route forwards the events to the Source's listener
(`python3 scripts/demo.py locations` does the same). Each event inserts a
`UserLocation` node:

```json
{"operation": "insert", "element": {"type": "node", "id": "brian", "labels": ["UserLocation"],
 "properties": {"name": "Brian Kernighan", "location": "Building A, Floor 3", "status": "online"}}}
```

Brian's message is now joined with location `Building A, Floor 3` and status
`online`. In Terminal 3:

```bash
python3 scripts/demo.py stream messages-with-location
```

### Move Brian

In Terminal 2:

```bash
curl --fail-with-body -X POST \
  http://127.0.0.1:8180/api/v1/instances/getting-started-server/sources/location-tracker/push \
  -H 'Content-Type: application/json' -d '{
    "operation":"update",
    "element":{"type":"node","id":"brian","labels":["UserLocation"],
      "properties":{"name":"Brian Kernighan","location":"Conference Room B","status":"away"}}
  }'
```

Brian's joined row changes from `Building A, Floor 3` / `online` to
`Conference Room B` / `away`: the stream shows a `REPLACE` with `before` and
`after`. `Id`, `Message`, and `Sender` are unchanged.

### Complete a missing join

First insert Carol's message:

```bash
python3 scripts/demo.py sql <<'SQL'
INSERT INTO "Message" ("From", "Message") VALUES ('Carol', 'Good morning!');
SQL
python3 scripts/demo.py results messages-with-location
```

Carol is **not** in the joined result yet, although she is in `all-messages`:
there is no matching location. Add it:

```bash
curl --fail-with-body -X POST \
  http://127.0.0.1:8180/api/v1/instances/getting-started-server/sources/location-tracker/push \
  -H 'Content-Type: application/json' -d '{
    "operation":"insert",
    "element":{"type":"node","id":"carol","labels":["UserLocation"],
      "properties":{"name":"Carol","location":"Home Office","status":"online"}}
  }'
```

The SSE stream shows an `ADD` for Carol with `Message: Good morning!`,
`Location: Home Office`, and `Status: online`. This notification was caused by
HTTP data, not another database write.

To observe the other input drive an existing join, update Carol's message:

```bash
python3 scripts/demo.py sql <<'SQL'
UPDATE "Message" SET "Message" = 'Good afternoon!' WHERE "From" = 'Carol';
SQL
```

Now the joined row updates through PostgreSQL, `all-messages`, and the join,
while retaining Carol's location. Stop the CLI with Ctrl+C.

Print the graph again with `python3 scripts/demo.py graph`. It now has two
Sources and five queries, with `location-tracker -> messages-with-location`
beside `all-messages -> messages-with-location`.

## Step 8 of 8: Keep Query State Across Restarts
So far every query keeps its indexes, the data it needs to update its results,
in memory. Stopping Server discards them, and the next start rebuilds every
query by reading all of its input rows again. With **durable storage**, each
query keeps its indexes, its current results, and its position in each input's
change stream in a durable store. A restart then resumes from that position:
the query applies only the changes it has not seen.

You will move the running queries to the `durable` store the Source already
uses, without stopping Server, and then restart Server.

### Edit the definition

Stop the SSE CLI if it is running (Ctrl+C in Terminal 3), so that its
temporary reaction is neither in the definition you export nor removed by the
change below, which replaces the instance's whole definition.

The configuration store, not a file, holds the instance's configuration, so
change it through the API. Export the running definition in Terminal 2 into
the run directory (its name is your `DRASI_RUN_ID`):

```bash
curl --fail-with-body -H 'Accept: application/yaml' \
  -o .runtime/getting-started-cg/definition.yaml \
  http://127.0.0.1:8180/api/v1/instances/getting-started-server/definition
```

The export is in normal form: keys are sorted, comments are not kept, and
values that equal their defaults are left out. Open the file and add
`defaults` below `version: 1`, so every continuous model (here, every query) keeps its state in the
`durable` store:

```yaml
version: 1
defaults:
  stateStore:
    continuousModels: durable
```

Before applying a change, you can ask Server what it would do. Preview it:

```bash
curl --fail-with-body -X POST \
  http://127.0.0.1:8180/api/v1/instances/getting-started-server/definition/preview \
  -H 'Content-Type: application/yaml' \
  --data-binary @.runtime/getting-started-cg/definition.yaml
```

Server refuses it (`400`). The response's `issues` name the field,
`continuousModels.messages-with-location.inputs[1].from`, and the rule, `M1.a`:
the durable join requires `restartableOutput` of `location-tracker`, which
provides none. A durable query has to be able to ask each input, after a
restart, for the changes it missed while Server was stopped. PostgreSQL can:
the Source's replication slot keeps each change until Drasi confirms it, and
the queries that read `all-messages` can ask that query, which this change
makes durable too. The HTTP Source cannot: it only sees the requests sent to
it while it runs, and numbers its changes again in each process. Server checks
such requirements before it stores anything, so a refused apply changes
nothing either.

Keep the join in memory. Find `messages-with-location` under `continuousModels`
and give it the store that always exists, `memory`:

```yaml
  messages-with-location:
    stateStore: memory
    config:
      # ... keep the existing settings ...
```

Preview again, this time listing what Server plans for each component it
changes:

```bash
curl --fail-with-body -s -X POST \
  http://127.0.0.1:8180/api/v1/instances/getting-started-server/definition/preview \
  -H 'Content-Type: application/yaml' \
  --data-binary @.runtime/getting-started-cg/definition.yaml |
  python3 -c 'import json, sys
for op in json.load(sys.stdin)["data"]["operations"]:
    if "plan" in op: print(op["after"]["name"], op["plan"]["mode"], op["plan"]["data"])'
```

```text
all-messages recreate rebootstrap
hello-world-senders recreate rebootstrap
inactive-senders recreate rebootstrap
message-counts recreate rebootstrap
messages-with-location recreate rebootstrap
```

The lines can come in another order. Moving a running query to another store
recreates it: its state in memory goes with the old query, and the new one
reads its inputs' current rows again (`rebootstrap`) into the durable store.
The join stays in memory, but it is rebuilt too, because the query it reads
starts again. The Sources and the Log Reaction are not changed. Apply the
definition:

```bash
curl --fail-with-body -X PUT \
  http://127.0.0.1:8180/api/v1/instances/getting-started-server/definition \
  -H 'Content-Type: application/yaml' \
  --data-binary @.runtime/getting-started-cg/definition.yaml
```

`PUT .../definition` makes the file the instance's whole definition: Server
creates what it adds, updates what differs and removes what it omits.
(`?mode=merge` only adds and updates, and cannot change `defaults`, which
describe the whole instance.) The response carries the new `revision` and the
same operations as the preview.

### See that the queries keep working

```bash
python3 scripts/demo.py check
python3 scripts/demo.py results hello-world-senders
```

Every component is `Running`; the runtime response (`GET .../runtime`, Step 3)
shows each with the ID it had before. `hello-world-senders` still lists Brian
Kernighan and Alice: the rebuilt queries read the current rows again. Insert a
message:

```bash
python3 scripts/demo.py sql <<'SQL'
INSERT INTO "Message" ("From", "Message") VALUES ('Frank', 'Hello World');
SQL
```

The Log Reaction, which kept running, prints Frank's `ADD` from both queries.
It printed nothing when the queries were recreated, and the sequence numbers
continue from before the move: each recreated query kept its ID, and the
reaction its place in that query's output. The four queries that do not read the HTTP Source now
keep their state under `.runtime/<run-id>/data/durable`.

`inactive-senders` read the table again too, and recorded the time of the move
as every sender's change time: its results are empty until 20 seconds after
the move, and then list every sender with that `LastMessageTimestamp`; Frank
follows 20 seconds after his message, with its time. Wait for that, and note
the timestamps:

```bash
python3 scripts/demo.py results inactive-senders
```

The join is empty: no component stored the HTTP locations. Send them again
with `python3 scripts/demo.py locations`; Brian is back at
`Building A, Floor 3`.

### Change data while Server is stopped

Stop Server with **Ctrl+C in Terminal 1**. While it is stopped, insert a
message in Terminal 2:

```bash
python3 scripts/demo.py sql <<'SQL'
INSERT INTO "Message" ("From", "Message") VALUES ('Dana', 'Hello World');
SQL
```

Start Server again with `python3 scripts/demo.py start`. It continues from the
configuration store: the queries are durable, with the IDs, and so the data,
they had. Check the queries in Terminal 2:

```bash
python3 scripts/demo.py results inactive-senders
python3 scripts/demo.py results hello-world-senders
```

`inactive-senders` lists every sender at once, with the same
`LastMessageTimestamp` as before the restart. A rebuilt query would have read
the table again, recorded the start time instead, and listed nobody for 20
seconds. Dana is in `hello-world-senders`: the durable queries resumed from
their saved positions and processed only Dana's insert, which waited in the
Source's replication slot. The Log Reaction prints only Dana's `ADD`s, with
the next sequence numbers. `message-counts` counts one more `Hello World`
message, and Dana joins `inactive-senders` 20 seconds after Server processed
her message.

The in-memory join starts empty after every restart. Send the locations again
(`python3 scripts/demo.py locations`) to see the joined rows return; Carol has
no location until you send hers.

`server-config.yaml` is the reference configuration for the end of this step:
two Sources, five queries with durable storage except the in-memory join, and
the Log Reaction.

## Stop and Clean Up
Stop SSE before Server. A normal CLI exit (Ctrl+C) deletes its temporary
reaction. If the CLI was forcibly killed, list the instance's reactions
(`GET .../reactions`) and delete only its `sse-cli-...` reaction; don't remove
somebody else's subscription.

Stop Server with **Ctrl+C in Terminal 1**. The helper waits for that child
process only. Run `python3 scripts/demo.py start` again to continue from the
stored configuration. Here is what each restart keeps:

| State | Where it lives | After a restart |
| --- | --- | --- |
| Sources, queries, reactions, and their IDs | The configuration store, `.runtime/<run-id>/data/configuration.redb`; also written to the working configuration (`persistConfig: true`) | Recreated as you last changed them, with the same IDs |
| Messages | The owned PostgreSQL volume | Unchanged; changes made while Server was stopped wait in the Source's replication slot |
| The Source's position, durable query indexes and results | `.runtime/<run-id>/data/durable` | Restored; the Source and the queries resume from their saved positions |
| In-memory query indexes | Server memory | Rebuilt from the inputs |
| HTTP location updates | Nowhere | Lost; send them again |

Neither the Log nor the SSE Reaction records what it delivered, so neither
promises exactly-once effects across restarts.

Remove only this run's database container, keeping its volume:

```bash
python3 scripts/demo.py cleanup
```

Or explicitly remove the owned database volume too:

```bash
python3 scripts/demo.py cleanup --volumes
```

`--volumes` also deletes the run's saved state in `.runtime/<run-id>/data/`.
That state records positions in the deleted database's change stream, so the
next start must read the new database from the beginning instead of resuming.

The helper refuses cleanup while its Server lock exists and refuses unowned
containers or volumes. It never kills processes by name. Configuration, build
provenance, and logs remain in `.runtime/`. For a fresh walkthrough, use a new
run ID and free ports instead of resetting old data.

## Optional Viewer and Repeatable Checks

While Server is running, start the viewer:

```bash
bash scripts/open-viewer.sh
```

It adds a temporary SSE Reaction that reads every query in the instance and
allows the viewer page's origin, serves the page, and prints its address
(`http://127.0.0.1:5173/?sse=...`). Each table starts from the reaction's
snapshot of a query and applies every change that follows. Ctrl+C stops the
page server and removes the reaction; run it again after adding queries. The
page is the repository's shared `scripts/viewer`.

For a self-checking run after building local artifacts:

```bash
bash scripts/run-end-to-end.sh
```

This uses a fresh run name, free loopback ports, and isolated owned data.
It exercises the same eight-step sequence: the incremental five-query graph,
controlled SQL/HTTP changes, timer transitions, the SSE snapshot and changes,
the refused and the accepted move to durable storage, and the restart. It then
cleans only its resources and writes
`acceptance.json` in its run directory. It does not invoke Cargo.

Lightweight configuration/helper tests use a separate test-only environment:

```bash
python3 -m venv .runtime/test-venv
.runtime/test-venv/bin/pip install -r scripts/requirements-test.txt
.runtime/test-venv/bin/python -m unittest discover -s scripts -p 'test_*.py'
```

## What You've Learned
You built a message monitor using Sources, five Continuous Queries, and
Reactions. You caused changes and watched them propagate through filters,
aggregations, time-based conditions, and a cross-source join. Along the way:

- One graph definition describes the instance. The labeled `all-messages`
  output became a reusable input to three other queries, and `graph` showed
  each connection.
- Every API change is a recorded change to the definition, with a revision;
  check the component's status to know when it is running.
- Results leave the graph only through reactions. A Log Reaction prints
  changes; an SSE Reaction serves a query's current rows and then its changes.
- Durable storage lets queries resume after a restart. A running query moves
  to it with a change to the definition, which rebuilds it once. A durable
  query needs inputs that can replay what it missed, and each query can choose
  memory instead. Server checks such requirements before it stores a change,
  and names the field and the rule of each one a change does not meet.

For another scenario, keep the same approach: establish the input data,
project a useful shared result, add focused queries, then attach reactions
appropriate for the effects you need. Explore the other tutorials in this
repository or use `drasi-lib` directly when embedding the runtime in an
application.
