---
title: State and recovery
description: What must be preserved for a graph to restart correctly.
section: explanation
weight: 90
---

"Saved" can mean several different things in a change-driven application.
Treat each of them as a separate requirement.

## Configuration describes what should run

A graph definition describes components, their settings, resources, and
connections. Saving it lets the application reconstruct that topology. It does
not save every component's processed data or prove that a delivered business
operation completed.

Drasi Server can seed an instance from a file and maintain configuration in a
configured store. With a configuration store, the file seeds an empty store;
the stored definition takes precedence on subsequent starts. Its `persistConfig`
setting separately controls whether accepted API changes are written back to
configuration files. See [Server instances](/0.10/drasi-server/explanation/instances/).

## Materialized state describes what has been processed

A stateful Continuous Model may maintain indexes, a projection, or other
materialized state. Durable recovery requires a suitable State Store and stable
component identities. It also requires kinds and connections that support the
guarantees the application expects.

Persisting state is not a query-only feature. Query, view, transaction, and
other stateful processing share the capability and recovery contracts. The
[capability matrix](/0.10/reference/capabilities/) distinguishes supported
kinds and modes.

## Bootstrap and replay solve different problems

A snapshot establishes an initial view of current data. Replay resumes changes
from an earlier position. A component that can provide one is not automatically
able to provide the other. The transition from a snapshot to live input must
also avoid losing changes at that boundary.

Start with [Join snapshots to live input](/0.10/drasi-lib/tutorials/developer-guide/11-join-snapshots-to-live-input/)
and [Retain input and replay output](/0.10/drasi-lib/tutorials/developer-guide/12-retain-input-and-replay-output/).
Use [capabilities](/0.10/reference/capabilities/) and
[pipe QoS](/0.10/reference/pipe-qos/) for the precise requirements.

## Completed business work is another boundary

A Reaction receiving a change is not the same as an external system completing
the requested action. Durable delivery and completion depend on the Reaction's
contract, retained work, acknowledgments, and the external system. Do not infer
end-to-end exactly-once effects from a persistent State Store.

The [business-work chapter](/0.10/drasi-lib/tutorials/developer-guide/13-complete-business-work/)
and the [recoverable Stockroom capstone](/0.10/drasi-lib/tutorials/developer-guide/15-capstone-a-recoverable-stockroom/)
show how to make these boundaries observable.
