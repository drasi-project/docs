# Drasi documentation

Source for [drasi.io](https://drasi.io), built with
[Astro](https://astro.build/) and [Starlight](https://starlight.astro.build/).
The result is a static website, including search, suitable for GitHub Pages.
Hugo, Go, and the Docsy submodule are not required.

## Develop

Use Node.js 24 and run these commands from this repository's root:

```sh
npm ci
npm run dev
```

Open <http://localhost:4321/>. For a container or Codespace, run
`npm run dev -- --host 0.0.0.0` and forward port 4321.

```sh
npm run check
npm run build
npm run check:links
npm run preview
```

Search uses the built Pagefind index, so test it with the production preview,
not the development server. No hosted search service or API key is needed.
`npm run check:links` checks the generated output after a build.
For interactive browser checks, install the headless Chromium runtime once
with `npx playwright install chromium --only-shell`, then run
`npm run test:browser` after building. These checks cover version switching,
scoped search, synchronized tabs, diagrams, mobile navigation, and no-JavaScript
fallbacks, the home page story, and the Continuous Queries explorer. They do
not start a Drasi runtime or Kubernetes cluster.

The website workflow builds and checks both `main` and `main-cg`; only `main`
deploys to the existing GitHub Pages site. There is no runtime server.

## Content and versions

The site follows [Diataxis](https://diataxis.fr/). Tutorials teach through
practice; how-to guides solve tasks; reference describes exact contracts;
explanation supplies context. Shared concepts, under `/<version>/concepts/`,
apply to every way of running Drasi. Each product, DrasiLib, Drasi Server, and
Drasi for Kubernetes, has its own overview with tutorials, how-to guides,
reference, and explanation for its audience. Agent Activator has its own site;
`src/lib/products.ts` holds its link with the other products' descriptions.

| Location | Purpose |
| --- | --- |
| `content/` | Authored Markdown and MDX: the home page, version and product landing pages, shared concepts, and how-to guides. |
| `docs/content/` | Original Hugo content, retained unchanged. Versioned pages publish under `/0.9/`; Blog, Community, and Media Coverage remain unversioned. |
| `docs/data/`, `docs/shared-content/`, `docs/static/` | Preserved glossary, includes, and assets needed to render the archive faithfully. |
| `sources.lock.json` | Exact repository commits used by imported content. |
| `sources/` | Committed, hash-verified source snapshots. A normal build needs no sibling checkouts or network imports. |
| `scripts/` | Deterministic import, compatibility conversion, chapter splitting, and site checks. |
| `src/components/`, `src/client/`, `src/styles/` | Reusable presentation and browser-side behavior. |
| `src/lib/` | Shared data and models: products, navigation, and the models behind interactive explanations. |
| `src/content/docs/`, `src/generated/`, `public/`, `dist/` | Generated output. Do not edit or commit. |

Version **0.9** retains the old URLs within `/0.9/`, content, downloads, images,
glossary, and pinned external tutorials. Old unversioned documentation URLs
redirect to their 0.9 equivalents; they do not silently select incompatible
0.10 APIs. Browser redirects retain bookmarked heading fragments and query
strings, with a static redirect fallback when JavaScript is unavailable.
The original source is checked against its recorded hashes.

Version **0.10** describes DrasiLib and Drasi Server on the Computation Graph.
It publishes the shared concepts; the DrasiLib book as parts, numbered
chapters, and appendices; current technical reference and plugin standards;
and the Server guide and application tutorials. Kubernetes documentation
remains in 0.9. Concept pages keep their 0.9 paths, so the version switcher
moves between corresponding concepts directly.

The version switcher keeps an equivalent page where one exists. Otherwise it
opens the product overview and explains that the versions have no matching
page. Search defaults to the current version plus shared content; readers can
explicitly search all versions.

## Author a page

Create a Markdown or MDX file under `content/`, using its directory for the URL:

```yaml
---
title: Configure a useful thing
description: A short description of the task.
product: drasi-lib
section: how-to
---
```

Use `tutorial`, `how-to`, `reference`, or `explanation` for `section`.
Use an `index.md` file for a section overview. The file's title supplies the page
heading, so start the body at `##`.

Internal authored links include the documentation version explicitly, for
example `/0.10/reference/graph-definition/`. Blog, Community, and Media Coverage
links do not include one. New shared pages go under `content/blog/`,
`content/community/`, or `content/media-coverage/`. Do not reuse an existing
archived/shared page's path: the generator rejects duplicate pages.
Images and downloads can sit alongside an authored page; relative links are
published with that page's version and work under a configured base path.

MDX can import reusable Astro components through `@components/` and use
`sitePath()` from `@lib/paths` when constructing URLs in JSX. Ordinary Markdown
links are base-path-aware during generation. Client-side lessons can be Astro
components with browser scripts or explicitly hydrated framework components.
Load expensive libraries only on pages that need them and respect reduced
motion. A real native Drasi runtime still requires a separate service; GitHub
Pages cannot execute the Node native addon.

Base an animation or interactive explanation on a small model in `src/lib/`
that computes what the reader sees, and test the model in `scripts/`. The home
page story (`ChangeStory.astro`, modeled in `change-stories.ts`) and the
Continuous Queries explorer (`ResultChangeExplorer.astro`, modeled in
`incidents.ts`) evaluate their queries over small states, so their pictures
can't contradict Drasi's semantics. Pause animations that are off screen,
offer a pause control, show a meaningful still frame when the reader prefers
reduced motion, and keep the content readable without JavaScript.

To publish under a project subpath rather than the root domain:

```sh
BASE_PATH=/drasi-docs SITE_URL=https://example.github.io npm run build
npm run check:links
```

Rebuild without `BASE_PATH` before returning to a root-domain preview.
The `drasi.io` CNAME is retained for the production domain and omitted when
`SITE_URL` names another host, so project deployments do not claim that domain.

## Update imported documentation

The book remains authoritative in `drasi-core/lib/docs/developer-guide/`.
Technical reference and plugin standards remain in Core; Server instructions
remain in `drasi-server`; application tutorials remain in
`learning-drasi-server`. Do not fix an imported document in its snapshot.

1. Make and validate the content change in its owning repository.
2. Set the appropriate full commit ID in `sources.lock.json`.
3. Ensure that commit exists in the configured local checkout, then run
   `npm run sync:sources`.
4. Review the snapshot diff and any publication adaptations. Update the pinned
   checkout commands in `content/0.10/how-to/get-the-source.md` when revisions
   change.
5. Run the checks and review the built pages. Commit the lock and snapshots
   together using the project's contribution workflow.

Source synchronization reads Git objects from existing checkouts; it does not
clone, fetch, or switch their branches. A routine website build never
synchronizes automatically or follows `main`. The 0.9 tutorial revision and
archive hashes must not advance when updating 0.10.

The compatibility layer supports the old shortcodes, related-content links,
section listings, explicit anchors, synchronized tabs, glossary tooltips, and
privacy-enhanced video embeds. It fails on unsupported syntax and records
missing glossary definitions that were already absent from the archive.
Legacy snippets with relocated include paths are resolved without changing
the original documents. The book's source checkout command is adapted to its
pinned published revision, and a malformed closing fence is corrected for
publication so that Chapter 8 is not swallowed by a code block. Application
code excerpts are preserved.

Some archived pages already refer to missing schema pages, unpublished
sections, and obsolete anchors. These exact references are recorded in
`scripts/archive-link-baseline.json`, tied to the frozen archive commit. The
link check reports them separately and rejects new errors, exceptions for
current content, or stale exceptions after a link has been repaired. It does
not silently redirect a missing topic to unrelated documentation.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](https://github.com/drasi-project/community/blob/main/CODE_OF_CONDUCT.md).
The older Kubernetes runtime integration tests remain under `tests/`; they read
the generated 0.9 site. They are separate from the website's type, content, and
link checks and require their own cluster.
