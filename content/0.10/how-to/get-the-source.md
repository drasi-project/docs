---
title: Get matching source and examples
description: Obtain the exact DrasiLib, Server, and tutorial revisions used by these pages.
section: how-to
---

The 0.10 examples use the Computation Graph development APIs. Start from the
matching source checkouts rather than substituting an older package or binary.
The revisions below are pinned so that this documentation does not move when a
development branch advances.

## DrasiLib and Stockroom

Install [Rust through rustup](https://rustup.rs/). Clone Core into a directory
named **`drasi-core`**, as the Stockroom path dependencies expect:

```sh
git clone --branch main-cg https://github.com/drasi-project/drasi-core.git drasi-core
cd drasi-core
git checkout 763f99f524a868a4cee97bbc22c62cd815a85eec
```

Then follow [Run your first application](/0.10/drasi-lib/tutorials/developer-guide/01-run-your-first-application/).
That chapter copies the complete starter to a fresh sibling `stockroom`
directory and runs it with its lockfile and toolchain.

## Drasi Server and its tutorials

Keep all three repositories side by side:

```text
drasi/
  drasi-core/
  drasi-server/
  learning-drasi-server/
```

From a new parent directory:

```sh
git clone --branch main-cg https://github.com/drasi-project/drasi-core.git
git clone --branch main-cg https://github.com/drasi-project/drasi-server.git
git clone --branch main-cg https://github.com/drasi-project/learning-drasi-server.git
git -C drasi-core checkout 763f99f524a868a4cee97bbc22c62cd815a85eec
git -C drasi-server checkout 27cd56699b99f3a500fb2d257f13f2e7f9764895
git -C learning-drasi-server checkout d96eb3784b0af0537f39ada73f7ea49a653f54ba
```

Server's Rust dependencies point into the sibling Core checkout. Install the
native prerequisites listed in the [tutorial repository's source setup](https://github.com/drasi-project/learning-drasi-server/blob/d96eb3784b0af0537f39ada73f7ea49a653f54ba/README.md#getting-drasi-server),
including its pinned Rust toolchain. Follow the
[local Server build instructions](/0.10/drasi-server/how-to/build-from-source/)
for a standalone graph, or a tutorial's own build helper for its complete set of
plugins and services.

The `download-binary` route in the current
[database tutorial](/0.10/drasi-server/tutorials/getting-started/download-binary/)
describes the source-build setup; do not use a 0.9 release binary with 0.10
definitions.

## Existing checkouts

Use separate, clean checkouts for reproducing these pinned examples if your
current checkout contains work you need to keep. A checkout command changes
repository state: commit or otherwise preserve your work using your own
workflow before choosing a different revision.
