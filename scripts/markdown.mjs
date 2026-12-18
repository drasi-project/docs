import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import GithubSlugger from 'github-slugger';
import { parse as parseYaml } from 'yaml';

const parser = unified().use(remarkParse).use(remarkGfm);

export function parseMarkdown(value) {
  return parser.parse(value);
}

export function textOf(node) {
  return node.value ?? node.children?.map(textOf).join('') ?? '';
}

export function walk(node, visit) {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

export function frontmatter(source) {
  const match = /^(?:\uFEFF)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  return match ? { data: parseYaml(match[1]) ?? {}, body: source.slice(match[0].length) } :
    { data: {}, body: source };
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

export function applyEdits(value, edits) {
  let boundary = value.length;
  for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) {
    if (end > boundary) throw new Error(`Overlapping Markdown edits at ${start}`);
    value = value.slice(0, start) + text + value.slice(end);
    boundary = start;
  }
  return value;
}

export function headingsOf(body) {
  const slugger = new GithubSlugger();
  const headings = [];
  walk(parseMarkdown(body), (node) => {
    if (node.type !== 'heading') return;
    const text = textOf(node).replace(/\s*\{#([^}]+)\}\s*$/, '');
    const generated = slugger.slug(text);
    const explicit = /\{#([^}]+)\}\s*$/.exec(textOf(node))?.[1];
    headings.push({ node, text, slug: explicit ?? generated, generated, depth: node.depth });
  });
  return headings;
}

export function normalizeMarkdown(body) {
  const edits = [];
  const tree = parseMarkdown(body);
  const headings = headingsOf(body);
  const generatedIds = new Set(headings.map(({ generated }) => generated));
  const htmlRanges = [];
  walk(tree, (node) => {
    if (node.type === 'html') htmlRanges.push([node.position.start.offset, node.position.end.offset]);
  });
  const anchors = [...body.matchAll(/<a\s+id=(["'])(.*?)\1\s*>\s*<\/a>/g)]
    .filter((match) => htmlRanges.some(([start, end]) => match.index >= start && match.index < end));
  const rawIds = new Set(anchors.map((match) => match[2]));
  const keptIds = new Set(generatedIds);
  for (const match of anchors) {
    if (keptIds.has(match[2])) edits.push({ start: match.index, end: match.index + match[0].length, text: '' });
    else keptIds.add(match[2]);
  }
  for (const heading of headings) {
    const { node, slug, generated } = heading;
    const raw = body.slice(node.position.start.offset, node.position.end.offset);
    const cleaned = raw.replace(/\s*\{#[^}]+\}(\s*)$/, '$1');
    if (cleaned !== raw) edits.push({
      start: node.position.start.offset, end: node.position.end.offset,
      text: `${slug === generated || rawIds.has(slug) ? '' : `<a id="${escapeHtml(slug)}"></a>\n\n`}${cleaned}`,
    });
  }
  walk(tree, (node) => {
    if (node.type !== 'code') return;
    const start = node.position.start.offset;
    const end = node.position.end.offset;
    if (node.lang === 'mermaid') {
      const source = escapeHtml(node.value);
      edits.push({ start, end, text:
        `<figure class="drasi-diagram">\n<pre data-mermaid-source hidden>${source}</pre>\n` +
        `<div data-mermaid-output aria-label="Diagram"></div>\n` +
        `<details><summary>Diagram source</summary><pre><code>${source}</code></pre></details>\n</figure>` });
    } else {
      const raw = body.slice(start, end);
      const match = /^(`{3,}|~{3,})([^\n]*)\{#([^}]+)\}[^\n]*\n/.exec(raw);
      if (match) edits.push({ start, end, text:
        `<div id="${escapeHtml(match[3])}" class="documented-command">\n\n` +
        raw.replace(match[0], `${match[1]}${match[2].trimEnd()}\n`) + '\n\n</div>' });
    }
  });
  return applyEdits(body, edits);
}

export function rewriteMarkdown(body, rewrite) {
  const edits = [];
  walk(parseMarkdown(body), (node) => {
    if (['link', 'image', 'definition'].includes(node.type)) {
      const url = rewrite(node.url);
      const start = node.position.start.offset;
      const raw = body.slice(start, node.position.end.offset);
      if (node.type === 'link' && raw === node.url) {
        edits.push({ start, end: node.position.end.offset, text: `<${url}>` });
        return;
      }
      if (url === node.url) return;
      const minimum = node.type === 'definition' ? raw.indexOf(']:') + 2 :
        raw.includes('](') ? raw.lastIndexOf('](') + 2 : 0;
      const offset = raw.indexOf(node.url, minimum);
      if (offset < 0) throw new Error(`Cannot locate Markdown link destination: ${node.url}`);
      edits.push({ start: start + offset, end: start + offset + node.url.length, text: url });
    } else if (node.type === 'html') {
      const value = node.value.replace(/\b(href|src|poster)\s*=\s*(["'])(.*?)\2/gi,
        (_, name, quote, url) => `${name}=${quote}${escapeHtml(rewrite(url.replaceAll('&amp;', '&')))}${quote}`);
      if (value !== node.value) edits.push({
        start: node.position.start.offset, end: node.position.end.offset, text: value,
      });
    }
  });
  return applyEdits(body, edits);
}

export function splitSections(body, depth) {
  const headings = headingsOf(body).filter((heading) => heading.depth === depth);
  return headings.map((heading, index) => ({
    ...heading,
    body: body.slice(heading.node.position.end.offset,
      headings[index + 1]?.node.position.start.offset ?? body.length).trim(),
    start: heading.node.position.start.offset,
    end: headings[index + 1]?.node.position.start.offset ?? body.length,
  }));
}

export function demoteHeadings(body, decrease) {
  const edits = headingsOf(body).map(({ node, depth }) => ({
    start: node.position.start.offset,
    end: node.position.start.offset + depth,
    text: '#'.repeat(Math.max(2, depth - decrease)),
  }));
  return applyEdits(body, edits);
}
