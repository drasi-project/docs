---
title: The Computation Graph
description: How Sources, Continuous Models, Reactions, and resources compose into one application.
section: explanation
weight: 80
related:
  - label: Graph definition reference
    href: /0.10/reference/graph-definition/
  - label: Capabilities
    href: /0.10/reference/capabilities/
  - label: Component Graph and Computation Graph
    href: /0.10/concepts/component-and-computation-graphs/
---

A Drasi application is a **Computation Graph**: a directed graph of components
through which changes flow. A **Source** brings changes into the graph. A
**Continuous Model**, such as a Continuous Query, keeps its state current from
its inputs and publishes changes of its own. A **Reaction** delivers changes
outside the graph.

```mermaid
flowchart LR
  db[Source<br/>database] --> mw[Continuous Middleware]
  mw --> q1[Continuous Query]
  api[Source<br/>HTTP] --> q1
  q1 --> q2[Continuous Query]
  q1 --> r1[Reaction<br/>live dashboard]
  q2 --> policy[Continuous Policy]
  policy --> r2[Reaction<br/>web service]
  db --> r3[Reaction<br/>audit log]
```

Connections aren't limited to Source-to-query-to-Reaction pipelines. A model
can read another model, a Reaction can read a Source directly, and one output
can feed many subscribers. The graph knows how changes can move between its
components, which resources each one uses, and which guarantees each connection
offers.

## Components and resources

The graph holds two kinds of thing. **Components** take part in processing.
**Resources** support them.

| Component | What it does |
| --- | --- |
| Source | Brings changes into the graph from an external system. |
| Bootstrap Provider | Serves the starting state that a subscriber needs before it applies live changes. |
| Continuous Model | Keeps its state current from its inputs and publishes changes. |
| Reaction | Delivers its inputs to something outside the graph. |
| Service | Runs alongside the graph without reading or publishing changes. |

| Resource | What it provides |
| --- | --- |
| State Store | Keeps component state, in memory or durably. |
| Secret Store | Supplies secret values, such as passwords, that configuration can reference. |
| Identity Provider | Supplies identities and credentials, such as GitHub App installation tokens. |

Each component and resource has a **kind**, such as
`drasi.source/postgres-changes` or `drasi.continuous-model/query`, which names
its implementation. Plugins provide kinds; the
[plugin catalogue](/0.10/reference/plugins/) lists them.

## Two different graphs

The **Computation Graph** describes runtime components and how they are
connected. The **data graph** describes the nodes and relationships that those
components process. A Continuous Query matches the data graph using Cypher or
GQL. Rearranging runtime components doesn't change what a query's pattern
means.

## Definitions describe the application

A **graph definition** declares components and resources by name and kind,
connects components through their inputs, and binds the resources they use. It
can be written in YAML or JSON.

Each DrasiLib instance owns one Computation Graph. A Rust application can build
the graph in code, load a definition, or do both. Drasi Server hosts one or more
DrasiLib instances. Its configuration file wraps a graph definition for each
instance, and its REST API and Web UI manage the same definitions. See the
[graph definition reference](/0.10/reference/graph-definition/) and the
[Server configuration](/0.10/drasi-server/reference/configuration/).

## Capabilities are contracts, not assumptions

A component's role doesn't promise that it can replay data, give a new
subscriber its starting state, or survive a restart. Those guarantees depend on
its kind's declared **capabilities**, the resources bound to it, and its
connections. DrasiLib matches every requirement against what the producer,
connection, or resource declares, and refuses a configuration that can't work
before it stores it. An in-memory prototype and a recoverable production
pipeline can therefore share a design without pretending to offer the same
durability.

Use the [capability reference](/0.10/reference/capabilities/) to check a
specific connection, and [State and recovery](/0.10/concepts/state-and-recovery/)
for the main distinctions.

## Build a graph

- **In a Rust application:** start
  [the DrasiLib developer guide](/0.10/drasi-lib/tutorials/developer-guide/).
- **As a standalone service:**
  [get started with Drasi Server](/0.10/drasi-server/tutorials/getting-started/).

Both use the same component vocabulary and the same definition format.
