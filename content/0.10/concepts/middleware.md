---
title: Middleware
description: Reshape and enrich incoming changes before a query or other model evaluates them.
section: explanation
weight: 40
related:
  - label: Middleware model reference
    href: /0.10/reference/middleware-model/
  - label: Continuous Middleware configuration
    href: /0.10/reference/components/continuous-models/middleware/configuration/
  - label: Query model configuration
    href: /0.10/reference/components/continuous-models/query/configuration/
---

Middleware transforms incoming changes before a Continuous Query, or another
Continuous Model, evaluates them. Use it when source data needs preparation:
extracting nested values, expanding arrays, renaming labels, decoding strings,
or mapping records onto the data they describe.

## How middleware works

Middleware runs between a component's input and its logic. Each change passes
through a **pipeline**: an ordered list of named middleware steps, each of which
receives the output of the step before it.

```text
Source change → step 1 → step 2 → step 3 → Continuous Query
```

For example, a pipeline might decode a Base64-encoded field, parse the decoded
JSON, and then promote nested values to top-level properties that a query can
match.

## Where middleware runs

- **Inside a Continuous Query.** The query declares named middleware, and each
  of its inputs lists the steps that input's changes pass through. Different
  inputs can use different pipelines.
- **As a Continuous Model of its own.** Continuous Middleware applies a pipeline
  to its input and publishes the transformed changes, so any Reaction or
  Continuous Model can use them, including in a graph with no query at all. Its
  stateful form also maintains the transformed data, so it can give a new
  subscriber the current state.

## Middleware kinds

| Kind | What it does |
| --- | --- |
| `decoder` | Decodes strings encoded as Base64, hexadecimal, or URL encoding. |
| `parseJson` | Parses a JSON string into structured properties. |
| `promote` | Copies nested values to top-level properties. |
| `relabel` | Renames labels, so data from different sources shares one vocabulary. |
| `map` | Maps properties with JSONPath, and can turn a record into an insert, update, or delete of the element it describes. |
| `unwind` | Expands an array into separate nodes related to their parent. Available inside Continuous Queries. |
| `jq` | Transforms data with jq expressions. Available inside Continuous Queries, in builds that include jq support. |

## Common uses

- **Flatten nested data.** Use `promote` to make a nested value, such as a
  customer's city, a top-level property, or `unwind` to turn each item of an
  array, such as the containers in a Kubernetes Pod, into its own node.
- **Normalize several sources.** Use `relabel` so that queries can use one
  vocabulary for data that different systems name differently.
- **Decode payloads.** Chain `decoder` and `parseJson` to turn an encoded
  string into structured data.
- **Interpret events.** Use `map` when a source records events rather than
  state, so that each event updates the element it describes.

The [High-risk containers tutorial](/0.10/drasi-server/tutorials/high-risk-containers/)
uses `unwind` to give each container in a Pod its own node, so a query can
match containers against a list of risky images.

## Configure middleware

- **In a Continuous Query:** see the `middleware` and input `pipeline` settings
  in the [query model configuration](/0.10/reference/components/continuous-models/query/configuration/).
- **As a Continuous Model:** see the
  [Continuous Middleware configuration](/0.10/reference/components/continuous-models/middleware/configuration/).
- **In DrasiLib:** see
  [Normalize input with middleware](/0.10/drasi-lib/tutorials/developer-guide/05-compose-a-processing-pipeline/#normalize-input-with-middleware)
  in the developer guide.
- **In Drasi for Kubernetes:** see
  [Middleware in version 0.9](/0.9/concepts/middleware/).
