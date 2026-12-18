# Drasi Trading Demo

Build a live stock dashboard that joins simulated market prices with a PostgreSQL
watchlist and portfolio. Continuous queries maintain the watchlist, positions,
portfolio totals, sector summaries, market movers and order alerts; the browser
receives changes over one Server-Sent Events (SSE) connection instead of polling
the database.

**This is a simulation, not a brokerage integration.** All prices, holdings and
orders belong to a disposable local demo. No real accounts, transactions or
external market-data subscriptions are used.

## The application you will run

This tutorial runs the Trading application in the sibling
`drasi-server/examples/trading` folder, built against the sibling `drasi-core`
checkout. Application paths in this guide, such as `app/...`, `database/...`
and `mock-generator/...`, are relative to that folder.

Drasi Server is built from source for this tutorial. Follow
[Getting Drasi Server](../../README.md#getting-drasi-server) to install the
prerequisites and clone the three repositories side by side on the matching
branch, which gives this layout:

```text
workspace/
  drasi-core/
  drasi-server/
    dev-tools/react/
    examples/trading/
  learning-drasi-server/
    scripts/local_build.py
    tutorials/trading/       # run this guide's commands here
```

You will learn how one source can initialize and feed many queries, how an
application adds its own queries and reaction to a Server instance's graph
definition, how to inspect that graph, and how a query can build on another
query's results instead of repeating its joins.

## 1. Build the matching local application

Besides the prerequisites in
[Getting Drasi Server](../../README.md#getting-drasi-server), you need a
running **Podman** machine and Node.js 22 or 24.

From `learning-drasi-server/tutorials/trading`:

```bash
python3 scripts/demo.py build
```

The build uses `scripts/local_build.py` to build the local Server and each of
these plugins from the local Core checkout:

| Package | Role |
| --- | --- |
| `drasi-continuous-model-query` | Runs the continuous queries |
| `drasi-source-postgres` | Streams PostgreSQL changes to the queries |
| `drasi-bootstrap-provider-postgres` | Reads current PostgreSQL rows for each query's initial results |
| `drasi-source-http` | Receives simulated price updates over HTTP |
| `drasi-bootstrap-provider-http` | Loads the initial prices from the Trading API |
| `drasi-reaction-sse` | Streams query result changes to the browser |

The helper copies the plugins into a private folder under `.runtime/builds/`,
records their hashes and the checkout revisions, and refuses to start with
missing or changed files. Rebuild after editing either checkout.

The build also compiles the `@drasi/react` package in
`drasi-server/dev-tools/react` and type-checks the app. Server starts the
`trading-server` instance with only its sources, from
`server/trading-sources-only.yaml`. The app declares its eleven queries in
`app/src/services/queries.ts` and its SSE reaction in `app/src/drasi/config.ts`,
and merges them into the instance's graph definition when a run starts.

If a command reports missing Node or Python dependencies, install them for the
Server example, then rerun the build:

```bash
npm --prefix ../../../drasi-server/dev-tools/react ci --ignore-scripts
npm --prefix ../../../drasi-server/examples/trading/app ci --ignore-scripts
python3 -m venv .runtime/venv
.runtime/venv/bin/python -m pip install \
  -r ../../../drasi-server/examples/trading/mock-generator/requirements.txt
```

If you created that environment, use `.runtime/venv/bin/python` instead of
`python3` for the commands below. When Cargo's dependencies are already cached,
`CARGO_NET_OFFLINE=true` keeps it offline; `CARGO_BUILD_JOBS=1` limits parallel
compilation on small machines.

## 2. Start the full dashboard

```bash
python3 scripts/demo.py run
```

The launcher starts a fresh PostgreSQL container loaded with the example's
`database/init.sql`: **50 stocks, eight portfolio positions**, watchlist
entries and the order tables, plus the publications and replication slots the
PostgreSQL sources use. It then starts the Trading API, the local Server with
the instance's sources, the app's setup step (which merges the eleven queries
and the SSE reaction into the instance's definition), the dashboard's Vite
development server and the simulated price generator:

```text
Ready: fresh PostgreSQL
Ready: Trading API
Ready: trading-server running
Ready: Trading queries and SSE reaction running
Ready: Trading dashboard

Dashboard: http://127.0.0.1:52892
Run directory: .../tutorials/trading/.runtime/run-91ave95d
Ctrl+C stops only this run and removes its disposable database. Logs are retained.
```

Every service uses a new loopback-only port, so your URLs and run directory
differ. Open the printed **Dashboard** URL and note the **Run directory**: its
`endpoints.json` lists the actual Server, price source, SSE, API and dashboard
URLs, and each service's log is next to it.

Prices start changing once all eleven queries are `Running`: the price
generator sends one price for each of the 50 stocks, then updates three to
eight random symbols every one to three seconds. The run directory's
`prices.log` lists each update it sends.

The launcher creates no persistent database volume and never reuses another
run's resources; `.runtime/server.lock` prevents a second run from starting
while one is active. **Ctrl+C stops only this run and removes its disposable
database; logs remain.** Use this launcher instead of the example's own
`start-demo.sh` and `stop-demo.sh`, which use fixed container names and ports.

### What to observe

| Dashboard area | Continuous query | Expected behavior |
| --- | --- | --- |
| Watchlist | `watchlist-query` | Joins selected symbols to company names and changing prices |
| Portfolio | `portfolio-query` | Revalues each position as price or quantity changes |
| Portfolio totals | `portfolio-summary-query` | Maintains one current value/cost/profit summary |
| Sector performance | `sector-performance-query` | Updates counts, volume and price aggregates |
| Gainers / losers | `top-gainers-query`, `top-losers-query` | Rows enter or leave when prices cross previous close |
| High volume | `high-volume-query` | Includes prices with volume over 10,000,000 |
| Ticker | `price-ticker-query` | Streams the 50 simulated symbols |
| Orders / timed alerts | `active-orders-query`, `stale-orders-query`, `expiring-orders-query` | Joins demo orders to prices and evaluates time conditions |

Before editing the simulated portfolio, check the initial results in another
terminal:

```bash
python3 scripts/demo.py verify .runtime/run-REPLACE-WITH-YOUR-RUN
```

```text
All eleven queries running; full initial snapshots saved to .../.runtime/run-91ave95d/snapshots.json
```

This checks that `trading-server` is running, that all eleven queries and the
`sse-stream` reaction are `Running`, and that the query results contain all 50
prices, the eight positions and a single portfolio summary row. It reads the
results the way the dashboard does, from the reaction's snapshot of each query,
and saves them to the run's `snapshots.json`. A healthy HTTP endpoint alone
does not prove readiness.

## 3. Cause a database change and watch it arrive

In **Watchlist**, add a stock not already listed. Its name and latest price
should appear without refreshing the browser. Remove the same watchlist entry
and observe its row disappear.

In **Portfolio**, edit one existing demo position's quantity. Its value, cost
basis and profit/loss change, and the summary updates from the query results.
At the seed prices (as in a `--no-prices` run), changing Apple (AAPL) from 100
to 110 shares raises that position's value from 17,550 to 19,305 and the
portfolio's total value from 119,862 to 121,617. Restore the original quantity
afterward. These controls write to the isolated Trading API and database; the
UI update comes back through PostgreSQL change data capture (CDC) and SSE, not
an optimistic replacement of the query result.

Reload the page. The app reads each query's current results again, so it shows
current holdings and totals rather than accumulated history, and it connects to
the queries and reaction already in the definition instead of adding another
copy.
Connection and request errors stay visible; **Retry connection** only retries
the connection.

The Orders panels use the simulated order workflow. `drasi.trueFor` evaluates
stale and expiry conditions as time passes. A query alert does not update an
order's status or execute a trade; the simulated order API owns those actions.
Nothing in this tutorial authorizes real trading.

## 4. Follow one price through the graph

List the instance's components and how they are connected:

```bash
python3 scripts/demo.py graph .runtime/run-REPLACE-WITH-YOUR-RUN
```

```text
Graph trading-server (revision 2)

Components:
  postgres-broker-bootstrap  bootstrap provider  -
  postgres-stocks-bootstrap  bootstrap provider  -
  price-feed-bootstrap       bootstrap provider  -
  postgres-broker            source              Running
  postgres-stocks            source              Running
  price-feed                 source              Running
  active-orders-query        continuous query    Running
  ...
  watchlist-query            continuous query    Running
  sse-stream                 reaction            Running

Connections:
  postgres-broker-bootstrap -> postgres-broker  (bootstrap)
  postgres-stocks-bootstrap -> postgres-stocks  (bootstrap)
  price-feed-bootstrap -> price-feed  (bootstrap)
  postgres-broker -> active-orders-query
  ...
  postgres-stocks -> portfolio-query
  ...
  price-feed -> portfolio-query
  ...
  active-orders-query -> sse-stream
  ...
```

The command reads the instance's definition
(`GET /api/v1/instances/trading-server/definition`) for the connections and its
runtime (`GET .../runtime`) for each component's status; `...` marks lines left
out here. Revision 2 is the definition after the app's merge; revision 1 held
only the sources. Follow `price-feed` to see where one price goes:

```mermaid
flowchart LR
    PG[(PostgreSQL)] --> Stocks[postgres-stocks]
    PG --> Broker[postgres-broker]
    PG -. current rows .-> StocksBoot[postgres-stocks-bootstrap]
    PG -. current rows .-> BrokerBoot[postgres-broker-bootstrap]
    API[Trading API initial prices] -. seed .-> PriceBoot[price-feed-bootstrap]
    StocksBoot -. bootstrap .-> Stocks
    BrokerBoot -. bootstrap .-> Broker
    PriceBoot -. bootstrap .-> HTTP[price-feed]
    Prices[Price updates] --> HTTP
    Stocks --> Queries[Eleven queries]
    Broker --> Queries
    HTTP --> Queries
    Queries --> SSE[sse-stream]
    SSE -. snapshots, then changes .-> UI[React dashboard]
    Queries --> Screener[Exercise: downstream alert queries]
```

**Shared sources.** `postgres-stocks` reads the `stocks`, `portfolio` and
`watchlist` tables and feeds seven queries; `postgres-broker` reads
`limit_orders` and feeds the three order queries. Each reads one replication
slot that the database setup created (`slotOwnership: external`), whatever
the number of queries. You do not need a separate PostgreSQL source for each
panel. `price-feed` receives price updates over HTTP and feeds the nine
queries that use prices.

**Initial results.** Each source has its own bootstrap provider. The
PostgreSQL providers read the current rows; `price-feed-bootstrap` loads the
price seed from the Trading API's `/api/initial-prices`. A query that starts
receives the current data of each of its sources before their later changes.
A query that joins PostgreSQL rows with prices, such as `portfolio-query`,
receives the current data of both sources, because the database alone cannot
fill in a join that also needs prices.

**Outputs.** Query results leave the graph only through reactions. Every query
feeds `sse-stream`, the app's SSE reaction. For each query the dashboard reads
the reaction's snapshot (`GET <sse>/snapshot/<query>`: the current rows, each
as an `ADD` with the row in `after`), then applies the changes from its
`/events` stream. Each event names its query in `output.alias` and carries a
`sequence` number and `changes`, each with an `operation` (`ADD`, `REPLACE`,
`PATCH` or `DELETE`), the row's `identity`, and `before` and `after` where the
change has them.

The app merges all eleven queries before prices start, and the price
generator waits until they are all `Running`, so no query misses an update.
The HTTP source cannot replay updates it has already accepted, and query state
is kept in memory, so every run starts from a fresh database and fresh query
state.

### Current query declarations

`app/src/services/queries.ts` declares each query. For example:

```typescript
{
  id: 'portfolio-query',
  inputs: ['postgres-stocks', 'price-feed'],
  joins: [OWNS_STOCK, HAS_PRICE],
  // query: the existing portfolio projection
}
```

`inputs` lists the upstream sources or queries by name (`'price-feed'`).
`app/src/drasi/config.ts` turns each declaration into a `drasi.continuous-model/query`
entry of the instance's definition, and the app merges those entries and the
`sse-stream` reaction with `PUT /api/v1/instances/trading-server/definition?mode=merge`.
A query's `result.label` sets the label of the nodes it publishes for
downstream queries; the Trading queries keep the default label, `Result`.

Synthetic joins connect data from different sources without foreign keys:
`HAS_PRICE` joins stock and price nodes on `symbol`, `OWNS_STOCK` joins
positions to stocks, and `ON_WATCHLIST` joins selected symbols to stocks.
Sorting and row limits stay in the UI; continuous queries do not support
`ORDER BY` or `LIMIT`.

## 5. Reuse a query result instead of repeating its work

For a repeatable exercise, stop your run with Ctrl+C and start a fresh one
without random price updates:

```bash
python3 scripts/demo.py run --no-prices
```

Initial data still comes from the PostgreSQL and Trading API bootstrap
providers. Open the printed dashboard. In another terminal, use the new run
directory:

```bash
export TRADING_RUN="$PWD/.runtime/run-REPLACE-WITH-YOUR-RUN"
python3 scripts/exercise.py "$TRADING_RUN"
```

The exercise adds this query with
`POST /api/v1/instances/trading-server/continuous-models`:

```json
{
  "name": "tutorial-price-alerts",
  "kind": "drasi.continuous-model/query",
  "inputs": ["price-ticker-query"],
  "config": {
    "query": "MATCH (p:Result) WHERE p.price > 200 RETURN p.symbol AS symbol, p.price AS price",
    "result": {"label": "PriceAlert"}
  }
}
```

Its input is **the ticker query**, not another HTTP or PostgreSQL source. The
new query's first results must already include the qualifying stocks, before
any new price arrives. A second query, `tutorial-price-alert-count`, reads the
`PriceAlert` nodes this query publishes and counts them, which shows the
`result.label` setting at work. The exercise reads both queries' results
through its own SSE reaction, `tutorial-exercise-stream`.

The exercise temporarily adds AAPL to the watchlist through the Trading API if
it is not already listed, then sends AAPL above the threshold and below it to
the HTTP price source. Watch the ticker, watchlist, portfolio value and market
movers change in the same dashboard. It checks that AAPL enters and leaves the
alert results and that the count changes in both directions, then restores
AAPL's seed price:

```text
Ready: temporary AAPL watchlist entry through real PostgreSQL CDC
Ready: tutorial-price-alerts
Ready: tutorial-price-alert-count
Ready: tutorial-exercise-stream
Ready: downstream snapshot without new price events
Ready: AAPL 210.0: original dashboard calculations plus both downstream queries
Observe the dashboard price, positions and market movers.
Ready: AAPL 170.0: original dashboard calculations plus both downstream queries
Observe the dashboard price, positions and market movers.
Ready: restored AAPL seed price
Ready: original watchlist restored through CDC
Snapshot/live chaining verified; seed restored and exercise queries removed: .../chaining.json
```

The exercise reaction, the two exercise queries and any watchlist entry it
added are removed afterward; the app's eleven queries are unchanged. The results it observed
are saved in the run directory's `chaining.json`.

The exercise queries read only the ticker query's results, so neither
PostgreSQL source gains a query. To add a query to the app's own set, change
`app/src/services/queries.ts`, run `demo.py build` to type-check it, and start a
fresh run.

## React integration and source map

The dashboard uses the local `@drasi/react` package. `DrasiClient` is given
the instance, the eleven query names and the SSE reaction. Each hook reads its
query's current rows from the reaction's snapshot and then applies live
changes from the SSE stream; after a reconnect it reads the snapshot again,
with a bounded number of retries. The app's `TradingProvider` merges its
queries and reaction into the instance's definition only when connecting fails
because a Trading query or the SSE reaction is missing, stopped or still
starting; it then connects once more. Before it writes, it checks every
existing Trading entry and refuses to replace one that differs from its own.

All application paths below are relative to `drasi-server/examples/trading`:

| File | Responsibility |
| --- | --- |
| `server/trading-sources-only.yaml` | Server configuration: the instance with its sources and bootstrap providers |
| `app/src/services/queries.ts` | Eleven original projections and synthetic joins |
| `app/src/drasi/config.ts` | The query entries and the SSE reaction the app merges into the definition |
| `app/src/drasi/TradingProvider.tsx` | Connects the dashboard; merges the components when they are missing |
| `app/src/drasi/ensureTradingResources.ts` | Checks and merges the complete set of components |
| `app/scripts/qualify-setup.ts` | The launcher's setup step: the same merge, before the dashboard opens |
| `app/src/services/TradingApi.ts` | Isolated simulated watchlist/portfolio/order API |
| `mock-generator/trading_api.py` | Demo API and initial price endpoint |
| `mock-generator/simple_price_generator.py` | Gated simulated price updates |

## Troubleshooting and qualification

**Missing or changed local build:** stop the tutorial and rebuild. The local
`--skip-verification` flag applies only to the hashed local build; do not use it
for downloaded plugins.

**Source or initialization error:** read the run's `server.log` and
`trading-api.log`, and run `python3 scripts/demo.py graph <run directory>` to
see which component failed or is waiting. Do not reset an existing replication slot or work around a failed
input.

**Startup lock:** confirm the recorded owner process is gone before removing
this tutorial's stale `.runtime/server.lock`. Never stop processes by name or
another run's containers.

**Browser connection:** use the newly printed URL and inspect its EventSource
connection; an older dashboard can target a different run. The page must be
opened at the printed address: the SSE reaction allows only that origin.

For a broader automated check, the Server repository has
`examples/postgres/qualify-trading.py`. Give it the local build's Server
(`--server`) and plugin directory (`--plugins`), a new evidence directory
(`--evidence`), and a Python interpreter with the Trading API requirements. It uses an isolated Podman
database, the app's setup step, joined snapshots, live database and price
changes, rollback handling and the real SSE stream, with a smaller dataset than
the 50-stock tutorial.

See [Contributing and exercises](CONTRIBUTING.md) for scoped follow-on work.

## License

Copyright 2025 The Drasi Authors. Licensed under the Apache License, Version 2.0.
