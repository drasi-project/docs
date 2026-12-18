---
title: Drasi Server tutorials
description: Build complete change-driven applications using the standalone Server.
product: drasi-server
section: tutorial
---

Begin with [a small graph](/0.10/drasi-server/tutorials/first-graph/) or the
database-backed getting-started application. Each longer tutorial has its own
working directory, setup, and helper scripts.

| Tutorial | What you build |
| --- | --- |
| [Your first graph](/0.10/drasi-server/tutorials/first-graph/) | A mock-sensor feed, a temperature query, and a logging Reaction. |
| [Getting started](/0.10/drasi-server/tutorials/getting-started/) | A message monitor: filter, aggregate, detect inactivity, join a second feed, and retain query state. |
| [Building Comfort](/0.10/drasi-server/tutorials/building-comfort/) | Shared room, floor, and building calculations with comfort alerts. |
| [Curbside Pickup](/0.10/drasi-server/tutorials/curbside-pickup/) | Orders and arriving vehicles correlated into pickup readiness and delays. |
| [High-risk Containers](/0.10/drasi-server/tutorials/high-risk-containers/) | Container-image changes joined to a risk catalogue. |
| [OTel Observability](/0.10/drasi-server/tutorials/otel-observability/) | Kubernetes rollouts, OpenTelemetry health, and a PostgreSQL SLO policy. |

Use [matching source revisions](/0.10/how-to/get-the-source/). The tutorials
build their required Server and plugins from those checkouts. They are not
instructions for the 0.9 Kubernetes deployment.
