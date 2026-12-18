import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'cheerio';
import { separateArchiveErrors } from './link-baseline.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const site = JSON.parse(await readFile(path.join(root, 'src/generated/site.json'), 'utf8'));
const output = path.join(root, 'dist');
const files = new Set();
const html = new Map();
const errors = [];
let checkedLinks = 0;

async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) await collect(file);
    else {
      const relative = `/${path.relative(output, file)}`;
      files.add(relative);
      if (relative.endsWith('.html')) {
        const url = relative.replace(/index\.html$/, '');
        const $ = load(await readFile(file, 'utf8'));
        const ids = new Set();
        $('[id], a[name]').each((_, node) => {
          const value = $(node).attr('id') ?? $(node).attr('name');
          if (ids.has(value)) errors.push({ page: url, error: `Duplicate ID: ${value}` });
          ids.add(value);
        });
        html.set(url, { $, ids, relative });
      }
    }
  }
}
await collect(output);

function locate(pathname) {
  if (html.has(pathname)) return html.get(pathname);
  if (!pathname.endsWith('/') && html.has(`${pathname}/`)) return html.get(`${pathname}/`);
  if (files.has(pathname)) return true;
  return undefined;
}

for (const [url, { $ }] of html) {
  $('a[href], img[src], script[src], link[href], iframe[src], source[src]').each((_, node) => {
    const href = $(node).attr('href') ?? $(node).attr('src');
    if (!href || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href)) return;
    const origin = `https://docs.invalid${site.base}${url}`;
    if (!URL.canParse(href, origin)) {
      errors.push({ page: url, href, error: 'Invalid local URL' });
      return;
    }
    const target = new URL(href, origin);
    if (target.origin !== 'https://docs.invalid') return;
    checkedLinks++;
    let pathname = decodeURIComponent(target.pathname);
    if (site.base) {
      if (!pathname.startsWith(`${site.base}/`) && pathname !== site.base) {
        errors.push({ page: url, href, error: `Escapes configured base path ${site.base}` });
        return;
      }
      pathname = pathname.slice(site.base.length) || '/';
    }
    const destination = locate(pathname);
    if (!destination) errors.push({ page: url, href, error: `Missing page or asset: ${pathname}` });
    else if (target.hash && destination !== true && !destination.ids.has(decodeURIComponent(target.hash.slice(1)))) {
      errors.push({ page: url, href, error: `Missing anchor: ${pathname}${target.hash}` });
    }
  });
}

for (const [id, page] of Object.entries(site.pages)) {
  if (id === '404') continue;
  const rendered = html.get(page.url);
  assert.ok(rendered, `Published page missing from build: ${page.url}`);
  const filter = rendered.$('[data-pagefind-filter]').attr('data-pagefind-filter');
  assert.equal(filter, `version:${page.version}`, `Incorrect search scope: ${page.url}`);
  const options = rendered.$('.version-options a');
  assert.equal(options.length, 2, `Missing version choices: ${page.url}`);
  const other = options.filter((_, element) => rendered.$(element).find('strong').text().startsWith(page.version === '0.9' ? '0.10' : '0.9'));
  assert.ok(other.length, `Missing alternate version: ${page.url}`);
}

const bookRoot = '/0.10/drasi-lib/tutorials/developer-guide/';
const book = html.get(bookRoot);
assert.ok(book, 'The developer guide index is missing');
assert.equal(site.bookChapters, Object.values(site.pages).filter((page) => page.book && page.chapter).length);
assert.ok(files.has('/pagefind/pagefind.js'), 'The search index was not built');
if (new URL(site.siteOrigin).hostname === 'drasi.io') {
  assert.ok(files.has('/CNAME'), 'The custom domain was not retained');
} else {
  assert.ok(!files.has('/CNAME'), 'A project deployment must not claim the drasi.io custom domain');
}
assert.ok(![...html.keys()].some((url) => /^\/0\.(?:9|10)\/(?:blog|community|media-coverage)\//.test(url)),
  'Shared sections must not be duplicated into versions');
assert.ok(![...html.keys()].some((url) => url.startsWith('/0.10/reference/components/legacy/')),
  'Retired plugins must not be published as current components');

await mkdir(path.join(root, '.cache'), { recursive: true });
await writeFile(path.join(root, '.cache/link-errors.json'), `${JSON.stringify(errors, null, 2)}\n`);
const baseline = JSON.parse(await readFile(path.join(root, 'scripts/archive-link-baseline.json'), 'utf8'));
const lock = JSON.parse(await readFile(path.join(root, 'sources.lock.json'), 'utf8'));
const { known, regressions } = separateArchiveErrors(errors, baseline, {
  revision: lock.archive.revision, pages: site.pages, base: site.base,
});
await writeFile(path.join(root, '.cache/link-regressions.json'), `${JSON.stringify(regressions, null, 2)}\n`);
if (regressions.length) {
  for (const error of regressions.slice(0, 60)) console.error(`${error.page}: ${error.href ?? ''} ${error.error}`);
  console.error(`${regressions.length} publication errors; complete results in .cache/link-regressions.json`);
  process.exitCode = 1;
} else {
  console.log(`Checked ${html.size} HTML pages and ${checkedLinks} local links, anchors, and assets. No new link errors.`);
}
if (known.length) console.log(`${known.length} pre-existing broken archive references retained in .cache/link-errors.json.`);
