---
type: "docs"
title: "OTel Observability"
linkTitle: "OTel Observability"
weight: 40
description: >
  Correlate Kubernetes rollouts, OpenTelemetry health, and a PostgreSQL SLO policy using shared continuous-query results and a live dashboard.
---

OpenTelemetry collects signals. Operators still need to decide whether a rollout,
a latency spike, and a downstream dependency describe the same incident.

This tutorial builds that correlation layer on **Drasi Server**. Three mock store
services (`frontend`, `checkout`, `payments`) run in Kubernetes and export real
request timings and CLIENT spans through an in-cluster OTel Collector. Drasi
watches their Deployments, live p99 gauges, and a PostgreSQL SLO policy. Query
results leave Drasi only through **reactions**: an **SSE reaction** serves them
to a small generic dashboard page in this repository, where an alert row
appears when a regression persists and disappears when it recovers. You change
the originating systems, not Drasi's result data.

**Sources → shared health queries → alert queries → dashboard and log reactions**

The Server and every plugin are built from the sibling `drasi-server/` and
`drasi-core/` checkouts. `server-config.yaml` holds one graph definition, the
`otel-observability-server` instance: its sources, queries and reactions and
how they connect, which you can list with `python3 scripts/demo.py graph`.
Server also reports its own metrics, so you can watch Drasi do the work as well
as the services it observes.

{{% alert title="How the Deployments reach Drasi" color="info" %}}
This tutorial uses an HTTP relay instead of the Kubernetes source plugin. A
small relay in this repository (`scripts/k8s_relay.py`) watches the namespace's Deployments with
`kubectl get deployments --watch` and sends each change to an ordinary **HTTP
source** through Drasi Server's push route. Each Deployment arrives as a
`Deployment` node with `name`, `namespace`, `labels` and `replicas`.
{{% /alert %}}

