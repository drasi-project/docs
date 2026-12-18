---
type: "docs"
title: "Curbside Pickup"
linkTitle: "Curbside Pickup"
weight: 40
description: >
  Build a real-time dashboard over PostgreSQL orders and MySQL vehicles, with a shared cross-database join and a browser console to drive the changes.
---

Imagine a store running curbside pickup. The **retail team** manages customer orders in PostgreSQL and marks an order *ready* when it is prepared. Independently, the **physical operations team** tracks vehicles in MySQL, and a driver sets their location to *Curbside* when they arrive. The two systems never talk to each other.

You want one live dashboard with six tables:

- **orders-preparing** and **orders-ready**, so an order moves between tables when staff mark it ready.
- **vehicles-parking** and **vehicles-curbside**, so a car moves between tables as the driver pulls up.
- **delivery**, showing ready orders whose drivers are at the curbside.
- **delay**, flagging drivers waiting at the curbside for more than 10 seconds while their orders are not ready.

Polling one database and looking up rows in the other leaves a blind spot between polls. Drasi watches **both change feeds** instead. A PostgreSQL order change or a MySQL vehicle change updates the same cross-database join immediately. Drasi calculates that join **once**, then feeds separate delivery and delay queries. Query results leave Drasi only through **reactions**: an SSE reaction serves the six queries' current rows and changes, and a small generic page in this repository shows them as live tables; there is no dashboard application code to write.

A small **operations console** stands in for the two teams. You click its buttons to make real database changes, and it shows every SQL `UPDATE` and which database received it.

