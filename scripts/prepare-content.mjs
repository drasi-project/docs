import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { slug } from 'github-slugger';
import {
  demoteHeadings, frontmatter, headingsOf, normalizeMarkdown,
  parseMarkdown, rewriteMarkdown, splitSections, walk,
} from './markdown.mjs';
import { archiveAliases, compileLegacy } from './legacy.mjs';
import { publishBook } from './publication.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const lock = JSON.parse(await readFile(path.join(root, 'sources.lock.json'), 'utf8'));
const siteOrigin = new URL(process.env.SITE_URL ?? 'https://drasi.io').origin;
const base = `/${(process.env.BASE_PATH ?? '').replace(/^\/|\/$/g, '')}`.replace(/\/$/, '');
const contentDirectory = path.join(root, 'src/content/docs');
const publicDirectory = path.join(root, 'public');
const generatedDirectory = path.join(root, 'src/generated');
const withBase = (url) => /^(?:[a-z]+:|\/\/|#)/i.test(url) ? url : `${base}${url}`;
const pages = [];
const byId = new Map();
const sourceRoutes = new Map();
const legacyRoutes = new Map();
const assets = new Map();
const report = { sourceFiles: {}, pages: {}, archivePages: 0, bookChapters: 0, redirects: {}, omitted: [], missingGlossaryTerms: [] };
const sharedSections = new Set(['blog', 'community', 'media-coverage']);
const mounts = ['getting-started', 'building-comfort', 'high-risk-containers', 'curbside-pickup', 'otel-observability'];
const glossary = parseYaml(await readFile(path.join(root, 'docs/data/glossary.yaml'), 'utf8'));
const includes = new Map();

async function filesIn(directory) {
  const result = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await filesIn(file));
    else if (entry.isFile()) result.push(file);
  }
  return result;
}

for (const file of await filesIn(path.join(root, 'docs/shared-content'))) {
  includes.set(`/shared-content/${path.relative(path.join(root, 'docs/shared-content'), file)}`,
    await readFile(file, 'utf8'));
}

for (const name of ['archive', ...Object.keys(lock.repositories)]) {
  const manifest = JSON.parse(await readFile(path.join(root, `sources/${name}.json`), 'utf8'));
  const expected = name === 'archive' ? lock.archive : lock.repositories[name];
  if (manifest.repository !== expected.repository || manifest.revision !== expected.revision) {
    throw new Error(`${name}: source lock and snapshot disagree; run npm run sync:sources`);
  }
  for (const [file, hash] of Object.entries(manifest.files)) {
    const data = await readFile(name === 'archive' ? path.join(root, file) : path.join(root, 'sources', name, file));
    if (createHash('sha256').update(data).digest('hex') !== hash) {
      throw new Error(`${name}/${file}: pinned source has changed; do not edit snapshots or 0.9 sources`);
    }
  }
  report.sourceFiles[name] = Object.keys(manifest.files).length;
}

function route(id) {
  return id === 'index' ? '/' : `/${id.replace(/\/index$/, '')}/`;
}

function pageId(file) {
  return file.replace(/\.(?:md|mdx)$/i, '').replace(/(?:^|\/)_?index$/, '') || 'index';
}

function sourceKey(source, file) {
  return `${source}:${path.posix.normalize(file)}`;
}