| Step | What you do |
| --- | --- |
| [Set up](#setup) | Build matching local Server and plugins |
| [Run](#run) | Start an owned cluster, Collector, store services, and PostgreSQL |
| [Observe](#dashboard) | Open the dashboard page and inspect the graph |
| [Drive change](#drive) | Roll checkout, edit its SLO policy, and interrupt its heartbeat |
| [How it works](#how) | Follow shared health and heartbeat results through the query graph, and read Drasi's own metrics |
| [Optional webhook alerts](#discord) | Send alert starts and ends to Discord or a local receiver |

{{% alert title="Before you begin" color="info" %}}
Use three terminals in `tutorials/otel-observability/`: Terminal 1 runs Server in
the foreground; Terminal 2 changes the store; Terminal 3 serves the dashboard
page. Python **3.11+** is required. Commands below use `python3`; in PowerShell
use `python` if that is your interpreter name. The existing `.sh` and `.ps1`
entry points call the same Python helper.

Default ports are API `8380`, dashboard SSE reaction `8381`, the Deployments'
HTTP source `8382`, dashboard page `3000`, PostgreSQL `5732`, Drasi OTLP/gRPC
`14317`, checkout control `18080`, and Kubernetes API `6551`. Copy
`.env.example` to `.env` before starting if any are already occupied. Each run
owns its generated resource names and checks ports before creation.
{{% /alert %}}

## Step 1 of 4: Set Up Your Environment {#setup}

### Get Drasi Server

This tutorial builds Drasi Server and its plugins from source. Follow
[Getting Drasi Server](../../README.md#getting-drasi-server) to place the
`drasi-core`, `drasi-server` and `learning-drasi-server` checkouts side by
side on the matching branch and to install the build prerequisites.

The tutorial's helper builds Server and the PostgreSQL, HTTP source, OTel,
SSE, log, HTTP reaction and query plugins together, with the shared
`scripts/local_build.py`. The query plugin, `drasi-continuous-model-query`, runs
every Continuous Query and provides the `promote` middleware used below.

This tutorial also needs **Podman**, **kubectl**, and **k3d 5.8+**. Podman must
be running. k3d uses Podman's Docker-compatible API, not just the Podman CLI
connection.

On macOS, get the socket path without changing any global settings:

```bash
podman machine inspect --format '{{.ConnectionInfo.PodmanSocket.Path}}'
```

Put `DOCKER_HOST=unix:///the/returned/socket/path` in this tutorial's `.env`.
On Linux, use the socket of your running Podman API service. k3d's Podman support
is experimental: this tutorial requires a functioning privileged k3d cluster,
not merely a working `podman ps`. If networking cannot reach the host, set
`COLLECTOR_DRASI_ENDPOINT` to the host address reachable **from the cluster**.
Do not use `localhost` there; that would refer to the Collector itself.

From the learning repository:

```bash
cd tutorials/otel-observability
python3 scripts/demo.py build
python3 scripts/demo.py verify-build
```

The build copies Server and the plugins into a private folder under
`.runtime/` and records their hashes. Every start checks those hashes and
refuses missing, extra or changed plugin files. Plugin signature checks are
skipped only for this local build. Rebuild after changing Server or Core. A
build made on macOS does not run in the Linux dev container, or the other way
round.

### Local dev container

Choose **Drasi Server - OTel Observability Tutorial** in VS Code. It mounts the
**parent directory**, so the same sibling checkouts must already exist. Setup
installs build prerequisites and checksum-verifies k3d, then builds matching
Linux Server/plugin artifacts. It uses its own Docker-in-Docker engine, so it
does not need Docker Desktop; running directly on your host uses Podman.
Container build outputs, selected plugin bundles, kubeconfig, and ownership
records live in the container-local `/home/vscode/.cache/drasi-otel-observability/`
directory, separate from the host's `.runtime/` files. The container also selects
its own Docker API socket rather than inheriting a host Podman socket from `.env`.

A standalone Codespace containing only `learning-drasi-server` is insufficient:
the container needs the sibling checkouts described in
[Getting Drasi Server](../../README.md#getting-drasi-server).

## Step 2 of 4: Run the Demo {#run}

In **Terminal 1**:

```bash
python3 scripts/demo.py start-demo
```

The helper:

1. Creates a uniquely named k3d cluster with a **private kubeconfig**, without
   updating the user's kubeconfig or changing its current context.
2. Builds checkout **v41** and **v42**, frontend, and payments from `services/`,
   imports those images, and deploys them with the actual in-cluster Collector.
   It generates this run's OTLP token in `.runtime/otlp-token` (readable only
   by you) and stores it in the `drasi-otlp-token` Secret, from which the
   Collector sends it with every export.
3. Starts a uniquely named, ownership-labeled PostgreSQL container and volume.
   It seeds the checkout / `latency_p99_ms` / **750 ms** policy only in a new
   database. Existing policy values and replication state are not reset.
4. Starts the local Server with `server-config.yaml` and the token in
   `OTEL_AUTH_TOKEN`, then checks that the `otel-observability-server` instance
   is running, that every source, query and reaction reports `Running`, and
   that the dashboard reaction serves each query's snapshot.
5. Starts the Deployment relay against the private kubeconfig. It prints one
   line per Deployment it sends
   (`relay: ADDED deployments otel-observability/checkout`) and one for each
   later change.

Server expands the `${...}` references in `server-config.yaml` itself. The OTel
source listens on every address because the Collector reaches it from inside
the cluster through the host gateway, so it accepts only exports that carry the
run's token (`authToken: ${env:OTEL_AUTH_TOKEN}`).

Wait for:

```text
OTel READY: every source, query and reaction is running; the relay is sending the namespace's Deployments.
Dashboard: python3 scripts/demo.py dashboard (in another terminal)
Wait for the next Collector export; readiness is not scenario verification.
Ctrl+C stops Server and the relay; PostgreSQL and Kubernetes are preserved.
```

The message confirms that Server and the relay are running, not that telemetry
has arrived. The OTel source has no initial snapshot to load; the health and
dependency views fill in from the next Collector exports, a few seconds later.

The Collector receives app OTLP/HTTP at `otel-collector:4318` and forwards
OTLP/gRPC to Drasi. Its generated endpoint is printed during setup. If data
does not arrive, inspect it and the Collector logs:

```bash
python3 scripts/demo.py kubectl logs deployment/otel-collector --tail=50
python3 scripts/demo.py kubectl get deploy,pods,svc
```

The `kubectl` helper supplies the owned cluster's private kubeconfig and namespace
on every call. It prints the underlying command, so you can also run equivalent
`kubectl --kubeconfig ... --namespace ...` commands directly.

Press **Ctrl+C** to stop Server and the relay. Infrastructure and PostgreSQL data remain.
Restart only Server with `python3 scripts/demo.py start`. No process-name killing
or database reset is performed.

## Step 3 of 4: Open the Dashboard {#dashboard}

The `dashboard` reaction in `server-config.yaml` is an SSE reaction that reads
seven queries. It serves each query's current rows at
`GET http://127.0.0.1:8381/snapshot/<query>` and streams every later change at
`GET http://127.0.0.1:8381/events`.

In **Terminal 3**, serve the dashboard page:

```bash
python3 scripts/demo.py dashboard
```

Open the address it prints (`http://127.0.0.1:3000/?sse=...`). The reaction
allows the page's origin through its `corsAllowedOrigins` setting. In the dev
container, VS Code forwards ports `3000` and `8381`. The page shows one table
per query, headed with its row count, and **Changes** lists the latest changes.

After telemetry arrives, expect:

- **slo-alert** and **slo-alert-notices:** empty at healthy checkout v41.
- **checkout-health:** one row, below the 750 ms policy. v41 sleeps 400 ms
  locally and calls payments (80 ms), so real end-to-end samples are normally
  roughly **480 ms plus overhead**, not an exact 400 ms.
- **current-health:** frontend, checkout v41, and payments, each with the
  version it reports and the version of its Deployment.
- **service-dependencies:** `frontend → checkout` and `checkout → payments`,
  derived from actual CLIENT spans.
- **checkout-heartbeat:** a positive pulse and a live receive timestamp. An
  empty table means no heartbeat has been observed yet, not that a service is
  proven healthy.
- **missing-heartbeat:** empty.

Updates arrive without refresh. `requests.http` contains the instance API
requests, each query's snapshot and the checkout control calls. For example:

```bash
curl -fsS http://127.0.0.1:8380/api/v1/instances/otel-observability-server/runtime
curl -fsS http://127.0.0.1:8381/snapshot/current-health
```

To see how the sources, queries and reactions are connected, run in
Terminal 2:

```bash
python3 scripts/demo.py graph
```

```text
Graph otel-observability-server (revision 1)

Components:
  slo-bootstrap         bootstrap provider  -
  k8s                   source              Running
  otel                  source              Running
  slo                   source              Running
  checkout-heartbeat    continuous query    Running
  current-health        continuous query    Running
  service-dependencies  continuous query    Running
  checkout-health       continuous query    Running
  missing-heartbeat     continuous query    Running
  slo-alert             continuous query    Running
  slo-alert-notices     continuous query    Running
  console-log           reaction            Running
  dashboard             reaction            Running

Connections:
  slo-bootstrap -> slo  (bootstrap)
  k8s -> current-health
  otel -> checkout-heartbeat
  otel -> current-health
  otel -> service-dependencies
  slo -> slo-alert
  checkout-heartbeat -> missing-heartbeat
  checkout-heartbeat -> dashboard
  current-health -> checkout-health
  current-health -> slo-alert
  current-health -> dashboard
  service-dependencies -> console-log
  service-dependencies -> dashboard
  checkout-health -> dashboard
  missing-heartbeat -> console-log
  missing-heartbeat -> dashboard
  slo-alert -> slo-alert-notices
  slo-alert -> console-log
  slo-alert -> dashboard
  slo-alert-notices -> dashboard
```

A query that reads another query's results, such as `slo-alert` reading
`current-health`, receives that query's current results when it starts and
every later change. [How it works](#how) explains each query. The helper reads
the instance's definition (`GET .../definition`) for the connections and its
runtime (`GET .../runtime`) for each component's status.
`python3 scripts/demo.py check` repeats the readiness checks and prints what
they read.

## Step 4 of 4: Drive Change {#drive}

Use **Terminal 2**. The following commands act on Kubernetes, PostgreSQL, and the
mock checkout service. Drasi only observes their changes.

### Roll checkout to v42

```bash
python3 scripts/demo.py roll v42
```

This prints and runs `kubectl set image`, waits for `rollout status`, then sets
the Deployment's `version=v42` label; the relay in Terminal 1 prints
`relay: MODIFIED deployments otel-observability/checkout` for each change. It uses this run's locally built image.
The helper verifies and reimports that image first, since Kubernetes can
garbage-collect an inactive image during a long session; no registry pull is used.
The v42 process really sleeps **920 ms**, then calls payments, so its p99 exceeds
750 ms. **current-health** changes to v42. Once that version matches Kubernetes
and remains over the policy for five seconds, **slo-alert** emits **Added**:
the alert row appears in the dashboard's **slo-alert** table.

Recover:

```bash
python3 scripts/demo.py roll v41
```

After fresh v41 telemetry arrives, the same alert row is **Removed**. There is
no separate resolution query. Startup, scheduling, Collector batching and export
intervals add time to the five-second sustained-condition window.

### Change the policy without changing the workload

Read the live row:

```bash
python3 scripts/demo.py sql "SELECT service_name, metric_name, threshold_ms FROM service_slo_policy;"
```

Tighten it below healthy v41's observed p99:

```bash
python3 scripts/demo.py set-slo 100
```

The helper executes the following SQL against **only this run's PostgreSQL**:

```sql
UPDATE service_slo_policy
SET threshold_ms = 100
WHERE service_name = 'checkout' AND metric_name = 'latency_p99_ms';
```

The shared health row has not been redefined. Logical replication changes the
policy input and **slo-alert** becomes **Added** after five seconds. Restore:

```bash
python3 scripts/demo.py set-slo 750
```

The alert is **Removed**. Repeating the tighten/restore exercise starts a fresh
sustained-condition window.

### Explicitly disable and restore heartbeat

```bash
python3 scripts/demo.py heartbeat off
```

Checkout continues exporting `health.heartbeat`, now with value **0**.
The **checkout-heartbeat** row shows pulse `0` and **missing-heartbeat** emits **Added**
on the next export; it does not need to wait ten seconds for this explicit signal.

```bash
python3 scripts/demo.py heartbeat on
```

A fresh positive pulse removes the alert. These are the same
`POST /heartbeat/off` and `/heartbeat/on` control endpoints on
`http://127.0.0.1:18080` used by `requests.http`.

### Observe a truly absent exporter

Keep the positive heartbeat enabled, then stop checkout's only replica:

```bash
python3 scripts/demo.py kubectl scale deployment/checkout --replicas=0
```

After the last received heartbeat is ten seconds old, the timer emits
**missing-heartbeat Added** without a new source event. Restart:

```bash
python3 scripts/demo.py kubectl scale deployment/checkout --replicas=1
python3 scripts/demo.py roll v41
```

`roll v41` reimports the owned image if Kubernetes discarded it while no replica
was running, then waits for the restored Deployment. The next positive export
removes the alert. Dependency edges expire after 60 seconds
without another CLIENT span. A source that has never seen checkout cannot invent
a missing heartbeat row; this exercise requires the initially observed pulse.

### Reset and stop

```bash
python3 scripts/demo.py reset
```

This restores checkout v41's 400 ms local delay, heartbeat on, and SLO 750; it
does not destroy or recreate the database. If you scaled a Deployment to zero,
restore its replicas first.

Stop Server with Ctrl+C, then remove only the recorded owned infrastructure:

```bash
python3 scripts/demo.py cleanup
```

The database volume is retained. Use `cleanup --volumes` only when you also want
to delete **this run's** PostgreSQL data. The helper verifies ownership labels
and recorded cluster container IDs before removal. It refuses foreign resources
and refuses cleanup while its foreground Server lock is present. Never delete a
lock without first verifying that its recorded process has stopped.

### Repeat the exercises automatically

With Server still running, `python3 scripts/verify_demo.py` repeats the rollout
(including the `slo-alert-notices` start and end), two policy-change cycles,
explicit/absent heartbeat recovery, and dependency expiry against this owned
run. It reads every query through the dashboard reaction's snapshots, and its
event stream to check that `slo-alert` and `missing-heartbeat` each streamed an
`ADD` and a `DELETE` with a stable identity. It needs no extra packages,
changes the store, and writes evidence under `.runtime/verification/`. It does not exercise the optional webhook reaction.
For fast helper checks without infrastructure, run
`python3 -m unittest discover -s scripts -p test_demo.py`.

## How It Works {#how}

### Three sources, one graph definition

**Kubernetes** Deployments of the owned namespace reach the `k8s` HTTP source
through the relay: `insert` when a Deployment appears, `update` when it
changes (a new image or label) and `delete` when it goes. A `promote`
middleware on `current-health`'s `k8s` input copies `labels.version` into a
top-level `version` property:

```yaml
inputs:
  - from: k8s
    config:
      pipeline: [promote-version]
  - otel
```

 **PostgreSQL** streams the composite-key `service_slo_policy` table via logical
replication; its paired bootstrap provider loads the existing rows at start. **OTel**
projects only the allowlisted gauges and CLIENT-span relationships into a bounded
live graph:

```text
(:Service)-[:REPORTS]->(:Metric {name: 'latency_p99_ms', value: ...})
(:Service)-[:REPORTS]->(:Metric {name: 'health.heartbeat', receivedAt: ...})
(:Service)-[:DEPENDS_ON]->(:Service)
```

Each gauge updates the same `(service.name, metric.name)` identity.
`receivedAt` is Drasi receive time. Dependency relationships refresh on CLIENT
spans and expire after 60 seconds. The source can also project Heartbeat nodes,
but this scenario uses the explicit gauge value and receive timestamp so it can
distinguish disabled pulses from absent exports.

### Reuse the correlation, not copied query text

`current-health` joins Deployment names to OTel Service names with the synthetic
`RUNS` relation. It returns both the live service version and Kubernetes rollout
version, service name, metric name, and latency. `result.label: ServiceHealth`
publishes those rows as `ServiceHealth` nodes that other queries can match:

```yaml
result:
  label: ServiceHealth
```

`checkout-health` selects checkout from that result for the KPI and gauge.
`slo-alert` consumes the same producer plus the PostgreSQL policy:

```yaml
inputs: [current-health, slo]
```

Its `GOVERNED_BY` synthetic join matches `ServiceHealth.service` to
`service_slo_policy.service_name`. The query is:

```cypher
MATCH (h:ServiceHealth)-[:GOVERNED_BY]->(p:service_slo_policy)
WHERE h.metricName = p.metric_name
  AND drasi.trueFor(
    h.deployVersion = h.rolloutVersion AND h.latencyMs > p.threshold_ms,
    duration({ seconds: 5 })
  )
RETURN h.deployVersion AS deployVersion,
       h.service AS service,
       h.latencyMs AS latencyMs,
       p.threshold_ms AS thresholdMs
```

Both version agreement and threshold comparison are inside `trueFor`, including
their false transitions. A mismatching rollout or recovery cancels the pending
condition instead of filtering out the event before the timer can observe it.

Similarly, `checkout-heartbeat` emits `CheckoutHeartbeat` nodes with `service`,
`pulse`, and `lastSeen`. `missing-heartbeat` subscribes to that query, tests an
explicit zero immediately, or schedules a `drasi.trueNowOrLater` check for ten
seconds after the last receive time. The same live heartbeat result drives the
dashboard and the timer.

A downstream query matches another query's published nodes directly; no extra
reaction or conversion step sits between them. The SSE, log and HTTP
reactions subscribe to queries and receive each result change as added,
updated or deleted. The dashboard page shows these as rows that appear, change
or disappear, and the `console-log` reaction prints one line for each in
Terminal 1, using the template of its `routes` entry for that query (each line
also starts with the ID Server assigned to the reaction, left out here):

```text
DEPENDENCY checkout -> payments
SLO ALERT checkout v42: p99 920.0 ms > 750.0 ms
SLO ALERT checkout v42: p99 1006.9674459955422 ms > 750.0 ms
SLO RECOVERED checkout v42
```

### Notify only when an alert starts or ends {#notices}

While an SLO alert lasts, every new p99 sample changes `slo-alert`'s
`latencyMs`, so the query reports an update every few seconds, as the second
`SLO ALERT` line above shows. That suits the dashboard, but not a chat
channel. `slo-alert-notices` reads `slo-alert`'s `SloAlert` nodes and returns
only the fields that stay the same while an alert lasts:

```cypher
MATCH (a:SloAlert)
RETURN a.service AS service,
       a.deployVersion AS deployVersion,
       a.thresholdMs AS thresholdMs
```

A new latency sample changes no returned value, so `slo-alert-notices` reports
nothing; it changes only when an alert starts or ends, or when its version or
threshold changes. The optional [webhook reaction](#discord) subscribes to this
query instead of `slo-alert`.

### Application telemetry and Drasi's own metrics {#metrics}

The Collector in this scenario delivers the store's **application telemetry**
to Drasi as source data. Separately, the `telemetry` section of
`server-config.yaml` makes Server report **its own** metrics in Prometheus
text format at `http://localhost:8380/metrics`:

```yaml
telemetry:
  profile: basic
  inspection:
    enabled: true
  metrics:
    backend: prometheus
    prometheus:
      path: /metrics
```

Any Prometheus-compatible scraper can read that endpoint. The series are
labeled with the IDs Server assigned to the components (`component_id`), and
`drasi_component_info` maps each ID to its name. The `component_role` label is
`continuousModel` for a query, and `component_kind` identifies the full kind,
`drasi.continuous-model/query`, not a separate query role.
`python3 scripts/demo.py metrics` does that mapping and totals two
counters for each query: the events it processed and the changes it made to
its results:

```text
Query                 Events processed  Result changes
checkout-health                     12               5
checkout-heartbeat                 609              22
current-health                     613              12
missing-heartbeat                   22               0
service-dependencies               609               2
slo-alert                           13               0
slo-alert-notices                    0               0
```

Every OTel export reaches the three queries that read the `otel` source, but
most samples change nothing: `current-health` processed 613 events and changed
its results 12 times. Run the command again after `roll v42` once the alert
appears:

```text
slo-alert                           19               2
slo-alert-notices                    2               1
```

`slo-alert` changed its results twice, when the alert started and when a new
latency sample arrived; `slo-alert-notices` changed once, when the alert
started. `slo-alert` keeps counting as samples arrive during the alert, and
`slo-alert-notices` does not. Your numbers differ from these.

`GET /api/v1/telemetry` (enabled by `inspection`) shows which telemetry
settings are active. Server can also export traces and metrics over OTLP; see
`drasi-server/docs/telemetry-configuration.md`.

### Restarts

Query state is kept in memory. After a Server restart, the PostgreSQL source
resumes from its replication position, kept in the instance's durable storage
under `.runtime/data` under the source's component ID
(`predictableComponentIds: true` gives it the same ID at every start), and its
bootstrap provider reloads the policy; the
relay sends the current Deployments again; and the OTel views fill in again
from the next exports. Telemetry sent while Server was stopped is not
replayed, and reactions do not report changes that happened in the meantime.

## Optional: Webhook Alerts {#discord}

The dashboard is for watching. The same alert starts and ends can trigger an
**HTTP reaction**. Send them to a Discord channel where you are allowed to
create a webhook, or to a small local receiver that prints them and needs no
account. Do not send private data to an unapproved endpoint.

1. Choose where messages go:
   - **Discord:** create a webhook for the channel and copy its URL. Treat the
     token as a secret.
   - **Local receiver:** open a fourth terminal in `tutorials/otel-observability/`
     and run `python3 ../../scripts/webhook_receiver.py`. It prints
     `Listening on http://127.0.0.1:8390/ (Ctrl+C to stop)`; use
     `http://127.0.0.1:8390/` as the webhook URL.
2. Uncomment the `discord-alerts` reaction at the bottom of `server-config.yaml`
   (remove the first `# ` on each line), keeping it aligned with the
   `dashboard` and `console-log` reactions under the definition's `reactions`. The local build already includes
   `drasi-reaction-http`; no plugin download is needed.
3. Stop only Server, set `DISCORD_WEBHOOK_URL` to the webhook or receiver URL in
   your shell, and run `python3 scripts/demo.py start`. Leave the cluster and
   database intact.

The reaction subscribes to [`slo-alert-notices`](#notices) and
`missing-heartbeat`. Its `added` and `updated` templates read `after.*`, its
`deleted` templates read `before.*`, and each posts a Discord
`{"content": "..."}` body.

Then, in Terminal 2, waiting for each change to appear on the dashboard page
before the next command:

```bash
python3 scripts/demo.py roll v42
python3 scripts/demo.py set-slo 800
python3 scripts/demo.py set-slo 750
python3 scripts/demo.py roll v41
python3 scripts/demo.py heartbeat off
python3 scripts/demo.py heartbeat on
```

The local receiver prints one message when the alert starts, one for each
threshold change while it lasts, one when it ends, and one each when the
heartbeat goes missing and returns, however many latency samples arrive in
between:

```text
[01:01:15] POST /
⚠️ **SLO alert**
• **Service:** `checkout`
• **Version:** `v42`
• **p99 above:** 750.0 ms

[01:02:05] POST /
⚠️ **SLO alert changed**
• **Service:** `checkout`
• **Version:** `v42`
• **p99 above:** 800.0 ms

[01:02:20] POST /
⚠️ **SLO alert changed**
• **Service:** `checkout`
• **Version:** `v42`
• **p99 above:** 750.0 ms

[01:02:45] POST /
✅ **SLO recovered**
• **Service:** `checkout`
• **Version:** `v42`

[01:03:23] POST /
💔 **Heartbeat missing**
• **Service:** `checkout`

[01:03:35] POST /
✅ **Heartbeat restored**
• **Service:** `checkout`
```

The HTTP reaction needs a template for every kind of change it should post.
For a change without one it sends, by default (`unroutedChanges: send`), its
own JSON body to `<webhook origin>/changes/<query>`, which is not a Discord
webhook address; `unroutedChanges: ignore` skips such changes instead.
Subscribed to `slo-alert` directly, it would post for each latency update
during an alert. If a delivery fails, the graph keeps the change and retries
it with a growing wait, logging each failed attempt in Terminal 1 and in the
reaction's log, until a delivery succeeds; the [High Risk Containers](../high-risk-containers/#5-take-the-receiver-offline)
webhook step walks through that recovery.
