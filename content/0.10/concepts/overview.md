---
title: Why Drasi?
description: The problem Drasi solves, how it works, and when to use it.
section: explanation
weight: 10
related:
  - label: Get started
    href: /0.10/get-started/
  - label: Change-driven solutions
    href: /0.10/concepts/solution-design/
  - label: Glossary
    href: /0.10/reference/glossary/
---

Drasi is an open-source change-driven computation platform. It simplifies the
creation and operation of **change-driven solutions**: software that detects
meaningful changes in the systems you already run and reacts to them
immediately. Drasi works with **existing** databases and software systems, not
only with new systems built for it.

## A different way to compute

Most application logic is request-driven or event-driven. Change-driven
computation reverses the relationship: the computation stays registered, and
relevant changes keep it up to date.

| Model | What starts the work | What you define |
| --- | --- | --- |
| Request-driven | A caller asks for an answer | How to compute a result from the current data |
| Event-driven | An event invokes a handler | What code runs for each event |
| Change-driven | A relevant fact changes | The result, relationship, or condition that must stay current |

Change-driven systems still receive events. The difference is that an event is
no longer the unit of meaning you program against. It is evidence that
something you care about might have changed. Drasi works out whether it did,
updates the answer, and tells you exactly what changed.

## The problem Drasi solves

Detecting specific, meaningful changes in data is harder than it looks.
Traditional approaches require:

- **Polling.** Repeatedly reading current data and comparing it with earlier
  results is inefficient, adds delay, and needs complex logic to isolate what
  changed.
- **Processing change feeds.** Database change logs and message streams produce
  large volumes of mostly uninteresting changes. Filtering them takes
  infrastructure and code.
- **Maintaining state.** Knowing what actually changed often means caching
  earlier state and writing comparison logic.
- **Correlating systems.** A condition that spans two systems can change in
  either one. Watching only one side, and looking up the other, gives stale
  answers.
- **Reacting to change.** After detecting a change, teams still write glue code
  to update downstream systems, handle retries, and map data.

These pieces make solutions brittle and costly to change as requirements
evolve.

## How Drasi helps

With Drasi, you write a declarative graph query that describes the changes you
want to detect and the data you want when they happen. Your query, not the
source system, defines what a change means. Drasi keeps the query's result
current as data changes, and reports precisely which results were added,
updated, or removed. **Reactions** deliver those changes to downstream systems,
so you configure integrations instead of writing them.

Because Drasi maintains the answer instead of computing it on request, it can
also respond to time. It can tell you when a condition has stayed true for ten
minutes, or when something you expected did not happen.

## How Drasi works

Drasi is built from three kinds of component:

- **[Sources](/0.10/concepts/sources/)** connect to the systems you want to
  observe, bring in their changes, and present their data as a graph of nodes
  and relationships.
- **[Continuous Queries](/0.10/concepts/continuous-queries/)**, written in Cypher
  or GQL, describe what matters. Each keeps its result current and works out
  exactly how every change affects it.
- **[Reactions](/0.10/concepts/reactions/)** receive those result changes and
  act: call a web service, update a live dashboard, run a stored procedure, or
  write a log.

```mermaid
flowchart LR
  orders[(Orders<br/>PostgreSQL)] --> s1[Source]
  vehicles[(Vehicles<br/>MySQL)] --> s2[Source]
  services[Your services<br/>HTTP or gRPC] --> s3[Source]
  s1 --> q1[Continuous Query]
  s2 --> q1
  s2 --> q2[Continuous Query]
  s3 --> q2
  q1 --> r1[Reaction<br/>live dashboard]
  q1 --> r2[Reaction<br/>web service]
  q2 --> r3[Reaction<br/>stored procedure]
```

One Drasi application can host many Sources, queries, and Reactions. A query
can combine data from several Sources, and several queries can share a Source.

A Continuous Query is one kind of
**[Continuous Model](/0.10/concepts/continuous-models/)**: a component that
keeps its state current as its inputs change. You can connect queries to views,
policies, optimizers, and models of your own in a
**[Computation Graph](/0.10/concepts/computation-graph/)**, and build decisions
on top of the changes Drasi detects.

## What you can build

Change-driven solutions appear in every industry. For example:

- **Retail and logistics.** Tell staff the moment a customer arrives for an
  order that is ready, and flag drivers who have waited too long. See
  [Curbside pickup](/0.10/drasi-server/tutorials/curbside-pickup/).
- **Smart buildings and IoT.** Calculate the comfort of every room from sensor
  readings and act when a floor or building drifts out of range. See
  [Building comfort](/0.10/drasi-server/tutorials/building-comfort/).
- **Security and compliance.** Keep a live list of running containers that use
  images on a risk register. See
  [High-risk containers](/0.10/drasi-server/tutorials/high-risk-containers/).
- **Operations.** Correlate telemetry with deployments and service-level
  objectives, so you can see which signals describe the same incident. See
  [OpenTelemetry observability](/0.10/drasi-server/tutorials/otel-observability/).
- **Inventory.** Keep a live view of the products that need replenishment inside
  your own application. See the
  [DrasiLib developer guide](/0.10/drasi-lib/tutorials/developer-guide/).
- **Financial services.** Identify discrepancies when transactions don't match
  across order, payment, and fulfillment systems, or alert when combined data
  approaches a regulatory threshold.
- **AI agents.** Wake an agent when something it is waiting for happens, instead
  of polling for it. See [Get started](/0.10/get-started/) for Agent Activator.

## Benefits

### You decide what a change means

The consumer, not the producer, defines the structure of a change. You decide
which changes matter and what data accompanies them, without waiting for a
source system to emit the right events.

### Works with existing systems

Sources read the change logs of PostgreSQL, MySQL, SQL Server, and SQLite,
follow GitHub repositories through their webhooks, and accept changes sent over
HTTP, gRPC, and OpenTelemetry. You don't modify the
systems you observe. Drasi for Kubernetes has its own set of
[Sources in version 0.9](/0.9/concepts/sources/).

### Queries span systems

A single Continuous Query can combine data from several Sources, even when the
source systems have no natural connection between them.

### Less brittle solutions

Drasi removes the need to parse ambiguous payloads, filter firehose change
feeds, and maintain your own state, so solutions are easier to change as
requirements evolve.

### Expressive graph queries

Continuous Queries are written in Cypher or GQL. They can follow relationships,
aggregate across connected data, and respond to time and to the absence of
change.

### Composable processing

Queries can feed other queries and other Continuous Models, so you can build
decisions from simple, focused parts.

### A choice of runtime

Embed Drasi in a Rust application with DrasiLib, run it as a standalone service
with Drasi Server, or run it as a platform on Kubernetes. See
[Get started](/0.10/get-started/) to choose.

## When not to use Drasi

In some situations Drasi is not the right choice, or you should weigh it
against alternatives:

- **The source system already provides the changes you need.** A mature change
  notification capability might be more suitable, particularly when the system's
  data model is complex and its events deliberately hide that complexity from
  consumers.
- **A query needs a very large amount of data.** Drasi indexes the data each
  query needs. If that means loading and indexing millions of records, weigh the
  cost against the benefit of the query.
- **You need high-volume stream analytics.** Technologies built for streaming
  analytics or streaming data transformation may be a better fit.
- **You need to migrate or replicate data.** For batch or real-time data
  movement, an existing change data capture solution may be more suitable.
