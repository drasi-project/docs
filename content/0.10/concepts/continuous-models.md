---
title: Continuous Models
description: Continuously maintained computations, of which Continuous Queries are one kind.
section: explanation
weight: 70
related:
  - label: Continuous Model standard
    href: /0.10/reference/components/continuous-models/standard/
  - label: Write a Continuous Model plugin
    href: /0.10/drasi-lib/tutorials/developer-guide/22-write-a-continuous-model-plugin/
  - label: The Computation Graph
    href: /0.10/concepts/computation-graph/
---

A **Continuous Model** keeps its state up to date from the changes on its
inputs, and publishes changes whenever that state changes. A Continuous Query is
one kind of Continuous Model: its state is the result of a query. Drasi applies
the same idea to other computations, so change can keep decisions, plans, and
derived data current, not only query results.

## Kinds of Continuous Model

| Model | What it keeps current | Kind |
| --- | --- | --- |
| Continuous Query | The result of a Cypher or GQL query | `drasi.continuous-model/query` |
| Continuous View | A transformed dataset, maintained as a whole rather than event by event | `drasi.continuous-model/view` |
| Continuous Policy | Decisions from Rego policies, evaluated by an embedded policy engine | `drasi.continuous-model/policy` |
| Continuous Optimizer | The solution to a mixed-integer or linear model of its current input, solved again as inputs change | `drasi.continuous-model/optimizer` |
| Continuous Geometry | The spatial relationships between planar shapes in named sets | `drasi.continuous-model/geometry` |
| Continuous Middleware | Changes reshaped by a [middleware](/0.10/concepts/middleware/) pipeline | `drasi.continuous-model/middleware`, `drasi.continuous-model/stateful-middleware` |
| Continuous Arithmetic | A reference model that shows how a model takes part in a transaction | `drasi.continuous-model/arithmetic` |

Each kind has a configuration reference in the
[plugin catalogue](/0.10/reference/plugins/). Your application or plugin can
add kinds of its own.

## Compose computations

Every Continuous Model reads changes and publishes changes, so models connect
to each other. That lets you build a solution from small, focused steps:

- **Queries that feed queries.** The
  [Building comfort tutorial](/0.10/drasi-server/tutorials/building-comfort/)
  calculates each room's comfort once, reuses the room scores for floor
  averages, and reuses the floor averages for the building.
- **Decisions on top of queries.** A query can describe the current situation,
  a policy can decide what is allowed, and an optimizer can keep a plan current
  as the situation changes. A Reaction then carries out the decision.
- **No query at all.** A graph can pass a Source's changes through middleware
  straight to a Reaction.

For example, a scheduling system might keep a placement plan current as
capacity and demand change:

```mermaid
flowchart LR
  capacity[Source<br/>capacity telemetry] --> state[Continuous Query<br/>available capacity]
  jobs[Source<br/>job requests] --> state
  state --> policy[Continuous Policy<br/>allowed placements]
  policy --> plan[Continuous Optimizer<br/>placement plan]
  plan --> act[Reaction<br/>apply the plan]
```

Each step keeps its own state, reports its own changes, and can be inspected on
its own, instead of being hidden inside one large controller.

## Where state lives

Continuous Models differ in how they keep state:

- **Volatile** models keep state in memory, and rebuild it, or don't need it,
  after a restart.
- **Stateful** models keep their state and output in a State Store. With a
  persistent store they can survive a restart, replay their output to a new
  subscriber, and rebuild their state when their configuration changes. The
  Continuous Query and Continuous View are stateful.
- **Transactional** models run as one step of a larger transaction, so their
  work commits or rolls back with the other steps.

The runtime provides starting state, recovery, and output history to stateful
models, so a model of your own gets the same capabilities as a Continuous Query.
See [State and recovery](/0.10/concepts/state-and-recovery/).

## Write your own

A DrasiLib application can supply a Continuous Model from its own code, or
package one as a plugin that Drasi Server can load. See
[Write a Continuous Model plugin](/0.10/drasi-lib/tutorials/developer-guide/22-write-a-continuous-model-plugin/)
and the [Continuous Model standard](/0.10/reference/components/continuous-models/standard/).
