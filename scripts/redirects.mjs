import { readFile, writeFile } from 'node:fs/promises';

export function archiveRedirects(generated) {
  return {
    name: 'drasi-archive-redirects',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        await Promise.all(Object.entries(generated.redirects).map(async ([from, to]) => {
          const file = new URL(`.${from}/index.html`, dir);
          const html = await readFile(file, 'utf8');
          const refresh = html.match(/<meta http-equiv="refresh"[^>]*>/);
          if (!refresh) throw new Error(`Missing static redirect for ${from}`);
          const target = JSON.stringify(`${generated.base}${to}`).replaceAll('<', '\\u003c');
          const script = `<script>const target=new URL(${target},location.href);target.search=location.search;target.hash=location.hash;location.replace(target.href);</script>`;
          await writeFile(file, html.replace(refresh[0], `${script}<noscript>${refresh[0]}</noscript>`));
        }));
      },
    },
  };
}
