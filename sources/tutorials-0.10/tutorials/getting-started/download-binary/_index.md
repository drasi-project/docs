---
type: "docs"
title: "Setup: Local Source Build"
linkTitle: "Local Source Build"
weight: 5
toc_hide: true
description: "Build Drasi Server, its plugins and the SSE CLI from source"
---

This tutorial runs Drasi Server built from source. Follow
[Getting Drasi Server](../../../README.md#getting-drasi-server) to install the
prerequisites and clone `drasi-core`, `drasi-server` and
`learning-drasi-server` side by side on the matching branch. This tutorial
also uses `curl`. The [Dev Container](../dev-container/) prepares the Linux
prerequisites.

Then, from `learning-drasi-server/tutorials/getting-started`:

```bash
cp .env.example .env
python3 scripts/demo.py build
python3 scripts/demo.py build-cli
python3 scripts/demo.py verify-build
```

`build` compiles Server and the six plugins this tutorial loads and copies
them, with their hashes and source revisions, to a private bundle under
`.runtime/build`. `build-cli` builds the [SSE CLI](../../sse-cli/) the same
way. The `start` and `stream` helpers refuse a missing or changed artifact;
rebuild after you change `drasi-core`, `drasi-server` or the CLI.
`scripts/download.sh` runs the same `build` command.

On Windows use WSL2 or the Dev Container with the bash walkthrough.

[Continue with the tutorial](../#database).
