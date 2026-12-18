---
title: Sources
description: How Drasi connects to the systems you already run and brings in their changes.
section: explanation
weight: 20
related:
  - label: Plugin catalogue
    href: /0.10/reference/plugins/
  - label: Connect external systems (DrasiLib)
    href: /0.10/drasi-lib/tutorials/developer-guide/09-connect-external-systems/
  - label: Server configuration
    href: /0.10/drasi-server/reference/configuration/
---

Sources connect Drasi to your existing databases and software systems, so
Drasi can observe their changes as they happen. You don't need to build new
systems, or change the ones you have, to use Drasi.

A Source does three things:

- **Brings in changes.** It reads the change log or feed of the system it
  observes, or accepts changes sent to it, and passes each change to the
  components that subscribe to it.
- **Presents data as a graph.** It describes data as nodes and relationships,
  so queries work with data from different technologies in the same way.
- **Supports a starting point.** A new subscriber needs the data that already
  exists before it applies live changes. Supported Sources pair with a
  **Bootstrap Provider** that serves that starting state.

## How Sources work

When a Source starts, it:

1. Connects to the source system's change feed, such as PostgreSQL logical
   replication, the MySQL binary log, or SQL Server change data capture, or opens
   an endpoint that accepts changes or notifications, such as GitHub webhooks.
2. Translates each change into a graph change: the insertion, update, or
   deletion of a node or relationship.
3. Stamps each change with its position in the source system's change history,
   when the system has one, so a subscriber can resume from the right place.
4. Delivers the changes to every subscribed component.

A Source can feed many subscribers, and a Continuous Query can subscribe to many
Sources.

## Data as a graph

Continuous Queries work with a property graph: **nodes** and **relationships**
that carry labels and properties. For a relational database, each row becomes a
node labeled with its table name, and each column becomes a property. A query
that needs to relate rows from different tables, or different databases,
declares that relationship itself. See
[combining data from several sources](/0.10/concepts/continuous-queries/#combine-data-from-several-sources).

## Starting state and live changes

Before a Continuous Query can maintain its result, it needs the data that
already exists. A Bootstrap Provider serves that starting state, and the Source
supplies the changes that follow. A coordinated Bootstrap Provider hands over
from its snapshot to the live change feed without a gap, so the subscriber
neither misses a change nor applies one twice.

## Available Sources

| Source | What it observes | Kinds |
| --- | --- | --- |
| PostgreSQL | Row changes through logical replication | `drasi.source/postgres-changes`, `drasi.source/postgres-transactions` |
| MySQL | Row changes from the binary log | `drasi.source/mysql-changes`, `drasi.source/mysql-transactions`, and two related kinds |
| SQL Server | Row changes from change data capture tables | `drasi.source/mssql-changes` |
| SQLite | Writes to an embedded SQLite database | `drasi.source/sqlite-changes`, `drasi.source/sqlite-transactions`, `drasi.source/sqlite-replay-transactions` |
| GitHub | Repositories, issues, pull requests, reviews, checks, comments, workflow runs, releases, and milestones, kept current from signed webhook deliveries and the GitHub API | `drasi.source/github` |
| HTTP | Graph changes sent over HTTP, through event routes or webhook routes | `drasi.source/http` |
| gRPC | Graph changes sent over gRPC | `drasi.source/grpc` |
| OpenTelemetry | OTLP exports, projected into a live service graph | `drasi.source/otel` |
| Mock | Synthetic data on a timer, for tests and demonstrations | `drasi.source/mock` |

The [plugin catalogue](/0.10/reference/plugins/) describes every kind, its
configuration, and its delivery guarantees. The GitHub Source's
[domain model](/0.10/reference/components/github-common/domain-model/) lists
the labels and properties its graph uses.

A Source that needs credentials can take them from an Identity Provider. The
GitHub Source, for example, authenticates as a GitHub App through the
[GitHub App Identity Provider](/0.10/reference/components/identity-providers/github-app/),
so the Source never holds the App's private key. A DrasiLib application can also
publish changes from its own code with an
[application source](/0.10/reference/application-components/). Drasi for
Kubernetes has its own set of [Sources in version 0.9](/0.9/concepts/sources/).

## Sources feed more than queries

Any component can subscribe to a Source. A Reaction can read a Source directly,
for example to forward every row change to a web service without a query, and
other Continuous Models can process a Source's changes.

## Source lifecycle

Sources are long-running components. They deliver changes from the moment they
start until they are stopped or removed. When a Source fails, the failure is
classified. A transient failure, such as a lost connection, can be retried. A
failure that invalidates retained state, such as a changed source schema or a
change position that the source system has already discarded, requires an
explicit reset.

Whether processing resumes exactly where it stopped after a restart depends on
the Source, the State Store, and the subscriber. See
[State and recovery](/0.10/concepts/state-and-recovery/).

## Configure Sources

- **DrasiLib:** add Sources in Rust or in a graph definition. See
  [Connect external systems](/0.10/drasi-lib/tutorials/developer-guide/09-connect-external-systems/).
- **Drasi Server:** declare Sources in the
  [Server configuration](/0.10/drasi-server/reference/configuration/). The
  [tutorials](/0.10/drasi-server/tutorials/) use PostgreSQL, MySQL, HTTP, and
  OpenTelemetry Sources.
- **Drasi for Kubernetes:** see
  [Configure Sources](/0.9/drasi-kubernetes/how-to-guides/configure-sources/)
  in version 0.9.
- **Your own Source:** see
  [Write a source plugin](/0.10/drasi-lib/tutorials/developer-guide/20-write-a-source-plugin/).
