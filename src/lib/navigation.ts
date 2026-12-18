import type { StarlightRouteData } from '@astrojs/starlight/route-data';
import generated from '../generated/site.json';
import { pageVersion, sitePath } from './paths';

type SidebarEntry = StarlightRouteData['sidebar'][number];
type SidebarLink = Extract<SidebarEntry, { type: 'link' }>;

export interface PageInfo {
  title: string;
  url: string;
  version: string;
  product: string;
  section?: string;
  book: boolean;
  chapter: number | null;
  order: number | null;
}

export const pages: Record<string, PageInfo> = generated.pages;

const labels: Record<string, string> = {
  'drasi-lib': 'DrasiLib', 'drasi-server': 'Drasi Server', 'drasi-kubernetes': 'Drasi for Kubernetes',
  'how-to': 'How-to guides', 'how-to-guides': 'How-to guides', reference: 'Reference',
  explanation: 'Explanation', tutorials: 'Tutorials', concepts: 'Concepts', 'getting-started': 'Get started',
  'bootstrap-providers': 'Bootstrap Providers', 'continuous-models': 'Continuous Models',
  'state-stores': 'State Stores', 'secret-stores': 'Secret Stores', 'identity-providers': 'Identity Providers',
};

function labelFor(value: string) {
  return labels[value] ?? value.replace(/-/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase());
}

function link(id: string, current: string, label?: string): SidebarLink {
  const page = pages[id];
  if (!page) throw new Error(`Navigation points to a missing page: ${id}`);
  return { type: 'link', label: label ?? page.title, href: sitePath(page.url),
    isCurrent: current === id, badge: undefined, attrs: {} };
}

function group(label: string, entries: SidebarEntry[], collapsed = true): SidebarEntry {
  return { type: 'group', label, entries, collapsed, badge: undefined };
}

function position(id: string) {
  return pages[id]?.order ?? Number.POSITIVE_INFINITY;
}

function tree(prefix: string, current: string): SidebarEntry[] {
  const children = Object.keys(pages).filter((id) => id.startsWith(`${prefix}/`) && !pages[id].book);
  const names = [...new Set(children.map((id) => id.slice(prefix.length + 1).split('/')[0]))].sort((a, b) => {
    const first = position(`${prefix}/${a}`);
    const second = position(`${prefix}/${b}`);
    return first === second ? 0 : first < second ? -1 : 1;
  });
  return names.map((name) => {
    const id = `${prefix}/${name}`;
    const nested = tree(id, current);
    if (!nested.length) return link(id, current);
    return group(pages[id]?.title ?? labelFor(name), [
      ...(pages[id] ? [link(id, current, 'Overview')] : []), ...nested,
    ], !current.startsWith(`${id}/`) && current !== id);
  });
}

function bookNavigation(current: string): SidebarEntry {
  const root = '0.10/drasi-lib/tutorials/developer-guide';
  const entries: SidebarEntry[] = [link(root, current, 'About the guide')];
  let part: { type: 'group'; label: string; entries: SidebarEntry[]; collapsed: boolean; badge: undefined } | undefined;
  const appendices: SidebarEntry[] = [];
  for (const [id, page] of Object.entries(pages)) {
    if (!page.book || id === root) continue;
    if (page.title.startsWith('Part ')) {
      part = { type: 'group', label: page.title, entries: [link(id, current, 'Part introduction')],
        collapsed: true, badge: undefined };
      entries.push(part);
    } else if (page.chapter && part) {
      part.entries.push(link(id, current));
      if (id === current) part.collapsed = false;
    } else {
      appendices.push(link(id, current));
    }
    if (part && id === current) part.collapsed = false;
  }
  entries.push(group('Appendices', appendices, !current.includes('/appendix-')));
  return group('Developer guide', entries, !current.startsWith(root));
}

export function sidebarFor(current: string): StarlightRouteData['sidebar'] {
  const version = pageVersion(current);
  if (!version) return [
    link('0.10', current, 'Documentation'),
    group('Community', [link('community', current), ...tree('community', current)], false),
    link('media-coverage', current),
    group('Blog', [link('blog', current, 'All posts'), ...tree('blog', current)], false),
  ];
  const entries: SidebarEntry[] = [link(version, current, `${version} documentation`)];
  const start = `${version}/get-started`;
  if (pages[start]) {
    const steps = tree(start, current);
    entries.push(steps.length ?
      group(pages[start].title, [link(start, current, 'Overview'), ...steps], !current.startsWith(start)) :
      link(start, current));
  }
  const product = pages[current]?.product;
  const productRoot = `${version}/${product}`;
  if (product !== 'shared' && pages[productRoot]) {
    entries.push(link(productRoot, current));
    if (version === '0.10' && product === 'drasi-lib') {
      entries.push(bookNavigation(current));
      entries.push(...tree(`${productRoot}/how-to`, current));
      entries.push(...tree(`${productRoot}/explanation`, current));
    } else {
      entries.push(...tree(productRoot, current));
    }
  }
  const conceptsRoot = `${version}/concepts`;
  entries.push(group('Concepts', [
    ...(pages[conceptsRoot] ? [link(conceptsRoot, current, 'Overview')] : []),
    ...tree(conceptsRoot, current),
  ], !current.startsWith(conceptsRoot)));
  const referenceRoot = `${version}/reference`;
  entries.push(group('Shared reference', [
    ...(pages[referenceRoot] ? [link(referenceRoot, current, 'Overview')] : []),
    ...tree(referenceRoot, current),
  ], !current.startsWith(referenceRoot)));
  if (version === '0.10') entries.push(group('Shared how-to guides', tree('0.10/how-to', current),
    !current.startsWith('0.10/how-to/')));
  else {
    const remaining = ['build-and-configure', 'tutorials', 'whats-new'];
    for (const name of remaining) {
      const id = `${version}/${name}`;
      if (pages[id]) entries.push(group(pages[id].title, [link(id, current, 'Overview'), ...tree(id, current)],
        !current.startsWith(id)));
    }
  }
  return entries;
}

export function versionTarget(current: string, version: '0.9' | '0.10'): { href: string; exact: boolean } {
  const active = pageVersion(current);
  if (!active) return { href: sitePath(`/${version}/`), exact: true };
  let stem = current.slice(active.length + 1);
  if (active === '0.9' && stem.startsWith('drasi-server/getting-started')) {
    stem = stem.replace('drasi-server/getting-started', 'drasi-server/tutorials/getting-started');
  } else if (version === '0.9' && stem.startsWith('drasi-server/tutorials/getting-started')) {
    stem = stem.replace('drasi-server/tutorials/getting-started', 'drasi-server/getting-started');
  }
  const candidate = stem ? `${version}/${stem}` : version;
  if (pages[candidate]) return { href: sitePath(pages[candidate].url), exact: true };
  const product = pages[current]?.product;
  const fallback = pages[`${version}/${product}`] ? pages[`${version}/${product}`].url : `/${version}/`;
  return { href: `${sitePath(fallback)}?versionFallback=${encodeURIComponent(pages[current]?.title ?? 'this page')}`, exact: false };
}
