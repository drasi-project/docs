---
type: "docs"
title: "High Risk Containers"
linkTitle: "High Risk Containers"
weight: 30
description: >
  Build a no-code, real-time dashboard of high risk container images running in a Kubernetes cluster, by joining PostgreSQL risk data to reusable Kubernetes container inventory.
---

Imagine you keep a list of container images that are considered high risk
(known vulnerabilities, compliance problems, or images you don't want in
production), and want to know whenever one is used by a Pod in your Kubernetes
cluster. You don't want to write a controller or poll an API. You want to
describe the relationship between risky images and running applications, and
have something watch for the overlap continuously.

This tutorial builds a **High Risk Containers** dashboard on **Drasi Server**.
A PostgreSQL table holds risky image tags, the real Pods of a Kubernetes
namespace flow into Drasi, and a reusable query publishes their container
inventory. A second query joins that inventory to the risky-image list. Query
results leave Drasi only through **reactions**: an **SSE reaction** serves the
findings to a small generic dashboard page in this repository, with no
application code to write. An optional **HTTP reaction** sends the same
findings and resolutions to Discord or another webhook endpoint.

{{% alert title="How the Pods reach Drasi" color="info" %}}
This tutorial uses an HTTP relay instead of the Kubernetes source plugin. A
small relay in this repository (`scripts/k8s_relay.py`) watches the namespace's Pods with
`kubectl get pods --watch` and sends each change to an ordinary **HTTP
source** through Drasi Server's push route. Each Pod arrives as a `Pod` node
with the same properties the queries use: `name`, `namespace`, `phase` and a
`containers` list.
{{% /alert %}}

The scenario stays small: two Pods, two initial risky-image records, one
dashboard, then an image flagged in PostgreSQL and a Pod upgraded in Kubernetes.
The reusable inventory is the point: another query can consume the same
normalized containers without another Kubernetes watch or another unwind
pipeline.