function sourceUrl(source, file) {
  const info = source === 'archive' ? lock.archive : lock.repositories[source];
  return `https://github.com/${info.repository}/blob/${info.revision}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

function addPage(page) {
  if (byId.has(page.id)) throw new Error(`Duplicate page: ${page.id}`);
  page.url = route(page.id);
  page.title = String(page.data.title ?? headingsOf(page.body)[0]?.text ?? page.id);
  page.version = page.id.startsWith('0.9') ? '0.9' : page.id.startsWith('0.10') ? '0.10' : undefined;
  page.product = page.data.product ?? page.id.split('/').find((part) =>
    ['drasi-lib', 'drasi-server', 'drasi-kubernetes'].includes(part)) ?? 'shared';
  page.draft = page.data.draft === true;
  pages.push(page);
  byId.set(page.id, page);
  if (page.source && page.file && !sourceRoutes.has(sourceKey(page.source, page.file))) {
    sourceRoutes.set(sourceKey(page.source, page.file), { page, anchors: new Map() });
  }
}

async function addAsset(source, file, virtual, output) {
  if (/\.(?:md|mdx)$/i.test(file)) return;
  if (/\/(?:node_modules|target|\.git)\//.test(file)) throw new Error(`Unexpected build artifact: ${file}`);
  const key = sourceKey(source, virtual);
  if (assets.has(key)) throw new Error(`Duplicate asset: ${key}`);
  assets.set(key, output);
  const destination = path.join(publicDirectory, output);
  await mkdir(path.dirname(destination), { recursive: true });
  await copyFile(file, destination);
}

for (const directory of [contentDirectory, publicDirectory, generatedDirectory]) {
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });
}

const archiveRoot = path.join(root, 'docs/content');
for (const file of await filesIn(archiveRoot)) {
  const relative = path.relative(archiveRoot, file);
  const shared = sharedSections.has(relative.split('/')[0]);
  const id = pageId(relative);
  if (/\.(?:md|mdx)$/i.test(file)) {
    const parsed = frontmatter(await readFile(file, 'utf8'));
    const target = id === 'index' ? '0.9' : shared ? id : `0.9/${id}`;
    addPage({
      id: target, data: parsed.data, body: parsed.body, legacy: true, source: 'archive',
      file: `docs/content/${relative}`, virtual: relative,
    });
    legacyRoutes.set(route(id), target);
  } else {
    const output = shared ? relative : `0.9/${relative}`;
    await addAsset('archive', file, `docs/content/${relative}`, output);
    if (!shared) {
      const compatibility = path.join(publicDirectory, relative);
      await mkdir(path.dirname(compatibility), { recursive: true });
      await copyFile(file, compatibility);
    }
    if (/\.(?:sql|ya?ml|json|txt|sh)$/.test(relative)) {
      includes.set(`content/${relative}`, await readFile(file, 'utf8'));
    }
  }
}
for (const name of ['MatchedOrders-Flink.sql', 'DelayedOrders-Flink.sql', 'DelayedOrders-Drasi.yaml']) {
  const file = `content/drasi-kubernetes/tutorials/curbside-pickup/${name}`;
  if (!includes.has(file)) throw new Error(`Missing archived SQL comparison example: ${file}`);
  includes.set(`content/tutorials/curbside-pickup/${name}`, includes.get(file));
}

for (const file of await filesIn(path.join(root, 'docs/static'))) {
  const relative = path.relative(path.join(root, 'docs/static'), file);
  if (relative.startsWith('js/')) continue;
  if (relative === 'CNAME') {
    if (new URL(siteOrigin).hostname === (await readFile(file, 'utf8')).trim()) {
      await copyFile(file, path.join(publicDirectory, relative));
    }
    continue;
  }
  await addAsset('archive', file, relative, `0.9/${relative}`);
  const compatibility = path.join(publicDirectory, relative);
  await mkdir(path.dirname(compatibility), { recursive: true });
  await copyFile(file, compatibility);
}
await copyFile(path.join(root, 'docs/assets/icons/logo.svg'), path.join(publicDirectory, 'drasi.svg'));

for (const version of ['0.9', '0.10']) {
  const source = `tutorials-${version}`;
  const tutorialRoot = path.join(root, 'sources', source);
  for (const name of mounts) {
    const mount = `drasi-server/${version === '0.9' && name === 'getting-started' ? '' : 'tutorials/'}${name}`;
    const directory = path.join(tutorialRoot, 'tutorials', name);
    for (const file of await filesIn(directory)) {
      const relative = path.relative(directory, file);
      if (relative === 'README.md' || relative.startsWith('webui/') || relative.endsWith('.html')) continue;
      const virtual = `${mount}/${relative}`;
      if (/\.(?:md|mdx)$/i.test(file)) {
        const id = `${version}/${pageId(virtual)}`;
        if (byId.has(id)) {
          report.omitted.push({ source, file: `tutorials/${name}/${relative}`, reason: 'Local Hugo content takes precedence', id });
          continue;
        }
        const parsed = frontmatter(await readFile(file, 'utf8'));
        addPage({
          id, data: parsed.data, body: parsed.body, legacy: true, source,
          file: `tutorials/${name}/${relative}`, virtual,
        });
        if (version === '0.9') legacyRoutes.set(`/${pageId(virtual)}/`, id);
      } else {
        await addAsset(source, file, `tutorials/${name}/${relative}`, `${version}/${virtual}`);
      }
    }
  }
}

const bookFile = 'lib/docs/developer-guide/README.md';
const book = publishBook(await readFile(path.join(root, 'sources/drasi-core', bookFile), 'utf8'),
  lock.repositories['drasi-core'].revision);
const bookHeadings = headingsOf(book);
const bookSegments = bookHeadings.filter(({ depth, text }) =>
  depth === 2 && /^(?:Part [IVX]+|Appendix [A-D])/.test(text) ||
  depth === 3 && /^\d+\.\s/.test(text));
const bookRoot = '0.10/drasi-lib/tutorials/developer-guide';
const bookMap = new Map();
const bookPages = [];
for (let index = 0; index < bookSegments.length; index++) {
  const heading = bookSegments[index];
  const number = /^(\d+)\.\s/.exec(heading.text)?.[1];
  const suffix = number ? `${number.padStart(2, '0')}-${slug(heading.text.replace(/^\d+\.\s*/, ''))}` :
    /^Appendix/.test(heading.text) ? slug(heading.text) :
    `part-${slug(heading.text.replace(/^Part\s+([IVX]+)\s*[-–—]\s*/, '$1-'))}`;
  const id = `${bookRoot}/${suffix}`;
  const end = bookSegments[index + 1]?.node.position.start.offset ?? book.length;
  const original = book.slice(heading.node.position.end.offset, end).trim();
  const body = demoteHeadings(original, heading.depth - 1);
  const page = {
    id, body, data: { title: heading.text, section: 'tutorial' }, source: 'drasi-core', file: bookFile,
    book: true, bookNumber: number ? Number(number) : undefined, originalStart: heading.node.position.start.offset, originalEnd: end,
  };
  addPage(page);
  bookPages.push(page);
  const localHeadings = headingsOf(body);
  bookMap.set(heading.slug, { page, anchor: '' });
  const originalHeadings = bookHeadings.filter(({ node }) =>
    node.position.start.offset > heading.node.position.start.offset && node.position.start.offset < end);
  if (localHeadings.length !== originalHeadings.length) throw new Error(`Headings lost while splitting ${heading.text}`);
  originalHeadings.forEach((originalHeading, ordinal) =>
    bookMap.set(originalHeading.slug, { page, anchor: localHeadings[ordinal].slug }));
}
const firstPart = bookSegments[0].node.position.start.offset;
const contents = bookHeadings.find(({ depth, text }) => depth === 2 && text === 'Contents');
const intro = book.slice(bookHeadings[0].node.position.end.offset, contents?.node.position.start.offset ?? firstPart).trim();
addPage({
  id: bookRoot, body: intro, data: { title: 'The DrasiLib developer guide', section: 'tutorial' },
  source: 'drasi-core', file: bookFile, book: true,
});
const introPage = byId.get(bookRoot);
for (const heading of bookHeadings.filter(({ node }) => node.position.start.offset < firstPart)) {
  bookMap.set(heading.slug, { page: introPage, anchor: '' });
}
walk(parseMarkdown(book), (node) => {
  if (node.type !== 'html') return;
  for (const match of node.value.matchAll(/\bid=["']([^"']+)["']/g)) {
    const position = node.position.start.offset + match.index;
    const next = bookPages.find((page) => page.originalStart > position &&
      !book.slice(node.position.end.offset, page.originalStart).trim());
    const owner = next ?? bookPages.find((page) => page.originalStart <= position && page.originalEnd > position);
    if (owner) bookMap.set(match[1], { page: owner, anchor: next ? '' : match[1] });
  }
});
sourceRoutes.set(sourceKey('drasi-core', bookFile), { page: introPage, anchors: bookMap });
report.bookChapters = bookPages.filter((page) => page.bookNumber).length;
if (!report.bookChapters) throw new Error('No numbered chapters found in the developer guide');
if (bookPages.filter((page) => page.bookNumber).some((page, index) => page.bookNumber !== index + 1)) {
  throw new Error('A numbered chapter is missing or out of sequence in the developer guide');
}

let currentPart;
for (const page of bookPages) {
  if (page.data.title.startsWith('Part ')) currentPart = page;
  else if (page.bookNumber && currentPart) {
    currentPart.body += `\n\n- [${page.title}](${route(page.id)})`;
  }
}
introPage.body += '\n\n## Read the guide\n\n' + bookPages.filter((page) =>
  page.data.title.startsWith('Part ') || page.data.title.startsWith('Appendix ')).map((page) =>
  `- [${page.title}](${route(page.id)})`).join('\n');
const readingOrder = [introPage, ...bookPages];
for (let index = 0; index < readingOrder.length; index++) {
  const page = readingOrder[index];
  page.data.prev = index ? { label: readingOrder[index - 1].title, link: withBase(route(readingOrder[index - 1].id)) } : false;
  page.data.next = index + 1 < readingOrder.length ?
    { label: readingOrder[index + 1].title, link: withBase(route(readingOrder[index + 1].id)) } : false;
}
for (const file of await filesIn(path.join(root, 'sources/drasi-core'))) {
  const relative = path.relative(path.join(root, 'sources/drasi-core'), file);
  if (!relative.endsWith('.md') || relative === bookFile || /\/stockroom\//.test(relative)) continue;
  let id;
  if (relative === 'docs/reference/README.md') id = '0.10/reference';
  else if (relative.startsWith('docs/reference/')) id = `0.10/reference/${pageId(relative.slice('docs/reference/'.length))}`;
  else if (relative === 'docs/glossary.md') id = '0.10/reference/glossary';
  else if (relative === 'docs/identifiers.md') id = '0.10/reference/identifiers';
  else if (relative.startsWith('components/')) id = `0.10/reference/${pageId(relative).toLowerCase()}`;
  else if (relative.endsWith('computation-graph-maintainers-guide.md')) id = '0.10/drasi-lib/explanation/maintainers-guide';
  else if (relative.endsWith('componentgraph-vs-computationgraph.md')) id = '0.10/concepts/component-and-computation-graphs';
  else continue;
  if (id.endsWith('/readme')) id = id.slice(0, -7);
  if (id === '0.10/reference/index') id = '0.10/reference';
  const body = await readFile(file, 'utf8');
  const firstHeading = headingsOf(body)[0];
  if (!firstHeading) throw new Error(`${relative}: imported reference has no title`);
  addPage({
    id, source: 'drasi-core', file: relative,
    data: {
      title: firstHeading.text,
      section: /\/(?:explanation|concepts)\//.test(id) ? 'explanation' : 'reference',
      weight: id === '0.10/concepts/component-and-computation-graphs' ? 100 : undefined,
    },
    body: `<a id="${firstHeading.slug}"></a>\n\n${body.slice(firstHeading.node.position.end.offset).trim()}`,
  });
}

const serverReadme = await readFile(path.join(root, 'sources/drasi-server/README.md'), 'utf8');
const serverSections = splitSections(serverReadme, 2);
const serverMap = new Map();
const serverSectionIds = {
  'Quick Start': 'tutorials/first-graph',
  'Installation': 'how-to/build-from-source',
  'Running Drasi Server': 'how-to/run-the-server',
  'Instances': 'explanation/instances',
  'Configuration Reference': 'reference/configuration',
  'REST API': 'reference/rest-api',
  'Web UI': 'how-to/use-the-web-ui',
  'Docker Deployment': 'how-to/run-in-a-container',
  'Troubleshooting': 'how-to/troubleshooting',
  'Building from Source': 'how-to/development-builds',
  'License': 'reference/license',
  'Related Projects': 'reference/related-projects',
  'Support': 'how-to/get-help',
};
for (const section of serverSections) {
  if (section.text === 'Table of Contents') continue;
  const suffix = serverSectionIds[section.text];
  if (!suffix) throw new Error(`Classify the Server README section before publishing: ${section.text}`);
  const page = {
    id: `0.10/drasi-server/${suffix}`, body: section.body, source: 'drasi-server', file: 'README.md',
    data: { title: section.text === 'Quick Start' ? 'Run your first graph' : section.text,
      section: suffix.startsWith('tutorials/') ? 'tutorial' : suffix.split('/')[0] },
  };
  if (section.text === 'Quick Start') {
    page.body = 'First [get matching source](/0.10/how-to/get-the-source/) and complete the ' +
      '[Server build](/0.10/drasi-server/how-to/build-from-source/). Run the commands below from `drasi-server/`.\n\n' +
      section.body.replace('host: 0.0.0.0', 'host: 127.0.0.1')
        .replace('cargo run -- --config', 'cargo run --locked -- --config');
  }
  addPage(page);
  serverMap.set(section.slug, { page, anchor: '' });
  const originalHeadings = headingsOf(serverReadme).filter(({ node }) =>
    node.position.start.offset > section.start && node.position.start.offset < section.end);
  const local = headingsOf(section.body);
  originalHeadings.forEach((heading, index) => serverMap.set(heading.slug, { page, anchor: local[index]?.slug ?? heading.slug }));
}
sourceRoutes.set(sourceKey('drasi-server', 'README.md'), {
  page: byId.get('0.10/drasi-server/tutorials/first-graph'), anchors: serverMap,
});

for (const file of await filesIn(path.join(root, 'content'))) {
  const relative = path.relative(path.join(root, 'content'), file);
  if (!/\.(?:md|mdx)$/i.test(file)) {
    await addAsset('authored', file, `content/${relative}`, relative);
    continue;
  }
  const parsed = frontmatter(await readFile(file, 'utf8'));
  addPage({ id: pageId(relative), body: parsed.body, data: parsed.data, authored: true, file: `content/${relative}`,
    extension: path.extname(relative) });
}

for (const child of [...pages].filter((page) => page.version === '0.9' && !page.draft)) {
  let id = path.posix.dirname(child.id);
  while (id !== '.' && id !== '0.9') {
    if (!byId.has(id)) {
      const name = id.split('/').at(-1).replaceAll('-', ' ');
      addPage({ id, body: '', synthetic: true, data: { title: name[0].toUpperCase() + name.slice(1) } });
      legacyRoutes.set(`/${id.slice(4)}/`, id);
    }
    id = path.posix.dirname(id);
  }
}
for (const page of pages.filter((page) => page.synthetic)) {
  page.body = pages.filter((child) => !child.draft && path.posix.dirname(child.id) === page.id)
    .map((child) => `- [${child.title}](${child.url})`).join('\n');
}
for (const [from, id] of archiveAliases(byId.keys())) {
  if (!legacyRoutes.has(from)) legacyRoutes.set(from, id);
}
const sourceInstructions = byId.get('0.10/how-to/get-the-source');
if (!sourceInstructions) throw new Error('Current tutorials require the matching-source instructions page');
sourceRoutes.set(sourceKey('tutorials-0.10', 'README.md'), {
  page: sourceInstructions,
  anchors: new Map([['getting-drasi-server', { page: sourceInstructions, anchor: '' }]]),
});

function lookupSource(source, file) {
  const candidates = [file, `${file}.md`, `${file}/_index.md`, `${file}/index.md`, `${file}/README.md`];
  for (const candidate of candidates) {
    const found = sourceRoutes.get(sourceKey(source, candidate));
    if (found) return found;
  }
}

function resolveLegacyRef(page, value) {
  const [rawFile, anchor] = value.split('#');
  const file = rawFile.replace(/^\/|\/$/g, '');
  const exact = byId.get(`${page.version}/${pageId(file)}`) ?? byId.get(pageId(file));
  if (exact) return `${exact.url}${anchor ? `#${anchor}` : ''}`;
  const matches = pages.filter((candidate) => candidate.version === page.version &&
    (candidate.virtual === file || candidate.id.endsWith(`/${file}`) ||
      path.posix.dirname(candidate.virtual ?? '').endsWith(`/${file}`)));
  if (matches.length !== 1) throw new Error(`${page.file}: ambiguous or missing Hugo ref ${value}`);
  return `${matches[0].url}${anchor ? `#${anchor}` : ''}`;
}

function rewriteUrl(page, raw) {
  if (!raw || /^(?:mailto:|tel:|data:|javascript:|https?:\/\/(?!drasi\.io(?:\/|$))|\/\/)/i.test(raw)) return raw;
  const url = raw.replace(/^https?:\/\/drasi\.io/, '');
  const split = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(url);
  const [, pathname, query = '', hash = ''] = split;
  const anchor = decodeURIComponent(hash.slice(1));
  if (pathname.startsWith(`${base}/0.9/`) || pathname.startsWith(`${base}/0.10/`) ||
    pathname.startsWith('/0.9/') || pathname.startsWith('/0.10/')) {
    return pathname.startsWith(base) && base ? url : withBase(url);
  }
  if (!pathname) {
    const mapped = sourceRoutes.get(sourceKey(page.source, page.file))?.anchors.get(anchor);
    return mapped ? `${withBase(mapped.page.url)}${query}${mapped.anchor ? `#${mapped.anchor}` : ''}` : url;
  }
  if (page.authored) {
    if (pathname.startsWith('/')) return withBase(url);
    const file = path.posix.normalize(path.posix.join(path.posix.dirname(page.file), pathname));
    const image = assets.get(sourceKey('authored', file));
    if (image) return `${withBase(`/${image}`)}${query}${hash}`;
    const other = byId.get(pageId(file.replace(/^content\//, '')));
    if (other) return `${withBase(other.url)}${query}${hash}`;
    const resolved = new URL(url, `https://docs.invalid${page.url}`);
    return withBase(`${resolved.pathname}${resolved.search}${resolved.hash}`);
  }
  if (pathname.startsWith('/')) {
    const oldPath = pathname.replace(/^\/docs\/content\//, '/');
    const old = legacyRoutes.get(`/${oldPath.replace(/^\/|\/$/g, '')}/`);
    if (old) {
      const movedQueryFunction = old === '0.9/reference/query-language' && anchor.startsWith('drasi');
      const target = movedQueryFunction ? `${old}/drasi-custom-functions` : old;
      const next = page.version === '0.10' ? target.replace(/^0\.9/, '0.10') : target;
      const exact = byId.get(next);
      return `${withBase(route(exact ? next : target))}${query}${hash}`;
    }
    const asset = assets.get(sourceKey('archive', pathname.slice(1))) ??
      assets.get(sourceKey('archive', `docs/content/${pathname.slice(1)}`));
    if (asset) return `${withBase(`/${asset}`)}${query}${hash}`;
    if (page.version === '0.9' && !sharedSections.has(pathname.split('/')[1])) {
      return `${withBase(`/0.9${oldPath}`)}${query}${hash}`;
    }
    return withBase(url);
  }
  const sourceFile = path.posix.normalize(path.posix.join(path.posix.dirname(page.file), pathname));
  const asset = assets.get(sourceKey(page.source, sourceFile));
  if (asset) return `${withBase(`/${asset}`)}${query}${hash}`;
  const linked = lookupSource(page.source, sourceFile.replace(/\/$/, ''));
  if (linked) {
    const mapped = linked.anchors.get(anchor);
    return `${withBase(mapped?.page.url ?? linked.page.url)}${query}${mapped ?
      mapped.anchor ? `#${mapped.anchor}` : '' : hash}`;
  }
  if (page.legacy) {
    const virtual = path.posix.normalize(path.posix.join(path.posix.dirname(page.virtual), pathname));
    const key = pageId(virtual).replace(/\/$/, '');
    const target = byId.get(`${page.version}/${key}`) ?? byId.get(key);
    if (target) return `${withBase(target.url)}${query}${hash}`;
  }
  const external = sourceUrl(page.source, sourceFile);
  return `${path.posix.extname(sourceFile) ? external : external.replace('/blob/', '/tree/')}${query}${hash}`;
}

