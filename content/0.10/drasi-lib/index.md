---
title: DrasiLib
description: Embed change-driven processing in your own Rust application.
product: drasi-lib
tableOfContents: false
---

**DrasiLib** (`drasi-lib`) is Drasi's embedded runtime for Rust applications.
Add it to your program to detect meaningful changes, keep Continuous Queries and
other Continuous Models current, and act on the results, all inside your own
process. Your application owns the Computation Graph: its configuration, data,
resources, startup, and shutdown.

Choose DrasiLib when you are building a Rust application or service and want
change-driven processing without running a separate service. To configure a
standalone service instead, see [Drasi Server](/0.10/drasi-server/), or
[compare the options](/0.10/get-started/).

## Start here

[The DrasiLib developer guide](/0.10/drasi-lib/tutorials/developer-guide/) is a
book that teaches DrasiLib by building **Stockroom**, an application that keeps
a live view of the products that need replenishment. You have a working program
by the end of the first chapter, and Stockroom grows with each chapter after
that. [Begin with chapter 1](/0.10/drasi-lib/tutorials/developer-guide/01-run-your-first-application/).

## Tutorials

The developer guide's five parts take you from a first application to plugins
of your own:

1. [Build a working application](/0.10/drasi-lib/tutorials/developer-guide/part-i-build-a-working-application/)
2. [Compose and operate](/0.10/drasi-lib/tutorials/developer-guide/part-ii-compose-and-operate/)
3. [Make processing recoverable](/0.10/drasi-lib/tutorials/developer-guide/part-iii-make-processing-recoverable/)
4. [Build a deployable application](/0.10/drasi-lib/tutorials/developer-guide/part-iv-build-a-deployable-application/)
5. [Extend drasi-lib with plugins](/0.10/drasi-lib/tutorials/developer-guide/part-v-extend-drasi-lib-with-plugins/)

## How-to guides

- [Get matching source and examples](/0.10/how-to/get-the-source/)
- [Choose and configure a plugin](/0.10/drasi-lib/how-to/use-a-plugin/)
- [Find the chapter for a task](/0.10/drasi-lib/how-to/)

## Reference

- [Technical reference](/0.10/reference/): definitions, settings, ports,
  schemas, capabilities, delivery, transactions, managed configuration, and
  plugin interfaces.
- [Plugin catalogue](/0.10/reference/plugins/): every kind, with its
  configuration and role standard.
- [API and example navigation](/0.10/drasi-lib/tutorials/developer-guide/appendix-b-api-and-example-navigation/)
  and the [settings reference](/0.10/drasi-lib/tutorials/developer-guide/appendix-d-settings-reference/)
  from the developer guide.

## Explanation

- [Concepts](/0.10/concepts/) shared by every way of running Drasi, including
  [the Computation Graph](/0.10/concepts/computation-graph/) and
  [state and recovery](/0.10/concepts/state-and-recovery/).
- [Maintaining the Computation Graph](/0.10/drasi-lib/explanation/maintainers-guide/), for
  changing the runtime itself.
