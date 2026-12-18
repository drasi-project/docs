---
title: Drasi Server
description: Run Drasi as a standalone service that you configure rather than code.
product: drasi-server
tableOfContents: false
---

**Drasi Server** runs Drasi as a standalone service. Describe your Sources,
Continuous Queries, and Reactions in YAML, and Drasi Server keeps the results
current and delivers their changes to your applications, over HTTP, gRPC, or
Server-Sent Events, for example. Manage it with configuration files, a REST
API, or the Web UI. Your applications can be written in any language.

Choose Drasi Server when you would rather configure Drasi than write code, or
when several applications should share one Drasi service. To embed Drasi in a
Rust program instead, see [DrasiLib](/0.10/drasi-lib/), or
[compare the options](/0.10/get-started/).

## Start here

[Get started with Drasi Server](/0.10/drasi-server/tutorials/getting-started/)
builds a live message monitor. You insert, update, and delete database rows
yourself and watch the result changes arrive, as the monitor learns to filter,
count, detect inactivity, and join data from two systems.

## Tutorials

- [Get started](/0.10/drasi-server/tutorials/getting-started/): a live message
  monitor over PostgreSQL.
- [Run your first graph](/0.10/drasi-server/tutorials/first-graph/): a small
  example with generated sensor data and no database.
- [Curbside pickup](/0.10/drasi-server/tutorials/curbside-pickup/): join orders
  in PostgreSQL with vehicles in MySQL, and flag drivers who wait too long.
- [Building comfort](/0.10/drasi-server/tutorials/building-comfort/): queries
  that feed queries, from rooms to floors to the building.
- [High-risk containers](/0.10/drasi-server/tutorials/high-risk-containers/):
  match running Kubernetes Pods against a list of risky images.
- [OpenTelemetry observability](/0.10/drasi-server/tutorials/otel-observability/):
  correlate telemetry with deployments and service-level objectives.

## How-to guides

- [Get matching source](/0.10/how-to/get-the-source/) and
  [build Drasi Server](/0.10/drasi-server/how-to/build-from-source/).
- [Run and configure the process](/0.10/drasi-server/how-to/run-the-server/).
- [Use the Web UI](/0.10/drasi-server/how-to/use-the-web-ui/).
- [Build and run a container](/0.10/drasi-server/how-to/run-in-a-container/).
- [Troubleshoot a running Server](/0.10/drasi-server/how-to/troubleshooting/).
- [Get help](/0.10/drasi-server/how-to/get-help/).

## Reference

- [Server configuration](/0.10/drasi-server/reference/configuration/), which
  wraps the shared [graph definition](/0.10/reference/graph-definition/).
- [REST API](/0.10/drasi-server/reference/rest-api/). A running Server also
  serves its generated API schema at `/api/v1/openapi.json` and interactive
  documentation at `/api/v1/docs/`.
- [Plugin catalogue](/0.10/reference/plugins/): the Sources, Continuous Models,
  and Reactions that plugins provide.

## Explanation

- [Instances and persistence](/0.10/drasi-server/explanation/instances/): how
  definitions, stored configuration, and component identities fit together.
- [Concepts](/0.10/concepts/) shared by every way of running Drasi.

## Secure the management API

The management API has no built-in authentication. Keep local examples on the
loopback address. Before you expose a Server, restrict access to it or put it
behind an authenticated network boundary. A development configuration is not a
secure public service.
