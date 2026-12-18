---
type: "docs"
title: "Building Comfort"
linkTitle: "Building Comfort"
weight: 20
description: >
  Monitor a smart building's comfort in real time with PostgreSQL CDC, a chain of six continuous queries, an SSE reaction and a live dashboard page.
---

Imagine you manage a building and want to know — the instant it happens — when any room becomes uncomfortable: too hot, too cold, or stuffy with CO2. You don't want to poll sensors on a timer or wire up a stream processor by hand. You just want to describe what "uncomfortable" means and have something watch every room, floor, and the whole building for you, continuously.

This tutorial builds a **Building Comfort** monitoring demo on **Drasi Server**. A PostgreSQL database holds a building made of floors and rooms, each room reporting `temperature`, `humidity`, and `co2`. You'll start Drasi Server with a single configuration, watch a live dashboard light up, and then change room readings and see everything react in real time — without writing any application code. Query results leave Drasi only through **reactions**: an **SSE reaction** serves every query's current rows and changes, and a small generic page in this repository shows them as live tables.

## The graph you'll run {#graph}

A **source** supplies data changes, a **continuous query** keeps a calculated
result up to date, and a **reaction** presents or acts on those results. Here,
queries also feed other queries: calculate each room's comfort once, reuse
those scores for floor averages, then reuse the floor averages for the building.
Scores from **40 through 50, inclusive**, are comfortable; scores outside that
band produce alerts.

```mermaid
flowchart TD
    DB[("PostgreSQL: Building, Floor, Room")]
    S["PostgreSQL source"]
    R["Room comfort query"]
    F["Floor comfort query"]
    B["Building comfort query"]
    RA["Room alert query"]
    FA["Floor alert query"]
    BA["Building alert query"]
    DB --> S
    S --> R
    R --> F
    F --> B
    R --> RA
    F --> FA
    B --> BA
```

The **`dashboard` SSE reaction reads all six query outputs**. The **console
log reads the three alert outputs**. One calculation can therefore serve
several consumers; this is *fan-out*. An alert filter and the dashboard reuse
the same room result rather than recalculating its comfort independently.

The source and every query **emit graph changes**. A query represents each
result row as a node: its returned columns become properties, and changes to
the row add, replace or delete that node. Because query inputs accept the same
format, the next query can process those changes directly, with no conversion
component. The dashboard page presents the maintained results, not just the
latest individual change.

For example, changing one room reading changes its score, which changes its
floor average, which changes the building average. At each level, a separate
alert query keeps only results outside the comfortable band. The exercises
below let you follow this path and watch alerts appear and disappear.

