---
title: Choose and configure a plugin
description: Check a kind's role, configuration, and recovery contract before adding it.
product: drasi-lib
section: how-to
---

Use this procedure when an existing plugin can provide the integration or
processing your application needs.

## 1. Select the kind, not only the crate

Find the role and kind in the [plugin catalogue](/0.10/reference/plugins/).
One plugin can register several kinds, and similarly named kinds can have
different recovery guarantees. For example, a transactional Source and a
row-change Source are not interchangeable because both connect to the same
database.

Open the kind's configuration page and role standard from the catalogue.
Check required settings, emitted schemas and ports, and any paired Bootstrap
Provider. Use the [capability matrix](/0.10/reference/capabilities/) to
confirm bootstrap, replay, durability, and transaction requirements for the
connections you intend to build.

## 2. Register it in the chosen host

In an embedded application, follow the developer guide's
[plugin connection examples](/0.10/drasi-lib/tutorials/developer-guide/09-connect-external-systems/).
Keep the plugin and host on compatible SDK and ABI versions.

For [Drasi Server](/0.10/drasi-server/), build or install the plugin library
and configure its loading as described in
[Server configuration](/0.10/drasi-server/reference/configuration/).
Linking a Rust crate into a different application does not make that kind
available to an existing Server process.

## 3. Add configuration and resources

Declare the component under its role in the
[graph definition](/0.10/reference/graph-definition/), using its exact kind.
Connect compatible inputs and name the State Stores, Secret Stores, Identity
Providers, or Services required by that kind.

Do not copy a capability claim from another connector. A durable graph requires
compatible kinds and resources along the required path, not just a persistent
store somewhere in the definition.

## 4. Exercise failure as well as startup

Cause an input change and observe it at a Reaction. If the application requires
recovery, restart it and check the promised replay or completion behavior.
Follow [Observe and diagnose the application](/0.10/drasi-lib/tutorials/developer-guide/08-observe-and-diagnose-the-application/)
to distinguish accepted configuration, running components, and successful
business work.

If you are implementing a new plugin instead, follow Part V of the book.
Use the role's conformance kit where provided and the tests required by its
standard; the plugin interface reference describes the shared ABI rather than
replacing those role-specific checks.