for (const page of pages) {
  let body = page.body;
  if (page.legacy) {
    body = compileLegacy(body, {
      glossary, filename: page.file,
      include(file) {
        if (!includes.has(file)) throw new Error(`${page.file}: missing include ${file}`);
        return includes.get(file);
      },
      resolveRef: (value) => resolveLegacyRef(page, value),
      onMissingTerm: (term) => report.missingGlossaryTerms.push({ file: page.file, term }),
    });
    if (page.id === '0.9/reference/query-language/drasi-custom-functions') {
      const heading = headingsOf(body).find(({ slug }) => slug === 'drasilineargradient');
      if (!heading) throw new Error('The archived linearGradient heading is missing');
      body = `${body.slice(0, heading.node.position.start.offset)}<a id="drasilinearGradient"></a>\n\n` +
        body.slice(heading.node.position.start.offset);
    }
    if (page.virtual.endsWith('_index.md') && page.data.no_list !== true) {
      const children = pages.filter((candidate) => candidate !== page && !candidate.draft &&
        path.posix.dirname(candidate.id) === page.id);
      if (children.length) body += '\n\n## In this section\n\n' +
        children.sort((a, b) => page.id === 'blog' ?
          new Date(b.data.date ?? 0) - new Date(a.data.date ?? 0) :
          (a.data.weight ?? 100) - (b.data.weight ?? 100) || a.title.localeCompare(b.title))
          .map((child) => `- [${child.title}](${child.data.external_url ?? child.url})` +
            `${child.data.date ? ` (${String(child.data.date).slice(0, 10)})` : ''}` +
            `${child.data.description ? ` — ${String(child.data.description).trim()}` : ''}`).join('\n');
    }
  }
  body = normalizeMarkdown(body);
  body = rewriteMarkdown(body, (url) => rewriteUrl(page, url));
  const related = page.data.related ? Object.values(page.data.related).flat().map((entry) => ({
    label: entry.title ?? entry.label, href: rewriteUrl(page, entry.url ?? entry.href),
  })).filter((entry) => entry.label && entry.href) : undefined;
  const metadata = {
    title: page.title,
    description: page.data.description ? String(page.data.description).trim() :
      page.book ? `The DrasiLib developer guide: ${page.title}.` : undefined,
    docsVersion: page.version, product: page.product,
    draft: page.draft,
    template: page.data.template ?? 'doc',
    pagefind: page.data.pagefind,
    published: page.data.date ? String(page.data.date).slice(0, 10) : undefined,
    externalUrl: page.data.external_url,
    authors: page.data.author ? [String(page.data.author)] : page.data.authors,
    readMinutes: Math.max(1, Math.ceil(body.replace(/<[^>]*>/g, '').split(/\s+/).length / 220)),
    hero: page.data.hero ? { ...page.data.hero, actions: page.data.hero.actions?.map((action) =>
      ({ ...action, link: withBase(action.link) })) } : undefined,
    tableOfContents: page.data.tableOfContents ?? { minHeadingLevel: 2, maxHeadingLevel: 3 },
    sourceUrl: page.data.sourceUrl ?? (page.source ? sourceUrl(page.source, page.file) : undefined),
    sourceRevision: page.source ? (page.source === 'archive' ? lock.archive.revision : lock.repositories[page.source].revision) : undefined,
    editUrl: page.authored ? `https://github.com/drasi-project/docs/edit/main-cg/${page.file}` :
      page.source && page.source !== 'archive' ?
        `https://github.com/${lock.repositories[page.source].repository}/edit/main-cg/${page.file}` : false,
    prev: page.data.prev ?? false, next: page.data.next ?? false,
    section: page.data.section, related: related?.length ? related : undefined,
    sidebar: { hidden: true },
    head: page.data.head,
  };
  for (const key of Object.keys(metadata)) if (metadata[key] === undefined) delete metadata[key];
  const destination = path.join(contentDirectory, `${page.id}${page.extension ?? '.md'}`);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, `---\n${stringifyYaml(metadata, { lineWidth: 0, defaultStringType: 'QUOTE_DOUBLE' })}---\n\n${body.trim()}\n`);
  if (!page.draft) {
    const weight = Number(page.data.weight);
    report.pages[page.id] = { title: page.title, url: page.url, version: page.version ?? 'shared',
      product: page.product, section: page.data.section, book: !!page.book, chapter: page.bookNumber ?? null,
      order: Number.isFinite(weight) && weight > 0 ? weight : null, source: page.source, file: page.file };
    if (page.version === '0.9') report.archivePages++;
  }
}