| Step | What You'll Do |
| ---- | ------------- |
| **[Step 1: Set Up Your Environment](#setup)** | Build matching local Server/Core and plugins |
| **[Step 2: Run the Demo](#run)** | Start both databases, Drasi Server, and the operations console |
| **[Step 3: Open the Dashboard](#dashboard)** | Watch all six tables update live |
| **[Step 4: Drive Change](#drive)** | Change orders and vehicles in the browser |
| **[How It Works](#how)** | Understand CDC, the shared join, query chaining, timers, and durable state |

{{% alert title="Before you begin" color="info" %}}
- Run commands from `tutorials/curbside-pickup/`.
- One foreground command runs Server and the operations console. You drive changes in your browser.
- Default ports: API `8480`, dashboard SSE reaction `8481`, dashboard page `3000`, console `3001`, PostgreSQL `5742`, MySQL `3309`.
- This tutorial builds Drasi Server and its plugins from the sibling `drasi-server/` and `drasi-core/` checkouts; see [Getting Drasi Server](../../README.md#getting-drasi-server).
{{% /alert %}}

## Step 1 of 4: Set Up Your Environment {#setup}

This tutorial runs Drasi Server built from source. Follow
[Getting Drasi Server](../../README.md#getting-drasi-server) to install the
prerequisites and clone `drasi-core`, `drasi-server` and
`learning-drasi-server` side by side on the matching branch. The tutorial
builds Server and its **six plugins** from those checkouts.

### Option A: Local Dev Container

Open `learning-drasi-server` in VS Code, run **Reopen in Container**, and choose **Drasi Server - Curbside Pickup Tutorial**. The configuration mounts the parent workspace so the existing Core and Server checkouts are visible. Setup installs build prerequisites, Podman/Compose and the console dependencies, then builds matching local Server and plugins.

The container opens in this tutorial directory. Continue to [Step 2](#run). A Codespace created from only `learning-drasi-server` does **not** provide the Core and Server sources, and setup stops with an error.

### Option B: Run Locally

Besides the prerequisites in [Getting Drasi Server](../../README.md#getting-drasi-server), you need **Podman with a working Compose provider** and **Node.js 18+ with npm**. On macOS or Windows, start your Podman machine first. On Windows, use a supported Rust native toolchain, or WSL with the same sibling checkout layout.

From `learning-drasi-server`, enter the tutorial and build:

{{< tabpane persist="header" >}}
{{< tab header="bash / zsh" lang="bash" >}}
cd tutorials/curbside-pickup
(cd webui && npm ci)
RUSTUP_TOOLCHAIN=1.95.0 CARGO_BUILD_JOBS=1 python3 scripts/demo.py build
{{< /tab >}}
{{< tab header="PowerShell" lang="powershell" >}}
cd tutorials/curbside-pickup
Push-Location webui
npm ci
Pop-Location
$env:RUSTUP_TOOLCHAIN = "1.95.0"
$env:CARGO_BUILD_JOBS = "1"
python scripts/demo.py build
{{< /tab >}}
{{< /tabpane >}}

The shared source-build helper builds Server and six plugins: the PostgreSQL and MySQL sources, their bootstrap providers, the SSE reaction, and `drasi-continuous-model-query`, which runs the continuous queries (`drasi.continuous-model/query`). Server creates a query only when the query plugin is loaded; the RocksDB store that keeps the queries' state is part of Server itself. The helper records provenance and artifact hashes in `.runtime/build.json` and copies the complete build into a private, content-addressed bundle. Startup verifies that bundle; it does not search `PATH`, reuse an old `bin/`, or load the global plugin cache. Rebuild after changing Server or Core.

Build dependencies may need to be fetched the first time. For an already provisioned offline workspace, set `CARGO_NET_OFFLINE=true`. Serialize builds when sharing a Cargo target directory with another tutorial or agent.

To change ports, copy `.env.example` to `.env` and edit it before starting. Each database's `*_PORT` and `*_HOST_PORT` must match. To run another isolated copy, also choose a distinct `COMPOSE_PROJECT_NAME`, a distinct `DRASI_DEMO_DIR`, and six free ports. The provided database identities and demo credentials match the seed SQL; these local demonstration credentials are not a production security configuration.

## Step 2 of 4: Run the Demo {#run}

The instance's graph definition, including the dashboard's SSE reaction, is in [`server-config.yaml`](server-config.yaml). Start the complete demo:

{{< tabpane persist="header" >}}
{{< tab header="bash / zsh" lang="bash" >}}
bash scripts/start-demo.sh
{{< /tab >}}
{{< tab header="PowerShell" lang="powershell" >}}
powershell -ExecutionPolicy Bypass -File scripts/start-demo.ps1
{{< /tab >}}
{{< /tabpane >}}

The helper:

1. Verifies the matching local artifact bundle, then starts **owned, labeled** PostgreSQL and MySQL containers. It initializes empty databases with three preparing orders and three parked vehicles. Re-running it **preserves existing database rows** rather than deleting volumes or reseeding.
2. Starts Drasi Server with plugin auto-install disabled and only the six verified local plugin files. Signature verification is bypassed specifically for these locally built development plugins, not registry downloads.
3. Starts the operations console and waits for this instance, both sources, all seven queries, the `dashboard` reaction, and both console database connections to be ready.
4. Serves the dashboard page and prints its address.

Wait for:

```text
Curbside Pickup READY: two sources, seven queries, six dashboard tables.
```

Leave this terminal running. An API listener alone is not proof that the graph or databases are ready.

{{% alert title="Stopping, restarting, and cleanup" color="info" %}}
Press **Ctrl+C** to stop Server and the console together. The databases and their data remain. Run the same start command to resume from current database contents.

After Server restarts, click **Reconnect** on an open dashboard (or reload it): it reads every query's snapshot again, then resumes live changes.

Use `bash scripts/cleanup.sh` (or `powershell -File scripts/cleanup.ps1`) after stopping the demo to remove only its owned containers/network while keeping volumes. Add `--volumes` only when you explicitly want to delete this run's database data; it also deletes the saved state in `.runtime/data/`, which records positions in those databases. Cleanup never kills other Server processes and refuses resources with a different ownership label.
{{% /alert %}}

### What startup restores

On the first start, each query reads the current table rows through its source's paired bootstrap provider (bootstrap), and each source then streams live changes. Query chaining propagates those rows through the shared join and the two decisions. A newly opened dashboard reads the queries' current rows and then receives subsequent changes.

The definition gives every query the `durable` store (`defaults.stateStore`), so each query keeps its indexes, results and pending timers on disk under `.runtime/data/`; the sources keep their positions in the PostgreSQL replication slot and the MySQL binary log in the same store. On a restart the queries resume from their saved positions instead of loading every row again. That state is kept under each component's ID, and the instance's `configurationStore` keeps the configuration, with those IDs, in `.runtime/data/` too, so every component finds its state again. Without it, Server refuses a component that keeps durable state and has no `id` of its own (rule `M1.i`), because each start would give it a new ID, unless the instance sets `predictableComponentIds: true`: Server then derives each such ID from the component's name and the settings that decide its stored state, so it is the same at every start. After the first start the configuration store, not `server-config.yaml`, holds the configuration: change the instance through the API, or start a new store after `cleanup --volumes`. You will try a restart at the end of [Step 4](#drive).

The dashboard and the database volumes are not an event history: the dashboard shows current results, and the SSE reaction does not replay the changes that happened while it was stopped.

## Step 3 of 4: Open the Dashboard {#dashboard}

After the readiness message, open the dashboard address the helper printed:

```text
http://127.0.0.1:3000/?sse=http%3A%2F%2F127.0.0.1%3A8481&outputs=orders-preparing%2C...
```

The page reads the `dashboard` SSE reaction (port `8481`), which serves each of
the six queries: `GET /snapshot/<query>` returns a query's current rows, and
`GET /events` streams every later change. The reaction allows the page's origin
through its `corsAllowedOrigins` setting. The dev container forwards both ports.

You see one live table per query, headed with its name and row count. On a
**fresh database**, all three orders are in **orders-preparing** and all three
vehicles are in **vehicles-parking**. **orders-ready**, **vehicles-curbside**,
**delivery**, and **delay** start empty. On restart, the tables reflect the
preserved database state instead.

Every table updates without a browser refresh: the page applies each change to
the row with the same `identity`. A row leaving one filtered query disappears
from its table and appears in the other. **Changes** lists the latest changes
the page applied.

## Step 4 of 4: Drive Change {#drive}

Open the operations console in another tab or window:

```text
http://localhost:3001
```

It has **Retail Operations** (PostgreSQL orders), **Physical Operations** (MySQL vehicles), and a color-coded SQL log. Each row has a button: *mark ready →* or *to Curbside →*, and a corresponding button to move it back. Keep the dashboard visible alongside it.

<img src="images/web-console.png" width="900" alt="The operations console with order and vehicle toggle buttons and a color-coded SQL log">

### Trigger a delivery

Mark the order with plate **A1234** (Sophia Carter, order 1) **ready**. The console logs:

```text
[PostgreSQL] UPDATE orders SET status='ready' WHERE id=1;
```

Order 1 leaves **orders-preparing** and appears in **orders-ready**. Now move vehicle **A1234** to **Curbside**:

```text
[MySQL] UPDATE vehicles SET location='Curbside' WHERE plate='A1234';
```

The vehicle moves from **vehicles-parking** to **vehicles-curbside**, and **delivery** gains order 1 with its driver and blue Toyota Camry. The PostgreSQL and MySQL changes both flow through the same pickup join, then the delivery decision.

Move the vehicle back to **Parking**. It returns to that list, and the matched order disappears. Try the opposite order of actions too: first return the order to **preparing**, bring A1234 to the curb, then mark its order ready. A change from either database can complete the match.

### Trigger a delay

Move **B5678** (Mason Rivera's vehicle) to **Curbside**, but leave order 2 **preparing**. The vehicle changes tables immediately. **delay** stays empty initially, then shows order 2 after the condition has held for about **10 seconds**, without another database write.

`drasi.trueFor` schedules a future re-evaluation; no polling query is needed to discover the delay. Mark the order ready: its delayed entry disappears and a matched entry appears. Move the vehicle back to Parking to clear the match.

Also try canceling a wait: keep an order preparing, bring its vehicle to the curb, and send it back to Parking **before 10 seconds elapse**. No delayed entry should appear at the old deadline. Marking the order ready before the deadline cancels the delay too.

### Reset

Return all orders to preparing and all vehicles to Parking:

{{< tabpane persist="header" >}}
{{< tab header="bash / zsh" lang="bash" >}}
bash scripts/reset.sh
{{< /tab >}}
{{< tab header="PowerShell" lang="powershell" >}}
powershell -ExecutionPolicy Bypass -File scripts/reset.ps1
{{< /tab >}}
{{< /tabpane >}}

orders-preparing and vehicles-parking list all three rows again. The other four tables clear. Reset makes ordinary SQL changes, so you see the dashboard react without restarting it.

### Restart while a driver waits

Starting from the reset state, move vehicle **C9876** to **Curbside** and stop
the demo with **Ctrl+C** in its terminal. Wait at least 10 seconds, then start
it again:

{{< tabpane persist="header" >}}
{{< tab header="bash / zsh" lang="bash" >}}
bash scripts/start-demo.sh
{{< /tab >}}
{{< tab header="PowerShell" lang="powershell" >}}
powershell -ExecutionPolicy Bypass -File scripts/start-demo.ps1
{{< /tab >}}
{{< /tabpane >}}

Open the new dashboard address (or click **Reconnect**). The queries restored
their saved state instead of loading the tables again: **vehicles-curbside**
still has C9876, and **delay** shows order 3 for Ava Mitchell once the vehicle
has been at the curb for 10 seconds as far as Drasi has observed it. A change
made just before you stopped Server is delivered when it starts again, so the
10 seconds can count from the restart. `waitingSinceTimestamp` shows when Drasi
observed the vehicle's change.

## How It Works {#how}

### Two sources in one graph

`retail-ops` (`drasi.source/postgres-changes`) reads PostgreSQL logical replication; `physical-ops` (`drasi.source/mysql-transactions`) reads MySQL's binary log and publishes each MySQL transaction whole. PostgreSQL enables logical replication and publishes `orders`. MySQL enables ROW-based binlogs, full row images/metadata, and GTID mode, and grants the demo user the replication privileges, plus `RELOAD` for consistent snapshots. Each source has a paired bootstrap provider (`drasi.bootstrap-provider/postgres-coordinated-changes`, `drasi.bootstrap-provider/mysql-coordinated`) that gives each query a consistent snapshot of the existing rows, read with the source's own settings.

Each `orders` row becomes an `orders` node; each `vehicles` row becomes a `vehicles` node. Both sources are components in the **same graph** as the queries and the dashboard reaction. Every source and query publishes the same kind of graph changes, so a query can consume another query's output just as it consumes source nodes.

### Share the cross-database join

`pickup-state` connects the two sources by plate using a synthetic relationship. There is no cross-database foreign key:

```yaml
pickup-state:
  kind: drasi.continuous-model/query
  inputs: [physical-ops, retail-ops]
  config:
    joins:
      - id: PICKUP_BY
        keys:
          - {label: vehicles, property: plate}
          - {label: orders, property: plate}
    query: |
      MATCH (o:orders)-[:PICKUP_BY]->(v:vehicles)
      RETURN o.id AS orderId, o.status AS orderStatus,
             o.customer_name AS customerName,
             v.location AS vehicleLocation,
             drasi.changeDateTime(v) AS waitingSinceTimestamp
    result:
      label: Pickup
```

This abbreviated projection shows the key idea; the runnable configuration also carries the driver, vehicle description, and delivery timestamp needed by the tables. The explicit `result.label: Pickup` defines the label downstream queries match. Result identity comes from the graph; the order ID remains a display field.

`delivery` and `delay` both declare:

```yaml
inputs: [pickup-state]
```

The downstream `MATCH (p:Pickup)` selects the label; an input names only the
component it reads.

Delivery matches `Pickup` nodes whose `orderStatus = 'ready'` and `vehicleLocation = 'Curbside'`. Delay uses:

```cypher
MATCH (p:Pickup)
WHERE drasi.trueFor(
  p.orderStatus <> 'ready' AND p.vehicleLocation = 'Curbside',
  duration({ seconds: 10 }))
RETURN p.orderId AS orderId,
       p.customerName AS customerName,
       p.waitingSinceTimestamp AS waitingSinceTimestamp
```

Both conditions are inside `trueFor`, so a ready order or a departing vehicle cancels the pending wait. The shared join carries the original vehicle observation timestamp as a property rather than asking for the downstream query node's change time.

The four list queries read their respective source tables directly. In total there are **seven queries**, but only **six dashboard tables**: one reusable join plus the six displayed results. The shared join means the cross-database match is calculated once instead of once for each decision.

Print the graph to see this:

```bash
python3 scripts/demo.py graph
```

```text
Graph curbside-pickup-server (revision 1)

Components:
  physical-ops-bootstrap  bootstrap provider  -
  retail-ops-bootstrap    bootstrap provider  -
  physical-ops            source              Running
  retail-ops              source              Running
  orders-preparing        continuous query    Running
  orders-ready            continuous query    Running
  pickup-state            continuous query    Running
  vehicles-curbside       continuous query    Running
  vehicles-parking        continuous query    Running
  delay                   continuous query    Running
  delivery                continuous query    Running
  dashboard               reaction            Running

Connections:
  physical-ops-bootstrap -> physical-ops  (bootstrap)
  retail-ops-bootstrap -> retail-ops  (bootstrap)
  physical-ops -> pickup-state
  physical-ops -> vehicles-curbside
  physical-ops -> vehicles-parking
  retail-ops -> orders-preparing
  retail-ops -> orders-ready
  retail-ops -> pickup-state
  orders-preparing -> dashboard
  orders-ready -> dashboard
  pickup-state -> delay
  pickup-state -> delivery
  vehicles-curbside -> dashboard
  vehicles-parking -> dashboard
  delay -> dashboard
  delivery -> dashboard
```

`pickup-state` has two inputs, one from each database, and feeds both decisions. Each of those connections carried the current join results to `delay` and `delivery` when they started, and carries every later change. `pickup-state` has no connection to the dashboard because no table shows it. The helper reads the instance's definition (`GET /api/v1/instances/curbside-pickup-server/definition`) for the connections and its runtime (`GET .../runtime`) for each component's status.

### Dashboard and operations console

The `dashboard` reaction (`drasi.reaction/sse`) reads the six displayed queries, not `pickup-state`. Each frame on its event stream names the query (`output.alias`), its position (`sequence`), and its changes, each with an `operation` (`ADD`, `REPLACE`, `PATCH` or `DELETE`), the row's `identity`, and its `before` and `after` rows. The page (`scripts/viewer/`) opens the stream first, reads each query's snapshot, applies only the frames after the position the snapshot was read at, and keeps the rows by identity. Reconnecting reads every snapshot again rather than accumulating on top of old rows.

The operations console is separate from Drasi. Its Express server runs real, parameterized SQL updates. It polls its own `/api/state` to reflect the two operational tables, but **the Drasi dashboard does not poll those databases**: its updates are CDC-driven. This distinction lets you inspect and change the source systems while observing a genuinely continuous dashboard.

The complete executable configuration is [`server-config.yaml`](server-config.yaml); keeping it in one file avoids a second copy of the graph drifting out of sync with the walkthrough.

### Check the running demo

`python3 scripts/demo.py check` verifies this instance and the required running components. `python3 scripts/verify_demo.py --allow-reset` additionally exercises the documented database changes, reading the `dashboard` reaction's snapshots (and `pickup-state` through a temporary SSE reaction), the timer threshold, cancellation, deletion, and reinsertion against an **isolated disposable run**. It changes and resets demo rows; do not run it against data you want to keep unchanged. Browser checks should also confirm the actual rendered tables update without refreshing.
