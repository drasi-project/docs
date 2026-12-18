export {};

class DrasiTabs extends HTMLElement {
  connectedCallback() {
    const panels = [...this.querySelectorAll<HTMLElement>(':scope > section[data-tab-label]')];
    if (!panels.length || this.querySelector(':scope > [role="tablist"]')) return;
    const tabs = document.createElement('div');
    tabs.role = 'tablist';
    tabs.ariaLabel = 'Example options';
    const group = [...document.querySelectorAll('drasi-tabs')].indexOf(this);
    const buttons = panels.map((panel, index) => {
      const button = document.createElement('button');
      const label = panel.dataset.tabLabel;
      if (!label) throw new Error('A tab is missing its label');
      button.textContent = label;
      button.type = 'button';
      button.role = 'tab';
      button.id = `drasi-tab-${group}-${index}`;
      panel.id = `drasi-tab-panel-${group}-${index}`;
      panel.role = 'tabpanel';
      panel.setAttribute('aria-labelledby', button.id);
      button.setAttribute('aria-controls', panel.id);
      button.addEventListener('click', () =>
        document.dispatchEvent(new CustomEvent<string>('drasi:tab', { detail: label })));
      const heading = panel.querySelector<HTMLElement>('.tab-fallback-label');
      if (heading) heading.hidden = true;
      return button;
    });
    const select = (index: number) => panels.forEach((panel, position) => {
      const selected = index === position;
      panel.hidden = !selected;
      buttons[position].setAttribute('aria-selected', String(selected));
      buttons[position].tabIndex = selected ? 0 : -1;
    });
    tabs.addEventListener('keydown', (event) => {
      const index = buttons.findIndex((button) => button === document.activeElement);
      if (index < 0) return;
      const next = event.key === 'ArrowRight' ? (index + 1) % buttons.length :
        event.key === 'ArrowLeft' ? (index + buttons.length - 1) % buttons.length :
        event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : undefined;
      if (next === undefined) return;
      event.preventDefault();
      buttons[next].focus();
      buttons[next].click();
    });
    document.addEventListener('drasi:tab', ((event: CustomEvent<string>) => {
      const index = panels.findIndex((panel) => panel.dataset.tabLabel === event.detail);
      if (index >= 0) select(index);
    }) as EventListener);
    tabs.append(...buttons);
    this.prepend(tabs);
    select(0);
    this.dataset.enhanced = 'true';
  }
}
if (!customElements.get('drasi-tabs')) customElements.define('drasi-tabs', DrasiTabs);

const fallback = new URLSearchParams(location.search).get('versionFallback');
const notice = document.querySelector<HTMLElement>('[data-version-fallback]');
if (fallback && notice) {
  notice.textContent = `"${fallback}" has no matching page in this version. You are at the nearest documentation overview.`;
  notice.hidden = false;
}

for (const menu of document.querySelectorAll<HTMLDetailsElement>('.version-menu')) {
  document.addEventListener('click', (event) => {
    if (event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
  });
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      menu.open = false;
      menu.querySelector('summary')?.focus();
    }
  });
}

const figures = [...document.querySelectorAll<HTMLElement>('.drasi-diagram')];
if (figures.length) {
  const { default: mermaid } = await import('mermaid');
  let theme = document.documentElement.dataset.theme;
  const initialize = () => mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: theme === 'dark' ? 'dark' : 'default',
    fontFamily: 'system-ui, sans-serif',
    suppressErrorRendering: true,
  });
  initialize();
  let queue = Promise.resolve();
  let sequence = 0;
  const render = (figure: HTMLElement) => {
    queue = queue.then(async () => {
      const source = figure.querySelector<HTMLElement>('[data-mermaid-source]');
      const output = figure.querySelector<HTMLElement>('[data-mermaid-output]');
      if (!source || !output) throw new Error('A diagram is missing its source or output');
      try {
        const { svg, bindFunctions } = await mermaid.render(`drasi-diagram-${sequence++}`, source.textContent ?? '');
        output.innerHTML = svg;
        bindFunctions?.(output);
        figure.dataset.rendered = 'true';
      } catch (error) {
        output.textContent = 'This diagram could not be displayed. Open its source below.';
        figure.dataset.rendered = 'error';
        console.error('Drasi diagram rendering failed', error);
      }
    });
  };
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) if (entry.isIntersecting) {
      const figure = entry.target;
      if (figure instanceof HTMLElement) render(figure);
      observer.unobserve(figure);
    }
  }, { rootMargin: '200px' });
  for (const figure of figures) observer.observe(figure);
  new MutationObserver(() => {
    const next = document.documentElement.dataset.theme;
    if (next === theme) return;
    theme = next;
    queue = queue.then(() => { initialize(); });
    for (const figure of figures) if (figure.dataset.rendered) render(figure);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