| Step | What you'll do |
| ---- | -------------- |
| **[1. Set up](#setup)** | Build matching local Server, Core and plugins |
| **[2. Run](#run)** | Start an owned Kubernetes cluster, PostgreSQL and Server |
| **[3. Open the dashboard](#dashboard)** | See the initial high risk container |
| **[4. Drive change](#drive)** | Flag an image, upgrade a Pod, then reset |
| **[How it works](#how)** | Understand reusable results, the synthetic join and graph inspection |
| **[Optional webhook alerts](#discord)** | Send findings to Discord or a local receiver, then recover from a failed delivery |

{{% alert title="Before you begin" color="info" %}}
- Use two terminals, both in `tutorials/high-risk-containers/`. Terminal 1 runs Server in the foreground; Terminal 2 changes data.
- Use a third terminal for the dashboard page. Default loopback ports are API `8380`, dashboard SSE reaction `8381`, the Pods' HTTP source `8382`, dashboard page `3000`, PostgreSQL `5732` and Kubernetes API `6550`. Copy `.env.example` to `.env` before the first run to change them.
- Python commands below use `python3`; on Windows use `python` with Python 3.11 or newer. The existing `.sh` and `.ps1` helpers delegate to the same runner.
- The runner writes build provenance, ownership and a private kubeconfig under `.runtime/`. Do not copy this directory between machines or delete its ownership record while resources exist.
{{% /alert %}}

## Step 1 of 4: Set Up Your Environment {#setup}

### Get Drasi Server

This tutorial builds Drasi Server and its plugins from source. Follow
[Getting Drasi Server](../../README.md#getting-drasi-server) to place the
`drasi-core`, `drasi-server` and `learning-drasi-server` checkouts side by
side on the matching branch and to install the build prerequisites. This
tutorial also needs **Podman**, **k3d** and **kubectl**.

### Option A: Local dev container

Open the existing `learning-drasi-server` folder in VS Code, select **Reopen in
Container**, and choose **Drasi Server - High Risk Containers Tutorial**. The
container mounts the parent directory so both sibling source checkouts are
available. Setup installs build prerequisites and builds local artifacts.

A Codespace containing only this tutorial repository is not sufficient: the
matching Core and Server checkouts must also be present. The local container
uses its own Docker-in-Docker engine, not a Docker Desktop installation; the
host workflow below defaults to Podman.

### Option B: Run on the host

Install Python 3.11+, the build prerequisites from
[Getting Drasi Server](../../README.md#getting-drasi-server), **Podman**,
**k3d** and **kubectl**. Start a rootful Podman machine if your host needs one.
k3d requires Podman's Docker-compatible API, not just the `podman` CLI.

On macOS, inspect the socket and set it for these terminal sessions:

```bash
podman machine inspect --format '{{.ConnectionInfo.PodmanSocket.Path}}'
export DOCKER_HOST=unix:///the/socket/path/printed/above
```

On Linux use the endpoint of your rootful Podman API service. Configure that
service explicitly if it is not running; the tutorial will not change your
system settings or fall back to an unrelated Docker daemon.

Then build:

```bash
cd tutorials/high-risk-containers
python3 scripts/demo.py build
python3 scripts/demo.py verify-build
```

The tutorial's helper builds Server and these six plugins from your
`drasi-core` checkout with the shared `scripts/local_build.py`:
`drasi-source-postgres`, `drasi-bootstrap-provider-postgres`, `drasi-source-http`,
`drasi-reaction-sse`, `drasi-reaction-http` and `drasi-continuous-model-query`. The
last one runs the Continuous Queries (`drasi.continuous-model/query`) and provides the
`unwind` middleware used below. The builder records the checkout
revisions and the hash of every file it builds, and copies the plugins into a
private folder under `.runtime/`. Before each start the runner checks those
hashes, and Server loads plugins only from that folder, not from `PATH`,
`bin/plugins` or a global plugin cache. Plugin signature checks are skipped
only for this local build.

Re-run `build` after changing either checkout, with this tutorial's Server
stopped. `scripts/download.sh` and `scripts/download.ps1` run the same build.

## Step 2 of 4: Run the Demo {#run}

In **Terminal 1**:

```bash
python3 scripts/demo.py start-demo
```

The first run allocates a unique run ID and records it in
`.runtime/ownership.json`. It:

1. Creates a k3d cluster with a private kubeconfig and a run-specific namespace,
   then deploys the original `my-app-1` (`ghcr.io/drasi-project/my-app:0.1`) and
   `my-app-2` (`:0.2`) Pods. It waits for both Pods to be ready.
2. Starts an owned PostgreSQL container and volume. An empty database is seeded
   with `my-app:0.1` as a *Security Risk* and `redis:6.2.3-alpine` as a
   *Compliance Issue*.
3. Starts the verified local Server/plugin bundle with `server-config.yaml`.
4. When Server is ready, starts the Pod relay against the private kubeconfig,
   context and namespace. Its first lines list the Pods it sent
   (`relay: ADDED pods <namespace>/my-app-1`); each later Pod change prints
   another line.

It never switches your global kubectl context. All Kubernetes helpers specify
the private kubeconfig, named context and namespace. Existing resources are
reused only after ownership checks, not because their names happen to match.

Wait for:

```text
High Risk Containers READY: both sources, both queries and the dashboard reaction are running; the relay is sending the namespace's Pods.
```

The runner prints this only after checking more than an open port: the
`runtime` endpoint reports this instance with `running: true`, and every
source, query and reaction reports `Running`. If the message does not appear,
read the Server log in Terminal 1; while Server is still starting,
`python3 scripts/demo.py graph` in Terminal 2 shows each component's status. A
missing Kubernetes tool, denied list/watch permission, unavailable Kubernetes
API or Pod image-pull failure stops the run with an error, and so does the
relay stopping.

The first image download can outlast the bounded 180-second Pod readiness wait.
Inspect it with `python3 scripts/demo.py kubectl get pods` and
`python3 scripts/demo.py kubectl describe pod my-app-1`. Resolve any image-pull
error; if downloading is simply slow, wait for both Pods to become Ready and
rerun `start-demo`. The helper checks ownership and reuses the same cluster and
Pods without resetting their images or the database.

### Startup and restart guarantees

**First start:** the database is seeded only when empty, and the two Pods are
created only when the owned namespace has no Pods. The PostgreSQL source's
bootstrap provider loads existing risks, and the relay sends the existing Pods
as soon as Server is ready. The `pod-containers` query publishes its inventory,
and `high-risk-containers` starts from that derived output plus the risk table
before maintaining live results.

**Normal restart:** Ctrl+C stops only Server. Run `start-demo` again, or use
`python3 scripts/demo.py start` when the cluster and database are already
running. Neither command resets risk rows or reapplies the original Pod image
tags. Query results are kept in memory, so at startup Server rebuilds them from
the current PostgreSQL rows and the Pods the relay sends again. `persistConfig: false` means configuration
changes made through the REST API are not saved; put lasting changes in
`server-config.yaml`, then restart.

**What reactions see across a restart:** reactions receive the changes that
happen while they run. Because the relay sends the Pods after Server starts,
every finding appears as a new result at each start: the optional webhook
reaction sends a detection message for `my-app-1` each time. Use the dashboard
for the current state; do not treat webhook messages as an audit log.

This tutorial keeps query indexes in memory rather than using the durable
storage from Getting Started (Step 8). An HTTP source keeps nothing it could
replay, so a durable query fed by it cannot resume; the relay sends the
current Pods at each start instead.

**Reset and cleanup are explicit:** `reset` changes only the tutorial's added
risk record and its two Pod images. `cleanup` deletes the owned cluster and
database container, preserving the database volume unless `--volumes` is passed.
After cleanup, a later start recreates the Pods at their original tags, while
retained database rows remain as you left them.

## Step 3 of 4: Open the Dashboard {#dashboard}

The `dashboard` reaction in `server-config.yaml` is an SSE reaction that reads
`high-risk-containers`. It serves the query's current rows at
`GET http://127.0.0.1:8381/snapshot/high-risk-containers` and streams every
later change at `GET http://127.0.0.1:8381/events`.

In **Terminal 3**, serve the dashboard page:

```bash
python3 scripts/demo.py dashboard
```

Open the address it prints (`http://127.0.0.1:3000/?sse=...`). The reaction
allows the page's origin through its `corsAllowedOrigins` setting. In the dev
container, VS Code forwards ports `3000` and `8381`.

The page shows the **high-risk-containers** table, headed with its row count:
Pod, namespace, container, image, reason and mitigation. On a fresh run there
is exactly one finding: **my-app-1**, running `my-app:0.1`, with reason
*Security Risk*. The risky Redis image has no matching Pod and does not appear.
Changes stream to the browser without refresh, and **Changes** lists the latest
ones.

## Step 4 of 4: Drive Change {#drive}

### Flag a new high risk image

In **Terminal 2**:

```bash
python3 scripts/demo.py add-risk
```

This executes the following operation against **this run's** PostgreSQL
container, with safely quoted SQL parameters:

```sql
INSERT INTO "RiskyImage" ("Id", "Image", "Reason", "Mitigation")
VALUES (101, 'ghcr.io/drasi-project/my-app:0.2', 'Critical Bug', 'Update to latest version')
ON CONFLICT ("Id") DO UPDATE SET
  "Image" = EXCLUDED."Image",
  "Reason" = EXCLUDED."Reason",
  "Mitigation" = EXCLUDED."Mitigation";
```

**my-app-2** appears with reason *Critical Bug* and the table has **2** rows.
PostgreSQL CDC drives the risk join; the Pod did not change and the inventory
query did not need another watch or a re-unwind. The helper accepts image,
reason and mitigation arguments if you want to try another risk.

### Upgrade a Pod to a safe image

```bash
python3 scripts/demo.py upgrade
```

This runs `kubectl set image pod/my-app-2 app=ghcr.io/drasi-project/my-app:0.3`
against the private kubeconfig/context/namespace and waits until the container
reports that image and is running and ready. The relay prints
`relay: MODIFIED pods <namespace>/my-app-2`, **my-app-2** leaves the findings
and the table returns to **1** row. The risk row still exists in PostgreSQL; it
no longer joins to this Pod's image.

The query reads the Pod's **configured container image** (`spec.containers`),
not an image digest attestation or a container-health test. The result may
change before the replacement container finishes starting. The helper waits
for the actual new container to become ready so a failed rollout is not
reported as a successful upgrade.

### Reset and repeat

```bash
python3 scripts/demo.py reset
```

This deletes risk row `101` and recreates any tutorial Pod whose image was
changed, from `k8s/my-app.yaml` (`my-app-1` on `:0.1`, `my-app-2` on `:0.2`).
It does not drop the risk table or the source's replication slot. The
dashboard returns to the single initial finding.

Recreating the Pod, rather than changing its image back in place, keeps the
reset fast when you repeat the exercise: each in-place image change restarts
the container, and Kubernetes waits longer before each further restart of the
same container (up to five minutes).

For direct Kubernetes inspection without touching your global context:

```bash
python3 scripts/demo.py kubectl get pods -o wide
```

## How It Works {#how}

### Two sources

`devops` is a PostgreSQL source (`drasi.source/postgres-changes`) with its paired
bootstrap provider. The quoted, PascalCase `"RiskyImage"` table and `"Image"`,
`"Reason"` and `"Mitigation"` columns match the labels and properties in the
query. `REPLICA IDENTITY FULL` supplies old values for deletes/updates; the
primary key preserves identity. The source creates and owns its replication
slot and keeps its position in the `durable` store, under its component ID.
`predictableComponentIds: true` on the instance in `server-config.yaml` gives
it the same ID at every start, so after a restart it resumes from that
position.

`k8s` is an HTTP source (`drasi.source/http`) on the loopback address.
The relay sends it one event per Pod change: `insert` when a Pod appears,
`update` when it changes and `delete` when it goes, each with a `Pod` node:

```json
{"operation": "insert", "element": {"type": "node", "id": "<namespace>/my-app-1",
 "labels": ["Pod"], "properties": {"name": "my-app-1", "namespace": "<namespace>",
 "phase": "Running", "containers": [{"name": "app", "image": "ghcr.io/drasi-project/my-app:0.1"}]}}}
```

The relay reads only the owned namespace, through the private kubeconfig
written by the runner, and passes on only these properties, not the whole
Kubernetes JSON document.

Server runs both sources, both queries and the reactions as connected
components of one graph, described by the instance's graph definition in
`server-config.yaml`. [Dashboard and graph inspection](#inspect) shows how to
see it.

### Normalize once, publish reusable container inventory

The `pod-containers` query attaches an unwind pipeline to its `k8s` input:

```yaml
pod-containers:
  kind: drasi.continuous-model/query
  inputs:
    - from: k8s
      config:
        pipeline: [extract-containers]
  config:
    middleware:
      - kind: unwind
        name: extract-containers
        config:
          Pod:
            - selector: $.containers[*]
              label: Container
              key: $.name
              relation: OWNS
    query: |
      MATCH (p:Pod)-[:OWNS]->(c:Container)
      RETURN p.name AS pod, p.namespace AS namespace,
             c.name AS container, c.image AS image
    result:
      label: ContainerImage
```

An input's `config` holds the query's settings for that one input; here,
`pipeline` names the middleware to run on what `k8s` sends.

Each nested container becomes a `Container` node, keyed by its name within the
Pod and connected to the Pod by an `OWNS` relation. `result.label:
ContainerImage` makes the query publish each result row as a `ContainerImage`
node, so another query can read the inventory the same way it reads nodes from
a source.

### Join the reusable output to risks

The downstream query consumes the inventory rather than subscribing to
Kubernetes again:

```yaml
high-risk-containers:
  kind: drasi.continuous-model/query
  inputs: [pod-containers, devops]
  config:
    joins:
      - id: HAS_IMAGE
        keys:
          - {label: ContainerImage, property: image}
          - {label: RiskyImage, property: Image}
    query: |
      MATCH (c:ContainerImage)-[:HAS_IMAGE]->(i:RiskyImage)
      RETURN c.pod AS pod, c.namespace AS namespace,
             c.container AS container, c.image AS image,
             i.Reason AS reason, i.Mitigation AS mitigation
    result:
      label: HighRiskContainer
```

The synthetic `HAS_IMAGE` join connects matching image strings across the two
systems. Inventory updates propagate through the derived graph output;
database changes update the same join from its other input. The dashboard and
Discord reactions both read `high-risk-containers`, so neither duplicates that
join. The downstream `MATCH (c:ContainerImage)` selects the label the inventory
query publishes.

### Dashboard and graph inspection {#inspect}

The `dashboard` SSE reaction reads the risk query. The page opens its event
stream, reads the query's snapshot, and then applies each change to the row
with the same `identity`, so the table always shows the current findings.

To see how the components are connected, run in Terminal 2:

```bash
python3 scripts/demo.py graph
```

```text
Graph high-risk-containers-server (revision 1)

Components:
  devops-bootstrap      bootstrap provider  -
  k8s                   source              Running
  devops                source              Running
  pod-containers        continuous query    Running
  high-risk-containers  continuous query    Running
  dashboard             reaction            Running

Connections:
  devops-bootstrap -> devops  (bootstrap)
  k8s -> pod-containers
  devops -> high-risk-containers
  pod-containers -> high-risk-containers
  high-risk-containers -> dashboard
```

`k8s` feeds only `pod-containers`. The risk query reads the inventory through a
query-to-query connection that carried the current inventory when it started
and carries every later change. With the optional webhook reaction enabled,
`discord-alerts` appears as a second reaction of `high-risk-containers`. The
helper reads the instance's definition for the connections and its runtime for
each component's status.

`requests.http` contains the instance API requests and the reaction's snapshot,
including:

```text
GET http://127.0.0.1:8380/api/v1/instances/high-risk-containers-server/runtime
GET http://127.0.0.1:8380/api/v1/instances/high-risk-containers-server/definition
GET http://127.0.0.1:8381/snapshot/high-risk-containers
```

`python3 scripts/demo.py check` repeats the readiness checks and prints what
they read. `python3 scripts/demo.py inspect` prints the instance's definition.
A successful HTTP response or `running: true` alone does not prove the data
pipeline is ready; check component states and the actual results too.

## Optional: Webhook Alerts {#discord}

The dashboard is useful for watching; the **HTTP reaction**
(`drasi.reaction/http`) can also post a message when a finding appears
or is resolved. It reacts to real query changes; nothing is sent on a timer.
Send the messages to a Discord channel, or to a small local receiver that
prints them and needs no account. With the local receiver you can also take the
receiver offline and watch how the reaction handles a delivery that fails.

### 1. Choose where messages go

**Discord:** open **Server Settings > Integrations > Webhooks > New Webhook**,
choose the channel and copy its URL. Treat that URL as a secret.

**Local receiver:** open a third terminal (Terminal 3) in
`tutorials/high-risk-containers/` and run:

```bash
python3 ../../scripts/webhook_receiver.py
```

```text
Listening on http://127.0.0.1:8390/ (Ctrl+C to stop)
```

Its webhook URL is `http://127.0.0.1:8390/`. Add `--port <number>` to use
another port. Like Discord, it answers each message with `204 No Content`.

### 2. Enable the reaction

The HTTP reaction plugin is already part of the locally built plugin bundle. Do
not add an OCI plugin reference or enable `autoInstallPlugins`.

In `server-config.yaml`, uncomment the `discord-alerts` block at the bottom,
keeping it aligned with the `dashboard` reaction in the definition's
`reactions`. It reads `high-risk-containers` and posts to `config.url`. Its
`outputTemplates.routes` are keyed by the input's name: `added` and `updated`
format `after.*`, and `deleted` formats `before.*`, into Discord's
`{"content": "..."}` body. The update template also handles changes to a risk's
reason or mitigation.

### 3. Restart Server with the webhook URL

Stop Server with Ctrl+C in Terminal 1, then set `DISCORD_WEBHOOK_URL` to your
Discord URL, or to `http://127.0.0.1:8390/` for the local receiver, and start
it again:

{{< tabpane persist="header" >}}
{{< tab header="bash / zsh" lang="bash" >}}
export DISCORD_WEBHOOK_URL="https://discord.com/api/webhooks/<id>/<token>"
# or, for the local receiver:
# export DISCORD_WEBHOOK_URL="http://127.0.0.1:8390/"
python3 scripts/demo.py start
{{< /tab >}}
{{< tab header="PowerShell" lang="powershell" >}}
$env:DISCORD_WEBHOOK_URL = "https://discord.com/api/webhooks/<id>/<token>"
# or, for the local receiver:
# $env:DISCORD_WEBHOOK_URL = "http://127.0.0.1:8390/"
python scripts/demo.py start
{{< /tab >}}
{{< /tabpane >}}

`url: ${env:DISCORD_WEBHOOK_URL}` reads the URL from the environment at each
start; it is not stored in the file. The database rows and Pod images remain
unchanged. `python3 scripts/demo.py graph` lists `discord-alerts` as a second
reaction of `high-risk-containers`. Because the relay sends the Pods after
Server starts, the reaction posts a detection message for `my-app-1` right
away.

### 4. Observe an alert and resolution

Reset first if you already completed Step 4. In Terminal 2:

```bash
python3 scripts/demo.py reset
python3 scripts/demo.py add-risk
python3 scripts/demo.py upgrade
```

Adding the risk makes **my-app-2** appear in the table and sends a detection
message; upgrading it to `:0.3` removes the finding and sends a resolution.
The local receiver prints both (the namespace is your run ID):

```text
[00:13:59] POST /
🚨 **High risk container detected**
• **Pod:** `my-app-2` (namespace `hrc-08b4dfe75ad7`)
• **Container:** `app`
• **Image:** `ghcr.io/drasi-project/my-app:0.2`
• **Reason:** Critical Bug
• **Mitigation:** Update to latest version

[00:14:01] POST /
✅ **High risk container resolved**
• **Pod:** `my-app-2`
• **Image:** `ghcr.io/drasi-project/my-app:0.2`
```

The same pattern works with other webhook endpoints by changing the URL and
templates.

### 5. Take the receiver offline {#5-take-the-receiver-offline}

This step needs the local receiver. In Terminal 2, run
`python3 scripts/demo.py reset`, then stop the receiver with Ctrl+C in
Terminal 3 and add the risk again:

```bash
python3 scripts/demo.py add-risk
```

**my-app-2** appears on the dashboard as before, but its message cannot be
delivered. Terminal 1 shows the graph retrying the same change, waiting longer
each time, up to about half a minute:

```text
WARN ... Reaction <id> delivery attempt 1 failed; retrying the same input in 142.85088ms: transient delivery failure: ...
WARN ... Reaction <id> delivery attempt 2 failed; retrying the same input in 330.394401ms: transient delivery failure: ...
WARN ... Reaction <id> delivery attempt 3 failed; retrying the same input in 677.152333ms: transient delivery failure: ...
```

The reaction's log keeps the same lines. Open this URL in a browser (use your
API port if you changed it), or read it with `curl -s`:

```text
http://127.0.0.1:8380/api/v1/instances/high-risk-containers-server/reactions/discord-alerts/logs?limit=3
```

Each entry is one failed attempt (`"level":"Warn"`, `"message":"Reaction ...
delivery attempt 3 failed; retrying the same input in ..."`). Retrying a
delivery is not a failure of the reaction: its status
(`.../reactions/discord-alerts/status`) stays `Running`, and so does the
dashboard reaction's. One failing destination does not stop the others.

Start the receiver again in Terminal 3
(`python3 ../../scripts/webhook_receiver.py`). At the next retry the receiver
prints the held detection message for **my-app-2**, and the reaction's log
shows no further failed attempts. Nothing else is needed: run
`python3 scripts/demo.py upgrade` and the resolution arrives as usual.

How the reaction handles failures:

- A delivery that cannot connect, or that gets a temporary error, is a
  transient failure: the graph keeps the change and retries the same input
  with a growing wait, and the reaction delivers later changes only after it.
- A response that says the message can never be accepted is a permanent
  failure. `onPermanentFailure` decides: `stall` (the default) records a
  failure on the reaction and stops that input; `skip` logs it and continues.

The held change is kept in memory. If Server stops before the receiver is back,
the message is lost: after a restart the reaction only sees the findings the
relay produces again.

## Clean Up {#cleanup}

Stop Server with Ctrl+C, then:

```bash
# Remove only this run's cluster and PostgreSQL container; retain database data.
python3 scripts/demo.py cleanup

# Also delete this run's database volume when you no longer need its data.
python3 scripts/demo.py cleanup --volumes
```

Cleanup verifies ownership labels and refuses to kill Server by process name or
delete unrelated clusters/volumes. It leaves build records and evidence in
`.runtime/`. If Server was forcibly killed and `server.lock` remains, verify
that the recorded process and its Server child are no longer running before
removing that one stale lock file.

## What You Learned {#summary}

- PostgreSQL CDC and a Kubernetes watch, relayed into an HTTP source, can maintain one live cross-system risk view.
- Unwind turns a nested container array into graph nodes; a query can publish a
  reusable, labeled inventory for downstream consumers.
- Synthetic joins connect that inventory to risk records without glue code.
- Results leave the graph only through reactions: the SSE and HTTP reactions
  share one maintained risk result set.
- When a webhook is unreachable, the graph keeps the change and retries it, and
  delivers the held messages in order once the endpoint is back.
- Graph inspection (`demo.py graph`, from the instance's definition and runtime)
  shows how components connect and their status, while explicit ownership and
  non-resetting startup keep the exercise safe to repeat.

### Check your local run

For a read-only comparison of both queries (read through the `dashboard`
reaction and a temporary SSE reaction for `pod-containers`) with actual
PostgreSQL rows and Kubernetes Pod specs:

```bash
python3 scripts/verify_demo.py
```

On an isolated run with no other writers, `--exercise` performs the add-risk,
risk-update, Pod-upgrade, reset and all-clear checks, then restores the original
inputs. It requires the two original Pods and only the two seeded risk rows:

```bash
python3 scripts/verify_demo.py --exercise --output .runtime/flow-evidence.json
python3 -m unittest discover -s scripts -p test_demo.py
```

These checks use real source data and the live reactions. They do not prove
external Discord delivery or exactly-once recovery.
