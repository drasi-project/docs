import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  demoteHeadings, frontmatter, headingsOf, normalizeMarkdown, parseMarkdown, rewriteMarkdown, walk,
} from './markdown.mjs';
import { archiveAliases, compileLegacy, shortcodeArguments } from './legacy.mjs';
import { publishBook } from './publication.mjs';
import { separateArchiveErrors } from './link-baseline.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (file) => readFile(path.join(root, file), 'utf8');
const glossary = { terms: [{ term: 'Source', aliases: ['Sources'], short: 'Brings changing data into a graph.', definition: 'A Source.' }] };
const context = { glossary, include: () => { throw new Error('Unexpected include'); }, resolveRef: (name) => `/0.9/${name}/` };

test('shortcode arguments preserve quoted labels and named arguments', () => {
  assert.deepEqual(shortcodeArguments('header="Linux (x64)" lang="bash" text=true'), {
    named: { header: 'Linux (x64)', lang: 'bash', text: 'true' }, positional: [],
  });
  assert.deepEqual(shortcodeArguments('"Source" "sources"').positional, ['Source', 'sources']);
});

test('nested legacy tabs, alerts, and glossary remain usable without touching literal code', () => {
  const input = '{{< tabpane >}}\n{{% tab header="Rust" text=true %}}\n' +
    '{{< alert title="Note" >}}\nA {{< term "Sources" >}}.\n{{< /alert >}}\n' +
    '```rust\n// {{< unknown >}} is literal code\nlet x = "# heading";\n```\n' +
    '{{% /tab %}}\n{{< /tabpane >}}';
  const result = compileLegacy(input, context);
  assert.match(result, /<drasi-tabs>/);
  assert.match(result, /data-tab-label="Rust"/);
  assert.match(result, /class="legacy-alert-title">Note/);
  assert.match(result, /role="tooltip"/);
  assert.match(result, /\/\/ \{\{< unknown >\}\} is literal code/);
  assert.match(compileLegacy('{{< term term="Source" display="a source" >}}', context), />a source</);
  const linked = compileLegacy('[{{< term "Sources" >}}](/source/)', context);
  assert.match(linked, /\[<span class="glossary-term"/);
  assert.doesNotMatch(linked, /href="\/reference\/glossary/);
});

test('unknown archive terms preserve the original fallback and are reported', () => {
  const missing = [];
  assert.match(compileLegacy('{{< term "Absent" >}}', { ...context, onMissingTerm: (term) => missing.push(term) }),
    /class="glossary-term-missing">Absent/);
  assert.deepEqual(missing, ['Absent']);
  assert.throws(() => compileLegacy('{{< unsupported >}}', context), /unsupported Hugo shortcode/);
  assert.throws(() => compileLegacy('{{< tabpane >}}', context), /unclosed tabpane/);
  assert.throws(() => compileLegacy('{{< read file="loop" >}}', {
    ...context, include: () => '{{< read file="loop" >}}',
  }), /cyclic include/);
});

test('URL rewrites preserve link labels, titles, literal examples, and HTML escaping', () => {
  const input = '[a](../file.md#part "a title")\n\n![Image](photo.png)\n\n' +
    '<a href="/reference/?a=1&amp;b=2">Reference</a>\n\n```md\n[untouched](../file.md)\n```';
  const output = rewriteMarkdown(input, (url) => url.startsWith('../') ? `/0.10/${url.slice(3)}` :
    url.startsWith('/') ? `/base${url}` : `/assets/${url}`);
  assert.match(output, /\[a\]\(\/0\.10\/file\.md#part "a title"\)/);
  assert.match(output, /href="\/base\/reference\/\?a=1&amp;b=2"/);
  assert.match(output, /!\[Image\]\(\/assets\/photo\.png\)/);
  assert.match(output, /\[untouched\]\(\.\.\/file\.md\)/);
});

test('heading conversion respects fenced code and retains explicit anchors and command containers', () => {
  const source = '### A section {#named}\n\n```sh {#run-it}\necho "### not a heading"\n```\n';
  const output = normalizeMarkdown(demoteHeadings(source, 1));
  assert.match(output, /<a id="named"><\/a>\n\n## A section/);
  assert.match(output, /<div id="run-it" class="documented-command">/);
  assert.match(output, /```sh\necho "### not a heading"\n```/);
  assert.equal(headingsOf(output).length, 1);
  const aliased = normalizeMarkdown('<a id="a-section"></a>\n\n## A section\n\n<a id="old-name"></a>\n\n## New name');
  assert.doesNotMatch(aliased, /id="a-section"/);
  assert.match(aliased, /id="old-name"/);
});

test('bare URLs in tables are made explicit without consuming adjacent quotes or pipes', () => {
  const input = '| Name | Meaning |\n| --- | --- |\n| URL | Base (e.g., "https://api.github.com").|\n';
  const output = rewriteMarkdown(input, (url) => url);
  assert.match(output, /"<https:\/\/api\.github\.com>"\)\.\|/);
});

test('archive aliases target existing legacy pages, never invented current equivalents', () => {
  const ids = ['0.9/drasi-kubernetes/reference/ingress',
    '0.9/drasi-server/how-to-guides/configuration/configure-sources',
    '0.9/reference/query-language/cypher'];
  const aliases = archiveAliases(ids);
  assert.equal(aliases.get('/reference/ingress/'), ids[0]);
  assert.equal(aliases.get('/drasi-server/how-to-guides/configure-sources/'), ids[1]);
  assert.equal(aliases.get('/reference/query-language/cypher-functions/'), ids[2]);
  assert.ok(!aliases.has('/reference/query-language/time-functions/'));
});

test('the frozen archive baseline cannot hide current or newly introduced broken links', () => {
  const issue = { page: '/0.9/old/', href: '/0.9/absent/', error: 'Missing page or asset: /0.9/absent/' };
  const baseline = { revision: 'fixed', issues: [issue] };
  const site = { revision: 'fixed', base: '/preview', pages: {
    old: { url: '/0.9/old/', version: '0.9', source: 'archive' },
  } };
  const unexpected = { ...issue, href: '/0.9/newly-broken/' };
  const result = separateArchiveErrors([{ ...issue, href: '/preview/0.9/absent/' }, unexpected], baseline, site);
  assert.equal(result.known.length, 1);
  assert.deepEqual(result.regressions, [unexpected]);
  assert.match(separateArchiveErrors([], baseline, site).regressions[0].error, /Resolved archive issue/);
  assert.throws(() => separateArchiveErrors([], { revision: 'fixed', issues: [{
    ...issue, page: '/0.10/current/',
  }] }, { ...site, pages: { current: { url: '/0.10/current/', version: '0.10', source: 'drasi-core' } } }),
  /cannot cover a current/);
});

function codeBlocks(body) {
  const result = [];
  walk(parseMarkdown(body), (node) => {
    if (node.type === 'code' && node.lang !== 'mermaid') result.push({ lang: node.lang ?? '', value: node.value });
  });
  return result;
}

test('the published book retains every application code block in the original order', async () => {
  const site = JSON.parse(await read('src/generated/site.json'));
  const lock = JSON.parse(await read('sources.lock.json'));
  const original = publishBook(await read('sources/drasi-core/lib/docs/developer-guide/README.md'),
    lock.repositories['drasi-core'].revision);
  const expected = codeBlocks(original);
  const published = [];
  for (const [id, page] of Object.entries(site.pages)) {
    if (!page.book) continue;
    published.push(...codeBlocks(frontmatter(await read(`src/content/docs/${id}.md`)).body));
  }
  assert.deepEqual(published, expected);
  assert.equal(site.bookChapters, headingsOf(original).filter(({ depth, text }) => depth === 3 && /^\d+\./.test(text)).length);
  assert.ok(site.pages['0.10/drasi-lib/tutorials/developer-guide/08-observe-and-diagnose-the-application']);
});

test('versions, shared sections, and source snapshots are separate', async () => {
  const site = JSON.parse(await read('src/generated/site.json'));
  const lock = JSON.parse(await read('sources.lock.json'));
  for (const shared of ['community', 'media-coverage', 'blog']) {
    assert.ok(site.pages[shared]);
    assert.ok(!site.pages[`0.9/${shared}`]);
    assert.ok(!site.pages[`0.10/${shared}`]);
  }
  assert.ok(site.pages['0.9/drasi-server/getting-started']);
  assert.ok(site.pages['0.10/drasi-server/tutorials/getting-started']);
  assert.notEqual(lock.repositories['tutorials-0.9'].revision, lock.repositories['tutorials-0.10'].revision);
  assert.ok(Object.keys(site.pages).every((id) => !id.startsWith('0.10/reference/components/legacy/')));
  assert.equal(site.redirects['/drasi-lib'], '/0.9/drasi-lib/');
  assert.equal(site.redirects['/drasi-server/tutorials/getting-started'], '/0.9/drasi-server/getting-started/');
});

test('the matching-source instructions use the locked revisions', async () => {
  const { repositories } = JSON.parse(await read('sources.lock.json'));
  const page = await read('content/0.10/how-to/get-the-source.md');
  const locked = {
    'drasi-core': repositories['drasi-core'].revision,
    'drasi-server': repositories['drasi-server'].revision,
    'learning-drasi-server': repositories['tutorials-0.10'].revision,
  };
  const checkouts = [...page.matchAll(/git (?:-C ([\w-]+) )?checkout ([0-9a-f]{40})/g)];
  assert.equal(checkouts.length, 4);
  for (const [, repository = 'drasi-core', revision] of checkouts) assert.equal(revision, locked[repository], repository);
  for (const [, repository, revision] of page.matchAll(/github\.com\/drasi-project\/([\w-]+)\/blob\/([0-9a-f]{40})\//g)) {
    assert.equal(revision, locked[repository], repository);
  }
});

test('the archive command-extraction CLI keeps its CommonJS contract', () => {
  const output = execFileSync('node', ['.github/scripts/extract-doc-commands.js', 'linux', 'prereqs'], { cwd: root, encoding: 'utf8' });
  assert.match(output, /apt-get/);
});
