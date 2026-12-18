import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const lock = JSON.parse(await readFile(path.join(root, 'sources.lock.json'), 'utf8'));

function selected(name, file) {
  if (/^LICENSE(?:\.md)?$/.test(file)) return true;
  if (name.startsWith('tutorials-')) return file === 'README.md' || file.startsWith('tutorials/');
  if (name === 'drasi-server') {
    return file === 'README.md' || file === 'docs/telemetry-configuration.md' ||
      file.startsWith('examples/') && /(?:README\.md|\.ya?ml)$/.test(file);
  }
  return /^docs\/(?:reference\/[^/]+\.md|glossary\.md|identifiers\.md)$/.test(file) ||
    /^lib\/docs\/(?:developer-guide\/(?:README\.md|stockroom\/.+)|computation-graph-maintainers-guide\.md|componentgraph-vs-computationgraph\.md)$/.test(file) ||
    /^components\/(?!legacy\/).+\/(?:README|CONFIGURATION|STANDARD|REACTION-INPUT|DOMAIN-MODEL)\.md$/.test(file) ||
    file === 'components/PLUGINS.md' ||
    /^components\/(?!legacy\/).+\/schemas\/[^/]+\.json$/.test(file);
}

await mkdir(path.join(root, 'sources'), { recursive: true });
const archiveFiles = execFileSync('git', ['-C', root, 'ls-tree', '-r', '-z', '--name-only', lock.archive.revision])
  .toString().split('\0').filter((file) => /^docs\/(?:content|shared-content|data|static|assets)\//.test(file) &&
    !/^docs\/content\/(?:blog|community|media-coverage)\//.test(file));
const archiveHashes = {};
for (const file of archiveFiles) {
  const data = execFileSync('git', ['-C', root, 'show', `${lock.archive.revision}:${file}`], {
    maxBuffer: 128 * 1024 * 1024,
  });
  archiveHashes[file] = createHash('sha256').update(data).digest('hex');
}
await writeFile(path.join(root, 'sources', 'archive.json'), `${JSON.stringify({
  repository: lock.archive.repository, revision: lock.archive.revision, files: archiveHashes,
}, null, 2)}\n`);
console.log(`archive: ${archiveFiles.length} original files pinned to ${lock.archive.revision}`);

for (const [name, source] of Object.entries(lock.repositories)) {
  const checkout = path.resolve(root, source.checkout);
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { maxBuffer: 128 * 1024 * 1024 });
  const revision = git('rev-parse', `${source.revision}^{commit}`).toString().trim();
  if (revision !== source.revision) throw new Error(`${name}: revision must be a full commit ID`);
  const files = git('ls-tree', '-r', '-z', '--name-only', revision).toString().split('\0')
    .filter((file) => file && selected(name, file));
  if (!files.length) throw new Error(`${name}: no documentation at ${revision}`);
  const destination = path.join(root, 'sources', name);
  await mkdir(destination, { recursive: true });
  const hashes = {};
  for (const file of files) {
    const data = git('show', `${revision}:${file}`);
    const output = path.join(destination, file);
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, data);
    hashes[file] = createHash('sha256').update(data).digest('hex');
  }
  async function prune(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) await prune(file);
      else if (!Object.hasOwn(hashes, path.relative(destination, file))) await rm(file);
    }
  }
  await prune(destination);
  await writeFile(path.join(root, 'sources', `${name}.json`), `${JSON.stringify({
    repository: source.repository, revision, files: hashes,
  }, null, 2)}\n`);
  console.log(`${name}: ${files.length} files pinned to ${revision}`);
}
