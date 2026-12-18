---
title: Reactions
description: Act automatically when the results you care about change.
section: explanation
weight: 50
related:
  - label: Reaction input reference
    href: /0.10/reference/components/reactions/reaction-input/
  - label: Plugin catalogue
    href: /0.10/reference/plugins/
  - label: Write a reaction plugin
    href: /0.10/drasi-lib/tutorials/developer-guide/21-write-a-reaction-plugin/
---

Reactions act on change. When a Continuous Query's result changes, the
Reactions that subscribe to it receive a precise description of what changed
and take action: call a web service, update a live user interface, run a
database procedure, or write a log.

## How Reactions work

A Reaction subscribes to one or more components, usually Continuous Queries,
and receives each change to their output. For a query, each change says that a
result row was:

- **added:** a new row now matches the query;
- **updated:** a row still matches, but its values changed. The Reaction
  receives the complete new row, and the previous values when they are
  available;
- **removed:** a row no longer matches.

Changes caused by the same source change arrive together, so a Reaction can
apply them as a unit.

Sources, queries, and other Continuous Models all publish the same kind of
graph change. The same Reaction, with the same configuration, can therefore
read any of them. A Reaction can read a Source directly, for example to forward
every row change to a web service without a query.

## Available Reactions

| Reaction | What it does | Kinds |
| --- | --- | --- |
| HTTP | Sends each change, or each batch, as an HTTP request shaped by optional templates | `drasi.reaction/http`, `drasi.reaction/http-delivery` |
| gRPC | Sends ordered, typed changes to a gRPC receiver | `drasi.reaction/grpc`, `drasi.reaction/grpc-delivery` |
| Server-Sent Events | Streams changes to browsers, and serves a snapshot of the current results | `drasi.reaction/sse` |
| Stored procedure | Calls PostgreSQL, MySQL, or SQL Server procedures for added, updated, and removed results | `drasi.reaction/postgres-storedproc`, `drasi.reaction/mysql-storedproc`, `drasi.reaction/mssql-storedproc` |
| Log | Writes each change as a line, from a template or as JSON | `drasi.reaction/log` |
| Profiler | Reports processing-latency statistics | `drasi.reaction/profiler` |

The [plugin catalogue](/0.10/reference/plugins/) describes every kind and its
configuration. Drasi for Kubernetes has its own set of
[Reactions in version 0.9](/0.9/concepts/reactions/).

## Delivery guarantees

What "delivered" means depends on the Reaction. Most Reactions mark a change as
handled when its destination accepts it, and the graph retries failures that
can be retried. **Delivery Reactions**, such as the stored-procedure Reactions
and the HTTP and gRPC delivery variants, can have the runtime track each
operation, so that after a restart delivery resumes at the first unfinished one.

An external effect happens exactly once only if the destination can recognize a
repeated request. A durable State Store alone doesn't guarantee it. See
[State and recovery](/0.10/concepts/state-and-recovery/) and the delivery
guarantees of each kind in the [plugin catalogue](/0.10/reference/plugins/).

## Reaction lifecycle

Reactions are long-running components. They process every change from the
components they read until they are stopped or removed. When a Reaction stops,
the queries it reads keep running and can serve other Reactions.

## Configure Reactions

- **DrasiLib:** see
  [Connect external systems](/0.10/drasi-lib/tutorials/developer-guide/09-connect-external-systems/)
  in the developer guide.
- **Drasi Server:** declare Reactions in the
  [Server configuration](/0.10/drasi-server/reference/configuration/). The
  [tutorials](/0.10/drasi-server/tutorials/) use the SSE and HTTP Reactions.
- **Drasi for Kubernetes:** see
  [Configure Reactions](/0.9/drasi-kubernetes/how-to-guides/configure-reactions/)
  in version 0.9.
- **Your own Reaction:** see
  [Write a reaction plugin](/0.10/drasi-lib/tutorials/developer-guide/21-write-a-reaction-plugin/).

To wake AI agents when results change, see Agent Activator in
[Get started](/0.10/get-started/).
