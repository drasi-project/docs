# Learning Drasi Server

Hands-on tutorials for [Drasi Server](https://github.com/drasi-project/drasi-server).

## Tutorials

| Tutorial | Scenario |
| --- | --- |
| [Getting started](tutorials/getting-started) | PostgreSQL messages, continuous queries, joins, inactivity, Log/SSE reactions, graph inspection and durable query state |
| [Building Comfort](tutorials/building-comfort) | Shared room, floor and building calculations with live comfort alerts and a dashboard |
| [Curbside Pickup](tutorials/curbside-pickup) | Correlate orders and arriving vehicles, show pickup readiness and delays |
| [High-risk Containers](tutorials/high-risk-containers) | Join running Kubernetes container images to a risk catalogue and react to risk changes |
| [OTel Observability](tutorials/otel-observability) | Correlate Kubernetes rollouts, OpenTelemetry health and PostgreSQL SLO policy |
| [Trading](tutorials/trading) | Run the local Server trading application with prices, portfolio views and chained calculations |
| [SSE CLI](tutorials/sse-cli) | Watch a running query's current rows and changes through a temporary SSE reaction, or observe an existing SSE endpoint |

Follow the README in each tutorial for its exact build, run and exercise
sequence. Every tutorial starts from the same local Drasi Server build,
described in [Getting Drasi Server](#getting-drasi-server).

<!-- temporary: source-build -->
<a id="getting-drasi-server"></a>

## Getting Drasi Server

> [!IMPORTANT]
> **Temporary: build Drasi Server from source.** Drasi Server and its plugins
> will be published as downloadable binaries and crates. Until then, download
> the source of Drasi Server, Drasi Core and these tutorials, and build the
> Server and the plugins each tutorial uses on your own machine, as below.
> This section will be replaced when the published binaries are available.

**1. Install the prerequisites.**

- Git, and the Rust toolchain **1.95.0** through
  [rustup](https://rustup.rs/) (`rustup toolchain install 1.95.0`; Drasi
  Server's `rust-toolchain.toml` names it).
- The native build dependencies: a C/C++ compiler, `pkg-config`, CMake,
  Clang/libclang, OpenSSL, jq with oniguruma, and `protoc`.
  - Debian or Ubuntu: `sudo apt-get install build-essential pkg-config cmake clang libclang-dev libssl-dev libjq-dev libonig-dev protobuf-compiler`
  - macOS (Homebrew): `brew install cmake pkgconf jq oniguruma openssl protobuf`,
    then `export JQ_LIB_DIR="$(brew --prefix)/lib"` before building.
  - Windows: use WSL2 with the Debian or Ubuntu packages.
- Python **3.11** or newer; every tutorial's helper is a Python script.
- **Podman** for the tutorials' databases and services (start the Podman
  machine first on macOS and Windows). Curbside Pickup also needs a Compose
  provider for Podman; High Risk Containers and OTel Observability also need
  `kubectl` and `k3d`.
- **Node.js** with npm for the web applications: 22 or 24 for Trading, 18 or
  newer for the Curbside Pickup console and this documentation site.

The first build compiles Drasi Server and several plugins and can take a long
time and several gigabytes of disk space.

**2. Clone the three repositories side by side, on the matching branch.**

```bash
mkdir drasi && cd drasi
for repository in drasi-core drasi-server learning-drasi-server; do
  git clone --branch agentofreality-parallel-computation-graph-recovery \
    "https://github.com/drasi-project/$repository.git"
done
```

```text
drasi/
  drasi-core/
  drasi-server/
  learning-drasi-server/
```

Drasi Server builds against the sibling `drasi-core/` checkout (its
`drasi-lib` dependency is the path `../drasi-core/lib`), and the tutorials
expect the Server and plugins of that same branch, so check out the same
branch in all three. If you already have the checkouts, run
`git checkout agentofreality-parallel-computation-graph-recovery` in each.

**3. Build with the tutorial's helper.** Each tutorial's own setup step runs
its build command from its folder, for example:

```bash
cd learning-drasi-server/tutorials/getting-started
python3 scripts/demo.py build
```

The helpers share [`scripts/local_build.py`](scripts/local_build.py). It runs
`cargo build --locked` for the `drasi-server` binary in `../drasi-server`, then
for each Core plugin package the tutorial needs (with the `dynamic-plugin`
feature) in `../drasi-core`, copies the Server and those plugins into a private,
content-addressed bundle under the tutorial's `.runtime/` folder, and records
their hashes and the source revisions in `build.json`. Every start verifies
that bundle and starts Server with `--plugins-dir` pointing at it and
`--skip-verification`, because the locally built plugins are not signed.
Cargo writes to `../drasi-server/target` unless you set `CARGO_TARGET_DIR`;
builds that share a target run one at a time. Rebuild after you change
`drasi-core` or `drasi-server`.

Every tutorial's plugin set includes `drasi-continuous-model-query`, the plugin that
runs Continuous Queries (`drasi.continuous-model/query`), built with its standard
middleware and JQ support. The [SSE CLI](tutorials/sse-cli) has its own build
helper, `tutorials/sse-cli/scripts/build.py`.

The helpers never clone repositories or switch branches. Tutorial folders are
not standalone: keep the repository-level `scripts/` and the sibling
checkouts.
<!-- /temporary: source-build -->

## How the tutorials are built

Each tutorial's `server-config.yaml` holds one graph definition per instance:
its sources, bootstrap providers, continuous models (the tutorials' Continuous
Queries), reactions and stores, and how they connect. Query results leave
Drasi only through reactions, so the tutorials read them through Log and SSE
reactions.

Kinds use `<publisher>.<role>/<name>`, for example `drasi.source/postgres-changes`,
`drasi.bootstrap-provider/postgres-coordinated-changes`,
`drasi.continuous-model/query` and `drasi.reaction/sse`. Define named stores in
`stateStores`, bind a component with `stateStore: durable`, and set role defaults
under `defaults.stateStore`. These graph fields do not rename database volumes
or Kubernetes storage settings.

Runtime/status responses identify components with `role` and `kind`. A query
has `role: continuousModel` and `continuousQuery: true`; other continuous models
do not become queries just because they share that role. Metrics use
`component_role` and the full kind string in `component_kind`.

Shared helpers in [`scripts/`](scripts):

- [`graph_view.py`](scripts/graph_view.py) prints the components and
  connections of a running instance from its definition
  (`GET /api/v1/instances/<instance>/definition`) and each component's status
  from its runtime (`GET .../runtime`); tutorial helpers use it for their
  `graph` commands.
- [`viewer/`](scripts/viewer) is a small generic dashboard page that shows the
  live rows of an SSE reaction's inputs; [`live_viewer.py`](scripts/live_viewer.py)
  serves it for the tutorials' `dashboard` commands.
- [`k8s_relay.py`](scripts/k8s_relay.py) watches Kubernetes Pods or
  Deployments with `kubectl` and sends each change to an HTTP source through
  Server's push route. High Risk Containers and OTel Observability use this
  explicit HTTP relay rather than the separate Kubernetes source plugin.
- [`webhook_receiver.py`](scripts/webhook_receiver.py) is a local stand-in for
  a Discord webhook: it prints each message an HTTP reaction posts, for the
  optional webhook steps in High Risk Containers and OTel Observability.

Test the shared helpers with:

```bash
# From learning-drasi-server/
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s scripts -p 'test_*.py'
node --test scripts/test_viewer.cjs
```

Tutorials use Podman for local infrastructure. Kubernetes scenarios also need
the documented `kubectl` and `k3d` tools; a dev container is not proof that its
container engine or Kubernetes prerequisites work on every host.

## Run in a Dev Container

From the repository root:

1. Open in VS Code.
2. Run Reopen in Container.
3. When prompted, choose a configuration:
	- **Drasi Server - Getting Started Tutorial**
	- **Drasi Server - Building Comfort Tutorial**
	- **Drasi Server - Curbside Pickup Tutorial**
	- **Drasi Server - High Risk Containers Tutorial**
	- **Drasi Server - OTel Observability Tutorial**
4. Follow the README in the matching tutorial folder.

Each configuration mounts the parent directory of `learning-drasi-server`, so
clone the three repositories side by side first, as in
[Getting Drasi Server](#getting-drasi-server). A Codespace containing only
`learning-drasi-server` does not have the Server and Core sources.

## Documentation Site

The tutorials also render as a [Docsy](https://www.docsy.dev/)/[Hugo](https://gohugo.io/)
documentation site. Site-published tutorials are authored in
`tutorials/<name>/_index.md` and mounted into the Hugo content tree; their sibling
`README.md` files are generated. Trading and SSE CLI have standalone README
entry points rather than generated `_index.md` pages.

### Prerequisites

- [Hugo Extended](https://gohugo.io/installation/) `0.169.0` or newer
- [Go](https://go.dev/dl/) `1.24.5` or newer (for Hugo Modules)
- [Node.js](https://nodejs.org/) `18` or newer with npm (for the PostCSS pipeline)

### Build

```bash
# 1. Install the PostCSS dependencies used by Docsy's SCSS pipeline
npm install

# 2. Build the static site into ./public
hugo --gc --minify
```

### Preview locally

```bash
hugo server
```

Then open <http://localhost:1313>.

The content mounts exclude tutorial runtime directories, local environment
files and application dependencies. Node's permission model remains enabled;
PostCSS can read the package manifests plus Hugo's automatically allowed assets
and installed modules, not the entire checkout or unrelated virtualenv targets.

> Hugo writes the `public/webfonts/*` files as read-only, which can make a later
> rebuild fail with a "permission denied" error. If that happens, remove the
> generated output before rebuilding: `rm -rf public resources`.

### Regenerate the GitHub READMEs

After editing any `tutorials/<name>/_index.md`, regenerate the plain-Markdown
`README.md` files so they match:

```bash
python3 scripts/render-tutorials.py          # write README.md files
python3 scripts/render-tutorials.py --check   # fail if any are stale (CI check)
```

## Isolated Runtime Evaluation

Use each tutorial's helper and verification commands. They own their
scenario-specific database, service and Kubernetes setup.

For an independent check, select an unused run name, private state directory and
free loopback ports using the tutorial's documented options. Preserve existing
user data. Do not reuse a cluster by name alone or switch the global Kubernetes
context. Stop only the processes you started and use ownership-checked cleanup;
deleting volumes must be an explicit choice.

Readiness must identify the correct instance and required components, not
merely a healthy HTTP listener. Retain
the exact build record and runtime evidence, then exercise the actual scenario:
database changes, query results, timer behavior, browser updates and restart
where documented. Infrastructure setup or a successful build alone does not
establish that a tutorial passed.

Signature verification is bypassed only for the locally built, hash-checked
development bundle. This is not a recommendation to disable verification for
downloaded plugins. Report unavailable services, untested platforms and
unexercised failure modes explicitly.

## Project Links

- [Drasi Server](https://github.com/drasi-project/drasi-server)
- [Drasi Documentation](https://drasi.io/)
- [Org contributing guide](https://github.com/drasi-project/.github/blob/main/CONTRIBUTING.md)
- [Code of Conduct](https://github.com/drasi-project/.github/blob/main/CODE_OF_CONDUCT.md)

## License

[Apache License 2.0](LICENSE)