function addRedirect(from, to) {
  const old = from.replace(/\/$/, '') || '/';
  if (old === '/' || Object.values(report.pages).some((page) => page.url.replace(/\/$/, '') === old)) return;
  if (report.redirects[old] && report.redirects[old] !== to) throw new Error(`Conflicting redirect: ${old}`);
  report.redirects[old] = to;
}
for (const [from, id] of legacyRoutes) {
  if (!byId.get(id)?.draft) addRedirect(from, route(id));
}
for (const page of pages.filter((page) => page.version === '0.9' && !page.draft)) {
  for (const alias of page.data.aliases ?? []) addRedirect(alias, page.url);
  if (page.id.startsWith('0.9/drasi-server/getting-started')) {
    addRedirect(page.url.replace('/0.9/drasi-server/getting-started', '/drasi-server/tutorials/getting-started'), page.url);
    addRedirect(page.url.replace('/0.9/drasi-server/getting-started', '/0.9/drasi-server/tutorials/getting-started'), page.url);
  }
}
await writeFile(path.join(generatedDirectory, 'site.json'), `${JSON.stringify({ base, siteOrigin, ...report }, null, 2)}\n`);
console.log(`Prepared ${Object.keys(report.pages).length} pages: ${report.archivePages} archived, ` +
  `${report.bookChapters} book chapters, ${Object.keys(report.redirects).length} old URL redirects.`);