| Step | What You'll Do | Time |
| ---- | ------------- | ---- |
| **[Step 1: Set Up Your Environment](#setup)** | Build matching Server and plugin binaries from the existing checkouts | Depends on build cache |
| **[Step 2: Run the Demo](#run)** | One command starts PostgreSQL and Drasi Server | 3 min |
| **[Step 3: Open the Dashboard](#dashboard)** | Watch comfort levels and alerts live | 2 min |
| **[Step 4: Drive Change](#drive)** | Break, reset, and simulate rooms — and watch Drasi react instantly | 5 min |
| **[How It Works](#how)** | Connect the graph to its query inputs, output labels, joins, reactions and durable state | 5 min |

{{% alert title="Before you begin" color="info" %}}
- **Terminals:** you'll use three. **Terminal 1** runs the demo (it stays in the foreground), **Terminal 2** serves the dashboard page, and **Terminal 3** runs the helper scripts that change data.
- **Working directory:** run every command from the tutorial directory (`tutorials/building-comfort/`). The dev container opens there automatically; if you're running locally, `cd tutorials/building-comfort` first.
- **Platform:** use macOS, Linux, or WSL with Python 3.11 or newer. All commands below use the same Python helper; there are no separate shell-specific implementations.
- **Ports:** the Drasi Server API is on `8380`, the `dashboard` SSE reaction on `8381`, the dashboard page on `3000`, and PostgreSQL is published on `5732`.
- **Build:** this tutorial builds Drasi Server and its plugins from source; see [Getting Drasi Server](../../README.md#getting-drasi-server).
{{% /alert %}}

## Step 1 of 4: Set Up Your Environment {#setup}

### Get the Drasi Server source

This tutorial runs Drasi Server built from source. Follow
[Getting Drasi Server](../../README.md#getting-drasi-server) to install the
prerequisites and clone `drasi-core`, `drasi-server` and
`learning-drasi-server` side by side on the matching branch. PostgreSQL runs
in **Podman with a Compose provider**; start the Podman machine first on macOS.
Docker Compose is also supported when you explicitly set
`CONTAINER_ENGINE=docker`.

From `learning-drasi-server/`:

```bash
cd tutorials/building-comfort
```

Build the matching artifacts:

```bash
RUSTUP_TOOLCHAIN=1.95.0 python3 scripts/demo.py build
```

The build passes `--locked`, so Cargo uses the committed lockfiles. It builds
Server and five plugins from the sibling Core checkout: the PostgreSQL source,
the PostgreSQL bootstrap provider, the SSE reaction, the log reaction,
and `drasi-continuous-model-query`, which runs the continuous queries
(`drasi.continuous-model/query`). Server creates a query only when the query plugin is
loaded. The query plugin includes the standard middleware and JQ support. The
RocksDB store that keeps the queries' state is part of Server itself.
The build uses `drasi-server/target` unless you set `CARGO_TARGET_DIR`, then
copies a matching set into the tutorial's private `.runtime/builds/` directory.
`.runtime/build.json` records repository revisions, working-tree status,
compiler version, and artifact hashes. Build and verification use the
repository's shared `scripts/local_build.py`; this tutorial keeps its own
artifact bundle and database lifecycle. Rebuild after changing Server or Core.

The dashboard page is plain HTML and JavaScript in this repository
(`scripts/viewer/`); the helper serves it with Python. This tutorial does not
require the Server management UI or a Node.js build.

### Optional local dev container

Open this repository in VS Code, choose **Reopen in Container**, and select
**Drasi Server - Building Comfort Tutorial**. Keep all three checkouts present
first: this configuration mounts their parent directory and installs the build
prerequisites. Its post-create script checks that Core's workspace `Cargo.lock`
exists, then runs the same locked build with a container-specific Cargo target
directory. If setup stops, fix the reported problem and rerun it from the
container terminal:

```bash
bash ../../.devcontainer/building-comfort/post-create.sh
```

A Codespace or download of this repository alone is not enough: the
container needs the Core and Server checkouts beside it.

### Optional settings

Copy `.env.example` to `.env` to change ports or select Docker. The helper reads
literal `NAME=value` entries; exported variables take precedence. Change
`POSTGRES_PORT` and `POSTGRES_HOST_PORT` together. Services bind to loopback by
default; do not expose the demo credentials, the SSE reaction or the
dashboard page publicly.

The database belongs to the `building-comfort-cg` Compose project. Server
writes its runtime files, including its durable store (`data/durable`), under
`.runtime/`.

## Step 2 of 4: Run the Demo {#run}

Everything runs from a single configuration file, `server-config.yaml`. In **Terminal 1**, start the demo:

```bash
python3 scripts/demo.py start-demo
```

The helper verifies the local artifact hashes before touching the database.
It starts PostgreSQL, seeds an empty database with one building, three floors,
and nine comfortable rooms, and runs Server in the foreground. Repeating the
command preserves existing database contents; it does not drop tables or volumes.

Server loads only the five prepared local plugins. `autoInstallPlugins: false`
keeps Server from installing plugins from a registry. The helper passes `--skip-verification` specifically
for these locally built, hash-checked plugins, which do not have registry
signatures. It does not change global plugin-verification settings or use the
global plugin cache.

Wait for the helper's readiness message, not merely the API-started log line:

```text
Building Comfort READY: source, six queries and two reactions running.
```

Leave this running. Everything else happens from **Terminal 2** (or your browser).

{{% alert title="Stopping and resetting" color="info" %}}
Press **Ctrl+C** in Terminal 1 to stop Server. To stop PostgreSQL while preserving
its data, run `python3 scripts/demo.py cleanup`. Add `--volumes` only when you
intend to delete this demo's database; it also deletes the saved state in
`.runtime/data/`, which records positions in that database. No command kills
other Server processes.
{{% /alert %}}

## Step 3 of 4: Open the Dashboard {#dashboard}

The `dashboard` reaction in `server-config.yaml` is an SSE reaction that reads
all six queries. For each query it serves the current rows
(`GET http://127.0.0.1:8381/snapshot/<query>`) and streams every later change
(`GET http://127.0.0.1:8381/events`). Look at one query's rows:

```bash
curl http://127.0.0.1:8381/snapshot/building-comfort-level-calc
```

```json
[{"after":{"BuildingId":"building_01","BuildingName":"Building 01","ComfortLevel":46.0},
  "element":{"kind":"node","labels":["BuildingComfort"]},
  "identity":{"id":"…","namespace":"drasi.output/…"},"operation":"ADD","effectiveFrom":…}]
```

In **Terminal 2**, serve the dashboard page, which reads that reaction:

```bash
python3 scripts/demo.py dashboard
```

It prints the page's address, `http://127.0.0.1:3000/?sse=...&outputs=...`;
open it. The reaction allows the page's origin through its
`corsAllowedOrigins` setting. In the local dev container, port `3000` is
forwarded and appears as **Comfort Dashboard** in VS Code's **Ports** panel;
port `8381` must be forwarded too, because the browser reads the reaction
directly.

You'll see one live table per query, each headed with its name and row count:

- **room-comfort (9)** — every room with its floor and building, sensor
  readings and comfort level. Every room starts at comfort `46` (comfortable).
- **floor-comfort-level-calc (3)** and **building-comfort-level-calc (1)** —
  the floor and building averages.
- **room-alert**, **floor-alert** and **building-alert** — empty for now; rooms
  and floors appear here only when they need attention.
- **Changes** — the most recent changes the page applied, per query.

Each table starts from the reaction's snapshot of its query and then applies
every change from the event stream, matched by the row's `identity`. No
refreshing; if the connection drops, **Reconnect** reads every snapshot again.

## Step 4 of 4: Drive Change {#drive}

With Terminal 1 running the demo and the dashboard open, use **Terminal 3** to change room readings and watch Drasi react.

{{% alert title="No middle tier — the scripts just write to the database" color="info" %}}
The data-changing commands below write ordinary SQL changes to PostgreSQL.
They do not call Server or publish artificial query results. Drasi
observes those changes through logical replication, updates the queries, and
sends result changes to the reactions.
{{% /alert %}}

### Break a room

Push a single room out of the comfortable band (sets `temperature = 40`, `humidity = 20`, `co2 = 700`):

```bash
python3 scripts/demo.py break-room room_01_01_01
```

**Room 01** on **Floor 01** changes from comfort `46` to `4` (too cold).
Floor 01 becomes `32`, and building comfort becomes approximately `41.3333`.
Room and floor alerts appear, but **no building alert** appears: the building
average is still within 40-50. Terminal 1 logs the alerts:

```text
[9ab218cc-6804-4d39-b030-d1ab55af58f9] ALERT Room 01 (room_01_01_01): comfort 4.0
[9ab218cc-6804-4d39-b030-d1ab55af58f9] ALERT Floor 01 (floor_01_01): comfort 32.0
```

Each line starts with the ID Server assigned to the `console-log` reaction.

Follow the one database update through the graph:

| Stage | What changes | Who reuses that output |
| --- | --- | --- |
| Room comfort | The room's existing result node is replaced with score `4` and its new readings | Floor calculation, room-alert filter, `dashboard` reaction |
| Floor comfort | Floor 01's average becomes `32`; the other two floors remain at `46` | Building calculation, floor-alert filter, `dashboard` reaction |
| Building comfort | The average of `32`, `46`, and `46` becomes approximately `41.3333` | Building-alert filter, `dashboard` reaction |

The alert queries do not repeat these calculations. They test the corresponding
maintained score: room `4` and floor `32` are below `40`, while building
`41.3333` is not. The dashboard's tables update independently as changes
arrive; the graph does not make all tables refresh atomically or in a fixed
order.

### Reset a room (or all rooms)

Return a room — or the whole building — to comfortable defaults (`70 / 40 / 10`):

```bash
# Reset one room
python3 scripts/demo.py reset-room room_01_01_01

# Reset every room
python3 scripts/demo.py reset-room
```

The room's result node is replaced again, this time with score `46`. Its floor
and building averages return to `46`. The room and floor no longer match their
alert filters, so those queries emit **deletions of their alert result nodes**.
That is why the alert lists clear without a separate "clear alert" command.
The underlying room has not been deleted.

### Set custom values

Try partial degradation — make a room too hot without touching CO2:

```bash
# set-room <room_id> <temperature> <humidity> <co2>
python3 scripts/demo.py set-room room_01_02_03 82 40 10
```

Starting with the other rooms reset, this gives room comfort `58`, floor comfort
`50`, and building comfort approximately `47.3333`. **Only the room alerts**:
the floor is exactly on the comfortable upper boundary.

To see a building alert too, reset everything and break two rooms:

```bash
python3 scripts/demo.py reset-room
python3 scripts/demo.py break-room room_01_01_01
python3 scripts/demo.py break-room room_01_01_02
```

Floor 01 becomes `18`, and building comfort becomes approximately `36.6667`.
All three kinds of alert now have results. The building alert is visible in
Terminal 1's log (`ALERT Building 01 (building_01): comfort 36.666666666666664`);
the room and floor alerts also appear in the dashboard's alert tables. Reset all rooms to
clear them; Terminal 1 prints a `CLEARED` line for each alert that ends.

### Check why floor sizes matter

The building gives each floor equal weight, not each room. With three rooms on
every floor, both methods give the same answer and can hide a mistaken query.
Predict the extra-room result: the original nine rooms have
score `46`, and the extra room has score `58`. Floor 01 now has four rooms; the
other floors still have three.

| Calculation | Expected value |
| --- | --- |
| Floor 01: average of `46`, `46`, `46`, `58` | `49` |
| Building: average of floor scores `49`, `46`, `46` | `47` |
| Average of all ten room scores, which this demo does **not** use | `47.2` |

Now run the exercise while Server is running and the simulator is stopped.
This data-changing check requires exactly the nine seeded rooms. It resets
their readings for its scenarios, inserts the temporary hot room on Floor 01,
then removes it and restores your original readings. After each scenario it
reads the `dashboard` reaction's snapshot of all six queries; no query results
are fabricated.

```bash
python3 scripts/verify_demo.py --exercise --output .runtime/comfort-exercise.json
```

Look for `Unequal floors: Floor 01 = 49; building = 47` in the terminal output.
The JSON file preserves that scenario's six result sets even after the
temporary room is removed. Its removal must also remove the room's alert and
return the floor and building averages to `46`.

### Let it run hands-free

To keep the dashboard alive without typing, run the simulator. It picks a random room every few seconds and assigns new readings, so comfort levels rise and fall and alerts come and go on their own:

```bash
python3 scripts/demo.py simulate

# Or make just three changes, one second apart:
python3 scripts/demo.py simulate 1 --count 3
```

Press **Ctrl+C** to stop the simulator, then run `python3 scripts/demo.py reset-room`.
Reset-all sends a single multi-row SQL update; every changed room must reach the
queries and the dashboard.

### Stop Server, change a room, and restart

When Server started for the first time, each query loaded its initial data:
the source's bootstrap provider read the current `Building`, `Floor`, and
`Room` rows, and each downstream query started from its upstream query's
current results. This initial load is called **bootstrap**. Because the
definition gives every query the `durable` store (`defaults.stateStore`), each
query also keeps its indexes, its results, and its position in its inputs on
disk, under `.runtime/data/`. The source keeps its position in its replication
slot in the same store. That data is kept under each component's ID, and the
instance's `configurationStore` keeps the configuration, with those IDs, in
`.runtime/data/` too, so every component finds its saved state after a
restart. Without it, Server refuses a component that keeps durable state and
has no `id` of its own (rule `M1.i`), because each start would give it a new
ID, unless the instance sets `predictableComponentIds: true`: Server then
derives each such ID from the component's name and the settings that decide
its stored state, so it is the same at every start.

Try it. Break two rooms so that every kind of alert is active:

```bash
python3 scripts/demo.py break-room room_01_01_01
python3 scripts/demo.py break-room room_01_01_02
```

Stop Server with **Ctrl+C** in Terminal 1. While it is stopped, fix one of the
rooms; the change waits in the source's PostgreSQL replication slot:

```bash
python3 scripts/demo.py reset-room room_01_01_02
```

Start Server again with `python3 scripts/demo.py start-demo`. The queries
restored their saved state and resumed from their saved positions, so they
processed only the one room you changed. Click **Reconnect** on the dashboard:
Room 02 is comfortable again, Floor 01 is back at `32`, and there is no
building alert. `python3 scripts/verify_demo.py` confirms that all six results
match the database.

Terminal 1 shows the same thing from the log reaction. As the queries process
the waiting change, it prints only the alert changes that change causes:

```text
[…] ALERT Floor 01 (floor_01_01): comfort 18.0 -> 32.0
[…] CLEARED Room 02 (room_01_01_02) is comfortable again
[…] CLEARED Building 01 (building_01) is comfortable again
```

It does not print Room 01's alert again: that alert did not change. The
dashboard reads each query's current results when it connects, so it shows
Room 01's alert too. Neither reaction is an alert history. API changes
are kept in the configuration store across restarts, but not written to
`server-config.yaml` (`persistConfig: false`).

Reset all rooms when you are done: `python3 scripts/demo.py reset-room`.

## How It Works {#how}

Everything you just ran is described by the single `server-config.yaml`. Its
one instance, `building-comfort-server`, is described by a **graph
definition**: named `stateStores`, `sources`, `bootstrapProviders`, `continuousModels`
(the six continuous queries) and `reactions`. Each component has a `kind`, the
plugin that runs it, and a `config` that plugin validates. Its `inputs` name the
components it reads; Server builds the connections from them, so you do not
configure the graph's wiring separately.

### The Source

```yaml
stateStores:
  durable:
    kind: drasi.state-store/rocksdb
    config:
      path: ./data/durable
defaults:
  stateStore:
    continuousModels: durable

sources:
  building-facilities:
    kind: drasi.source/postgres-changes
    stateStore: durable
    bootstrap:
      provider: building-facilities-bootstrap
    config:
      host: ${env:POSTGRES_HOST:-127.0.0.1}
      port: ${env:POSTGRES_PORT:-5732}
      database: building_comfort
      user: drasi_user
      password: ${env:POSTGRES_PASSWORD}
      sslMode: disable
      publication: drasi_building_comfort_pub
      coordinatedSnapshot: true
      persistent: true
      tables: [Building, Floor, Room]
      tableKeys:
        - table: Building
          keyColumns: [id]
        - table: Floor
          keyColumns: [id]
        - table: Room
          keyColumns: [id]

bootstrapProviders:
  building-facilities-bootstrap:
    kind: drasi.bootstrap-provider/postgres-coordinated-changes
```

The PostgreSQL source uses **logical replication (CDC)** to stream changes from
the `Building`, `Floor`, and `Room` tables in the `drasi_building_comfort_pub`
publication. It creates and owns its own replication slot, and keeps its
position in it in the `durable` store. `${env:NAME}` reads an environment
variable each time Server starts; the helper supplies the password. `tableKeys`
tells Drasi the key of each table so it can track row identity across changes.
The paired bootstrap provider reads the rows that already exist when a query
starts, with the source's own settings; after that, every `UPDATE` you make
flows to Drasi as a change. The table names are quoted and PascalCase so the
node labels Drasi sees match the queries exactly: `(r:Room)`, `(f:Floor)`,
`(b:Building)`.

### The Continuous Queries

The room query computes a **comfort level** once per room. The other queries
reuse its maintained results rather than repeating the formula or database
joins. A value between **40 and 50** is comfortable; the seed values (70°F, 40%,
10 ppm) give `50 + (70-72) + (40-42) + 0 = 46`.

```cypher
floor( 50 + (r.temperature - 72) + (r.humidity - 42)
      + CASE WHEN r.co2 > 500 THEN (r.co2 - 500) / 25 ELSE 0 END )
```

There are six queries:

| Query | Input | Output: graph changes to nodes labeled |
| ----- | ----- | --------------- |
| `room-comfort` | `building-facilities` | `RoomComfort`: one per room, with readings, score and floor/building context |
| `floor-comfort-level-calc` | `room-comfort` | `FloorComfort`: one per floor, with its score and building context |
| `building-comfort-level-calc` | `floor-comfort-level-calc` | `BuildingComfort`: one per building, with its score |
| `room-alert` | `room-comfort` | `RoomAlert`: only rooms whose score is outside 40–50 |
| `floor-alert` | `floor-comfort-level-calc` | `FloorAlert`: only floors whose score is outside 40–50 |
| `building-alert` | `building-comfort-level-calc` | `BuildingAlert`: only buildings whose score is outside 40–50 |

The component **name** in `inputs` selects what to connect to; the result
**label** tells a downstream `MATCH` which kind of node to read. For example,
`inputs: [room-comfort]` connects to the room query, while
`MATCH (r:RoomComfort)` reads the nodes it produces. `config.result.label`
declares that label; it does not select a different message format. Every
source and query publishes the same kind of graph changes.

Every returned alias is a property on the result node. `RoomId`, for example,
is a business identifier carried as a property; Drasi also supplies the result
node's own stable identity so a consumer can apply replacements and deletions.
The floor query retains `BuildingId` and `BuildingName` in its output so the
next query can group by building without joining the original tables again.
Each query maintains its own input and result state; the benefit is reusing
an upstream calculation, not sharing one mutable store between queries.

#### Synthetic joins connect the entities

PostgreSQL knows `Room.floor_id` references `Floor.id` through a foreign key, but
Drasi doesn't read foreign keys. The room query declares the two synthetic joins
once, so it can return both the room's measurements and its floor/building context:

```yaml
room-comfort:
  kind: drasi.continuous-model/query
  inputs: [building-facilities]
  config:
    joins:
      - id: PART_OF_FLOOR
        keys:
          - {label: Room, property: floor_id}
          - {label: Floor, property: id}
      - id: PART_OF_BUILDING
        keys:
          - {label: Floor, property: building_id}
          - {label: Building, property: id}
    result:
      label: RoomComfort
```

With those joins declared, the room query matches the whole hierarchy:

```cypher
MATCH (r:Room)-[:PART_OF_FLOOR]->(f:Floor)-[:PART_OF_BUILDING]->(b:Building)
```

#### Aggregating up the hierarchy

The floor query reads `RoomComfort` nodes, grouping by their floor and building
properties. It needs neither the original database joins nor the room formula:

```yaml
floor-comfort-level-calc:
  kind: drasi.continuous-model/query
  inputs: [room-comfort]
  config:
    query: |
      MATCH (r:RoomComfort)
      RETURN r.FloorId AS FloorId, r.FloorName AS FloorName,
        r.BuildingId AS BuildingId, r.BuildingName AS BuildingName,
        avg(r.ComfortLevel) AS ComfortLevel
    result:
      label: FloorComfort
```

The building query averages those floor results. Each floor contributes once,
so a floor with more rooms does not receive extra weight:

```yaml
building-comfort-level-calc:
  kind: drasi.continuous-model/query
  inputs: [floor-comfort-level-calc]
  config:
    query: |
      MATCH (f:FloorComfort)
      RETURN f.BuildingId AS BuildingId, f.BuildingName AS BuildingName,
        avg(f.ComfortLevel) AS ComfortLevel
    result:
      label: BuildingComfort
```

Alerts are simple filters over the corresponding maintained output. For example,
the building alert does no aggregation itself:

```yaml
building-alert:
  kind: drasi.continuous-model/query
  inputs: [building-comfort-level-calc]
  config:
    query: |
      MATCH (b:BuildingComfort)
      WHERE b.ComfortLevel < 40 OR b.ComfortLevel > 50
      RETURN b.BuildingId AS BuildingId, b.BuildingName AS BuildingName,
        b.ComfortLevel AS ComfortLevel
    result:
      label: BuildingAlert
```

The result is the set of **currently uncomfortable** buildings, not an
append-only history. Entering the band removes a building from that result;
leaving it adds the building. A changed score while it remains uncomfortable
replaces its existing alert result. The room and floor alert queries follow
the same rule over their corresponding inputs.

### The Reactions

```yaml
reactions:
  dashboard:
    kind: drasi.reaction/sse
    inputs:
      - room-comfort
      - floor-comfort-level-calc
      # ... the other four queries
    config:
      host: 127.0.0.1
      port: ${env:DASHBOARD_SSE_PORT:-8381}
      heartbeatIntervalMs: 15000
      corsAllowedOrigins: ["${env:DASHBOARD_ORIGIN:-http://127.0.0.1:3000}"]
```

The `dashboard` SSE reaction reads all six queries. For each query (named by
its input) it serves the current rows at `/snapshot/<query>`, and it streams
every change of every query at `/events`. Each change names its query
(`output.alias`), its `operation` (`ADD`, `REPLACE`, `PATCH` or `DELETE`), the
row's `identity`, and its `before` and `after` rows. The reaction listens only
on the loopback address; `corsAllowedOrigins` lets the dashboard page, served
from another port, read it.

The dashboard page (`scripts/viewer/`) opens the event stream, reads each
query's snapshot, and then applies the changes that follow, matching rows by
`identity`. It does not recalculate anything: the floor table shows
`floor-comfort-level-calc` and the building table shows
`building-comfort-level-calc` as the queries maintain them.

The log reaction independently reads all three alert queries, including
`building-alert`; no extra query is created for the log. Its `routes` are keyed
by the input's name, and each route has an `added`, `updated` and `deleted`
template. A template reads the new row as `after` and the previous row as
`before`:

```yaml
console-log:
  kind: drasi.reaction/log
  inputs: [room-alert, floor-alert, building-alert]
  config:
    output: stdout
    routes:
      room-alert:
        added:
          template: "ALERT {{after.RoomName}} ({{after.RoomId}}): comfort {{after.ComfortLevel}}"
        deleted:
          template: "CLEARED {{before.RoomName}} ({{before.RoomId}}) is comfortable again"
```

### Inspect the running graph

Print the graph that Server built from `server-config.yaml`:

```bash
python3 scripts/demo.py graph
```

```text
Graph building-comfort-server (revision 1)

Components:
  building-facilities-bootstrap  bootstrap provider  -
  building-facilities            source              Running
  room-comfort                   continuous query    Running
  floor-comfort-level-calc       continuous query    Running
  room-alert                     continuous query    Running
  building-comfort-level-calc    continuous query    Running
  floor-alert                    continuous query    Running
  building-alert                 continuous query    Running
  console-log                    reaction            Running
  dashboard                      reaction            Running

Connections:
  building-facilities-bootstrap -> building-facilities  (bootstrap)
  building-facilities -> room-comfort
  room-comfort -> floor-comfort-level-calc
  room-comfort -> room-alert
  room-comfort -> dashboard
  floor-comfort-level-calc -> building-comfort-level-calc
  floor-comfort-level-calc -> floor-alert
  floor-comfort-level-calc -> dashboard
  room-alert -> console-log
  room-alert -> dashboard
  building-comfort-level-calc -> building-alert
  building-comfort-level-calc -> dashboard
  floor-alert -> console-log
  floor-alert -> dashboard
  building-alert -> console-log
  building-alert -> dashboard
```

This is the fan-out from the diagram at the top. Each query-to-query connection
carries the upstream query's current results to the downstream query when it
starts, and every later change after that. The helper reads the instance's
definition (`GET /api/v1/instances/building-comfort-server/definition`) for the
connections and its runtime (`GET .../runtime`) for each component's status.

`python3 scripts/demo.py check` is the readiness check the helper uses at
startup: the instance must be running, with the source, all six queries and
both reactions running. It does not prove that every input has finished
processing.

### Check your run

These commands run from `tutorials/building-comfort/`:

```bash
# Helper regression tests; no containers or Server needed.
python3 -m unittest discover -s scripts -p 'test_*.py' -v

# Compare the dashboard reaction's snapshots of all six queries with
# PostgreSQL, without changing data.
python3 scripts/verify_demo.py

# Change readings through every scenario in Step 4, then restore them.
# Stop the simulator first; requires the nine seeded rooms.
python3 scripts/verify_demo.py --exercise --output .runtime/comfort-exercise.json
```

The comparisons calculate the expected room, floor and building values from the
PostgreSQL rows independently of Drasi. They reject missing or extra rows,
duplicate row identities, wrong fields and wrong values; averages may
differ by at most `1e-7`. The exercise covers one cold room, a single-room
reset, the hot room whose floor average is exactly `50`, two cold rooms, the
multi-row reset, the unequal-floor insert and its deletion, three simulator
updates, and checks that updating a room keeps its row identity.
These checks do not show browser rendering; keep the dashboard open while you
make changes to see that.

{{% alert title="Inspect the instance directly (optional)" color="info" %}}
`requests.http` has ready-made requests for the Server API and the `dashboard`
reaction while the demo runs, for example:

```text
GET http://127.0.0.1:8380/api/v1/instances/building-comfort-server/definition
GET http://127.0.0.1:8381/snapshot/room-alert
```
{{% /alert %}}

## Clean Up {#cleanup}

When you're finished, stop Drasi Server with **Ctrl+C** in Terminal 1, then remove the database container:

```bash
# Stop containers, keep data
python3 scripts/demo.py cleanup

# Only when you intend to delete this demo's database and saved query state:
python3 scripts/demo.py cleanup --volumes
```

The saved state belongs to the database it was built from. Delete both
together, as `--volumes` does, so the next start bootstraps from the new
database instead of resuming from positions in the old one.

Cleanup checks this tutorial's ownership labels and never kills processes by
name. Local builds and the build record remain available for another run.

## What You Learned {#summary}

- **Sources** connect Drasi Server to live data — here, PostgreSQL via Change Data Capture.
- **Continuous queries emit graph changes**, so the room calculation can feed floor and building calculations directly. Only the room query needs the original table joins and comfort formula.
- **Fan-out** lets rollups, alert filters and presentation reuse those maintained outputs without repeating the calculation.
- **Alerts are maintained results**: matching entities appear, change and disappear as their scores cross the comfortable band.
- **Reactions** are the only way results leave the graph. The SSE reaction serves every query's current rows and changes to the dashboard page, while the log independently consumes the alert outputs.
- **Bootstrap and live changes** establish the current picture and keep it current. With durable storage (`defaults.stateStore`), a restart resumes from the saved position instead of bootstrapping again; it still does not replay every alert transition to the reactions.
- **Graph inspection** (`python3 scripts/demo.py graph`) shows every component, its status, and the connections between them.

From here, try editing the comfort formula, adding a new alert query (and adding it to the `dashboard` reaction's `inputs` and the page's `outputs`), or pointing the queries at your own data. After the first start the configuration store holds the instance's configuration, so make such changes through the API: export the definition (`GET .../definition` with `Accept: application/yaml`), edit it, and apply it with `PUT .../definition`. `server-config.yaml` seeds only a new configuration store, for example after `python3 scripts/demo.py cleanup --volumes`.
