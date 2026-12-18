import { readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { archiveRedirects } from './scripts/redirects.mjs';

const generated = JSON.parse(readFileSync(new URL('./src/generated/site.json', import.meta.url), 'utf8'));

export default defineConfig({
  site: process.env.SITE_URL ?? 'https://drasi.io',
  base: generated.base || '/',
  trailingSlash: 'always',
  output: 'static',
  redirects: Object.fromEntries(Object.entries(generated.redirects).map(([from, destination]) =>
    [from, { status: 301, destination: `${generated.base}${destination}` }])),
  integrations: [
    starlight({
      title: 'Drasi',
      description: 'Build change-driven applications with Drasi.',
      favicon: '/drasi.svg',
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/drasi-project' },
        { icon: 'discord', label: 'Discord', href: 'https://aka.ms/drasidiscord' },
      ],
      customCss: ['./src/styles/site.css'],
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
      sidebar: [{ label: 'Documentation', link: '/0.10/' }],
      pagination: true,
      lastUpdated: false,
      credits: true,
      pagefind: { index: { includeCharacters: '-_.' } },
      expressiveCode: {
        themes: ['github-dark', 'github-light'],
        defaultProps: { wrap: false },
        shiki: {
          langAlias: {
            opencypher: 'cypher', 'rust,ignore': 'rust', 'rust,no_run': 'rust',
            JavaScript: 'javascript', kubectl: 'bash',
            'yaml{hl_lines=["9-10","12-13"]}': 'yaml',
          },
        },
      },
      components: {
        Header: './src/components/Header.astro',
        Sidebar: './src/components/Sidebar.astro',
        PageTitle: './src/components/PageTitle.astro',
        Footer: './src/components/Footer.astro',
        Search: './src/components/Search.astro',
        Hero: './src/components/Hero.astro',
      },
      routeMiddleware: './src/route-data.ts',
    }),
    archiveRedirects(generated),
  ],
});
