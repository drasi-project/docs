import { escapeHtml, parseMarkdown, walk, applyEdits } from './markdown.mjs';
import { slug } from 'github-slugger';

let tooltipNumber = 0;

export function shortcodeArguments(value) {
  const named = {};
  const positional = [];
  const pattern = /(?:(\w+)\s*=\s*)?("(?:\\.|[^"])*"|'(?:\\.|[^'])*'|[^\s]+)/g;
  for (const match of value.matchAll(pattern)) {
    const raw = match[2];
    const text = /^["']/.test(raw) ? raw.slice(1, -1) : raw;
    if (match[1]) named[match[1]] = text;
    else positional.push(text);
  }
  return { named, positional };
}

function fence(value, language = '') {
  const backticks = Math.max(3, ...[...value.matchAll(/`+/g)].map((match) => match[0].length + 1));
  const marker = '`'.repeat(backticks);
  return `\n\n${marker}${language}\n${value.trim()}\n${marker}\n\n`;
}

export function compileLegacy(body, { glossary, include, resolveRef, filename = 'Markdown', stack = [], onMissingTerm }) {
  const protectedCode = [];
  const codeEdits = [];
  const codeRanges = [];
  const linkRanges = [];
  walk(parseMarkdown(body), (node) => {
    if (node.type === 'link') linkRanges.push([node.position.start.offset, node.position.end.offset]);
    if (node.type === 'code' || node.type === 'inlineCode') {
      const start = node.position.start.offset;
      const end = node.position.end.offset;
      codeRanges.push([start, end]);
      const index = protectedCode.push(body.slice(start, end)) - 1;
      codeEdits.push({ start, end, text: `DRASICODEPLACEHOLDER${index}END` });
    }
  });
  for (const match of body.matchAll(/\{\{([<%])\s*term\b([\s\S]*?)([>%]\}\})/g)) {
    if (linkRanges.some(([start, end]) => match.index >= start && match.index < end) &&
      !codeRanges.some(([start, end]) => match.index >= start && match.index < end)) {
      codeEdits.push({ start: match.index, end: match.index + match[0].length,
        text: `{{${match[1]} term${match[2]} link=false ${match[3]}` });
    }
  }
  body = applyEdits(body, codeEdits);
  const token = /\{\{[<%]-?\s*(\/?[\w-]+)([\s\S]*?)-?[>%]\}\}/g;
  const tokens = [...body.matchAll(token)];
  let cursor = 0;

  function renderRange(start, stopName) {
    let result = '';
    let position = start;
    while (cursor < tokens.length) {
      const match = tokens[cursor++];
      result += body.slice(position, match.index);
      const name = match[1];
      position = match.index + match[0].length;
      if (name.startsWith('/')) {
        if (name.slice(1) !== stopName) throw new Error(`${filename}: unmatched ${name}`);
        return { result, end: position };
      }
      const { named, positional } = shortcodeArguments(match[2]);
      const inner = ['tabpane', 'tab', 'alert', 'scrollable-code'].includes(name) &&
        !(name === 'scrollable-code' && named.file) ? renderRange(position, name) : undefined;
      if (inner) position = inner.end;
      switch (name) {
        case 'read': {
          const file = named.file ?? positional[0];
          if (!file || stack.includes(file)) throw new Error(`${filename}: invalid or cyclic include ${file}`);
          result += compileLegacy(`\n${include(file)}\n`, {
            glossary, include, resolveRef, filename, stack: [...stack, file], onMissingTerm,
          });
          break;
        }
        case 'term': {
          const name = named.term ?? positional[0];
          const label = named.display ?? positional[1] ?? name;
          const term = glossary.terms.find((entry) => [entry.term, ...(entry.aliases ?? [])]
            .some((value) => value.toLowerCase() === name?.toLowerCase()));
          if (!term) {
            onMissingTerm?.(name);
            result += `<span class="glossary-term-missing">${escapeHtml(label)}</span>`;
            break;
          }
          const id = `glossary-tooltip-${tooltipNumber++}`;
          const tag = named.link === 'false' ? 'span' : 'a';
          const href = tag === 'a' ? ` href="/reference/glossary/#term-${slug(term.term)}"` : '';
          result += `<${tag} class="glossary-term"${href} aria-describedby="${id}">${escapeHtml(label)}` +
            `<span class="glossary-tooltip" id="${id}" role="tooltip"><strong>${escapeHtml(term.term)}</strong>` +
            `<span>${escapeHtml(term.short)}</span></span></${tag}>`;
          break;
        }
        case 'glossary-terms': {
          result += glossary.terms.map((term) => {
            const related = (term.related ?? []).map((link) => `[${link.title}](${link.url})`);
            const aliases = term.aliases?.length ? `\n\nAlso called: ${term.aliases.join(', ')}.` : '';
            const seeAlso = term.see_also?.length ? `\n\nSee also: ${term.see_also.map((name) => {
              const found = glossary.terms.find((candidate) => [candidate.term, ...(candidate.aliases ?? [])]
                .some((value) => value.toLowerCase() === name.toLowerCase()));
              if (!found) {
                onMissingTerm?.(name);
                return name;
              }
              return `[${name}](#term-${slug(found.term)})`;
            }).join(', ')}.` : '';
            const ids = [...new Set([term.term, ...(term.aliases ?? [])].map((name) => `term-${slug(name)}`))];
            return `\n\n${ids.map((id) => `<a id="${id}"></a>`).join('\n')}\n\n## ${term.term}\n\n${term.definition}` +
              `${aliases}${seeAlso}${related.length ? `\n\n${related.join(' · ')}` : ''}\n`;
          }).join('\n');
          break;
        }
        case 'figure': {
          if (!named.src) throw new Error(`${filename}: figure requires src`);
          const image = `<img src="${escapeHtml(named.src)}" alt="${escapeHtml(named.alt ?? named.title ?? '')}"` +
            ` loading="lazy"${named.width ? ` style="width:${escapeHtml(named.width)};max-width:100%;height:auto"` : ''}>`;
          result += `\n\n<figure>${named.link ? `<a href="${escapeHtml(named.link)}">${image}</a>` : image}` +
            `${named.caption || named.title ? `<figcaption>${escapeHtml(named.caption ?? named.title)}</figcaption>` : ''}</figure>\n\n`;
          break;
        }
        case 'tabpane':
          result += `\n\n<drasi-tabs>\n\n${inner.result}\n\n</drasi-tabs>\n\n`;
          break;
        case 'tab': {
          const label = named.header ?? named.title ?? positional[0];
          if (!label) throw new Error(`${filename}: tab requires a label`);
          result += `\n\n<section data-tab-label="${escapeHtml(label)}">\n\n` +
            `<h5 class="tab-fallback-label">${escapeHtml(label)}</h5>\n\n` +
            `${named.lang ? fence(restore(inner.result), named.lang) : inner.result}\n\n</section>\n\n`;
          break;
        }
        case 'alert':
          result += `\n\n<aside class="legacy-alert legacy-alert--${escapeHtml(named.color ?? positional[0] ?? 'info')}">` +
            `${named.title ? `<p class="legacy-alert-title">${escapeHtml(named.title)}</p>` : ''}\n\n${inner.result}\n\n</aside>\n\n`;
          break;
        case 'scrollable-code':
          result += fence(restore(named.file ? include(named.file) : inner.result), named.lang ?? 'text');
          break;
        case 'relurl':
          result += `<a href="${escapeHtml(positional[0])}">${escapeHtml(positional[1] ?? positional[0])}</a>`;
          break;
        case 'ref':
        case 'relref':
          result += resolveRef(positional[0]);
          break;
        case 'youtube': {
          const id = named.id ?? positional[0];
          if (!/^[\w-]+$/.test(id ?? '')) throw new Error(`${filename}: invalid YouTube video ID`);
          result += `\n\n<div class="video-embed"><iframe loading="lazy" ` +
            `src="https://www.youtube-nocookie.com/embed/${id}" title="${escapeHtml(named.title ?? 'Drasi video')}" ` +
            'allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>\n\n';
          break;
        }
        default:
          throw new Error(`${filename}: unsupported Hugo shortcode ${name}`);
      }
    }
    if (stopName) throw new Error(`${filename}: unclosed ${stopName} shortcode`);
    return { result: result + body.slice(position), end: body.length };
  }

  function restore(value) {
    return value.replace(/DRASICODEPLACEHOLDER(\d+)END/g, (_, index) => protectedCode[Number(index)]);
  }
  return restore(renderRange(0).result);
}

export function archiveAliases(ids) {
  const pages = new Set(ids);
  const aliases = new Map();
  for (const id of pages) {
    if (id.startsWith('0.9/drasi-kubernetes/')) {
      aliases.set(`/${id.slice('0.9/drasi-kubernetes/'.length)}/`, id);
    }
    if (id.startsWith('0.9/drasi-server/how-to-guides/configuration/')) {
      aliases.set(`/${id.slice(4).replace('/configuration/', '/')}/`, id);
    }
  }
  for (const [from, to] of [
    ['/solution-developer/vscode-extension/', '0.9/drasi-kubernetes/reference/vscode-extension'],
    ['/reference/query-language/cypher-functions/', '0.9/reference/query-language/cypher'],
    ['/reference/query-language/time-functions/', '0.9/reference/query-language/drasi-custom-functions'],
  ]) {
    if (pages.has(to)) aliases.set(from, to);
  }
  return aliases;
}
