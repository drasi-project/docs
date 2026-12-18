import { expect, test } from '@playwright/test';

const guide = '/0.10/drasi-lib/tutorials/developer-guide/';
const archiveTabs = '/0.9/drasi-kubernetes/how-to-guides/testing/quick-test-environment/';

test('the home page explains Drasi and routes each kind of reader', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Build change-driven solutions with Drasi');
  await expect(page.locator('.path-card')).toHaveCount(4);
  await expect(page.locator('.path-card-title')).toHaveText(['DrasiLib', 'Drasi Server', 'Drasi for Kubernetes', 'Agent Activator']);
  await expect(page.locator('.graph-connection span').first()).toHaveCSS('animation-name', 'none');
  await page.screenshot({ path: '.cache/browser-preview/home.png', fullPage: true });
  await page.getByRole('link', { name: 'Get started', exact: true }).first().click();
  await expect(page).toHaveURL(/\/0\.10\/get-started\/$/);
  await expect(page.locator('.path-card')).toHaveCount(4);
  await page.getByRole('link', { name: 'Read the developer guide', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${guide}$`));
  await expect(page.locator('h1')).toHaveText('The DrasiLib developer guide');
  await expect(page.locator('a[rel="next"]')).toBeVisible();
  await page.screenshot({ path: '.cache/browser-preview/developer-guide.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('the change story plays, switches scenes, and pauses', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  const story = page.locator('change-story');
  await expect(story).toHaveAttribute('data-playing', '');
  await expect(story.locator('[data-steps] li[aria-current="step"]')).toHaveCount(1);
  await page.getByRole('button', { name: /Stock below its reorder level/ }).click();
  await expect(story).toHaveAttribute('data-scene', 'stock');
  await expect(page.getByRole('button', { name: /Stock below its reorder level/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(story.locator('[data-row="LAMP-7"]')).toBeVisible({ timeout: 25_000 });
  await story.getByRole('button', { name: 'Pause the animation' }).click();
  await expect(story.getByRole('button', { name: 'Play the animation' })).toBeVisible();
  expect(await story.evaluate((element) =>
    element.getAnimations({ subtree: true }).every((animation) => animation.playState !== 'running'))).toBe(true);
  await story.screenshot({ path: '.cache/browser-preview/change-story.png' });
  expect(errors).toEqual([]);
  await context.close();
});

test('with reduced motion the change story shows the moment the answer changes', async ({ page }) => {
  await page.goto('/');
  const story = page.locator('change-story');
  await expect(story.locator('[data-row="1042"]')).toBeVisible();
  await expect(story.locator('[data-art="curbside"] [data-screen]')).toContainText('Bring 1042');
  await expect(story.getByRole('button', { name: 'Play the animation' })).toBeVisible();
  await page.getByRole('button', { name: /A shipment that goes quiet/ }).click();
  await expect(story).toHaveAttribute('data-scene', 'shipment');
  await expect(story.locator('[data-row="S-9"]')).toBeVisible();
  await expect(story.locator('[data-art="shipment"] [data-screen]')).toContainText('Call Northline');
  expect(await story.evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
});

test('the Continuous Queries explorer compares polling with result changes', async ({ page }) => {
  await page.goto('/0.10/concepts/continuous-queries/');
  const explorer = page.locator('result-change-explorer');
  await expect(explorer).toHaveAttribute('data-enhanced', 'true');
  await expect(explorer.locator('[data-progress]')).toHaveText('Before any change');
  await expect(explorer.getByRole('button', { name: 'Previous' })).toBeDisabled();
  const next = explorer.getByRole('button', { name: 'Next change' });
  await next.click();
  const visible = explorer.locator('.rce-step:not([hidden])');
  await expect(visible.locator('.rce-diff li')).toHaveText([/Added: Bob/, /Added: Claire/]);
  await next.click();
  await expect(visible.locator('.rce-continuous')).toContainText('No result changes');
  await next.click();
  await expect(visible.locator('.rce-diff li')).toHaveText([/Removed: Bob/]);
  await next.click();
  await expect(visible.locator('.rce-diff li')).toHaveText([/Updated: Claire.*severity extreme → critical/]);
  await next.click();
  await expect(next).toBeDisabled();
  await explorer.getByRole('button', { name: 'Start over' }).click();
  await expect(explorer.locator('[data-progress]')).toHaveText('Before any change');
});

test('without JavaScript the explorer shows every step', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/0.10/concepts/continuous-queries/');
  await expect(page.locator('.rce-step')).toHaveCount(6);
  for (const step of await page.locator('.rce-step').all()) await expect(step).toBeVisible();
  await expect(page.locator('[data-controls]')).toBeHidden();
  await context.close();
});

test('version switching keeps matching pages and explains book fallbacks', async ({ page }) => {
  await page.goto('/0.10/reference/query-language/cypher/');
  await page.locator('.version-menu summary').click();
  await page.locator('.version-options a[href^="/0.9/"]').click();
  await expect(page).toHaveURL(/\/0\.9\/reference\/query-language\/cypher\/$/);
  await expect(page.locator('.archive-notice')).toBeVisible();
  await page.goto(guide);
  await page.locator('.version-menu summary').click();
  await page.locator('.version-options a[href^="/0.9/"]').click();
  await expect(page).toHaveURL(/\/0\.9\/drasi-lib\/\?versionFallback=/);
  await expect(page.locator('[data-version-fallback]')).toBeVisible();
  await page.goto('/0.10/concepts/sources/');
  await page.locator('.version-menu summary').click();
  await page.locator('.version-options a[href^="/0.9/"]').click();
  await expect(page).toHaveURL(/\/0\.9\/concepts\/sources\/$/);
});

test('old documentation bookmarks retain their archived version, query, and heading', async ({ page }) => {
  await page.goto('/reference/query-language/cypher/?campaign=redirect-check#cypher-support');
  await expect(page).toHaveURL(/\/0\.9\/reference\/query-language\/cypher\/\?campaign=redirect-check#cypher-support$/);
  await expect(page.locator('#cypher-support')).toBeVisible();
});

test('old documentation URLs still redirect without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/reference/query-language/cypher/');
  await expect(page).toHaveURL(/\/0\.9\/reference\/query-language\/cypher\/$/);
  await context.close();
});

test('a missing page offers both documentation versions', async ({ page }) => {
  const response = await page.goto('/not-a-published-page/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found', exact: true })).toBeVisible();
  await expect(page.locator('main').getByRole('link', { name: '0.10 documentation', exact: true })).toHaveAttribute('href', '/0.10/');
  await expect(page.locator('main').getByRole('link', { name: '0.9 documentation', exact: true })).toHaveAttribute('href', '/0.9/');
});

test('built search isolates versions and can search all documentation', async ({ page }) => {
  await page.goto('/0.10/');
  await page.getByRole('button', { name: 'Search documentation', exact: true }).click();
  await page.getByLabel('What are you looking for?').fill('source');
  const links = page.locator('.search-results a');
  await expect(links.first()).toBeVisible();
  expect(await links.evaluateAll((elements) => elements.every((element) => {
    if (!(element instanceof HTMLAnchorElement)) return false;
    const path = new URL(element.href).pathname;
    return !path.startsWith('/0.9/');
  }))).toBe(true);
  await page.getByLabel('Search in', { exact: true }).selectOption('0.9');
  await expect(links.first()).toBeVisible();
  expect(await links.evaluateAll((elements) => elements.every((element) =>
    element instanceof HTMLAnchorElement &&
    !new URL(element.href).pathname.startsWith('/0.10/')))).toBe(true);
  await page.getByLabel('Search in', { exact: true }).selectOption('all');
  await expect(links.first()).toBeVisible();
  await expect(page.locator('.search-status')).not.toContainText('could not load');
  await page.getByLabel('Search in', { exact: true }).selectOption('0.10');
  await page.getByLabel('What are you looking for?').fill('Specialized Agents');
  await expect(page.getByRole('link', { name: 'Specialized Agents: Amplifying How You Already Think', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Search documentation', exact: true })).toBeFocused();
});

test('archived examples retain synchronized keyboard-operable tabs', async ({ page }) => {
  await page.goto(archiveTabs);
  const groups = page.locator('drasi-tabs');
  await expect(groups).toHaveCount(2);
  await expect(groups.first()).toHaveAttribute('data-enhanced', 'true');
  const windows = groups.first().getByRole('tab', { name: 'Windows PowerShell', exact: true });
  await windows.click();
  await expect(groups.locator('[role="tab"][aria-selected="true"]')).toHaveText(['Windows PowerShell', 'Windows PowerShell']);
  await windows.press('ArrowLeft');
  await expect(groups.locator('[role="tab"][aria-selected="true"]')).toHaveText([
    'MacOS or VS Code Dev Container', 'MacOS or VS Code Dev Container',
  ]);
});

test('archived tab content remains available without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(archiveTabs);
  await expect(page.locator('drasi-tabs [data-tab-label]')).toHaveCount(4);
  for (const panel of await page.locator('drasi-tabs [data-tab-label]').all()) {
    await expect(panel).toBeVisible();
  }
  await context.close();
});

test('diagrams render, expose their source, and adapt to the selected theme', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/0.10/concepts/computation-graph/');
  const diagram = page.locator('.drasi-diagram').first();
  await diagram.scrollIntoViewIfNeeded();
  await expect(diagram).toHaveAttribute('data-rendered', 'true', { timeout: 20_000 });
  const svg = diagram.locator('[data-mermaid-output] svg');
  await expect(svg).toBeVisible();
  const original = await svg.getAttribute('id');
  await page.getByRole('combobox', { name: 'Select theme', exact: true }).selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(svg).not.toHaveAttribute('id', original ?? '');
  await diagram.getByText('Diagram source', { exact: true }).click();
  await expect(diagram.locator('details pre')).toBeVisible();
  await page.screenshot({ path: '.cache/browser-preview/diagram-light.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('mobile navigation and the book fit a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: '.cache/browser-preview/mobile-home.png', fullPage: true });
  await page.goto(guide);
  await expect(page.locator('h1')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(page.locator('#starlight__sidebar')).toBeVisible();
  await page.locator('#starlight__sidebar a[href="/0.10/drasi-server/"]').first().click();
  await expect(page).toHaveURL(/\/0\.10\/drasi-server\/$/);
  await page.goto(guide);
  await page.screenshot({ path: '.cache/browser-preview/mobile-guide.png', fullPage: true });
});

test('shared articles retain their publication details and external destination', async ({ page }) => {
  await page.goto('/blog/specialized-agents-amplifying-how-you-already-think/');
  await expect(page.locator('.publication-meta')).toContainText('Daniel Gerlag');
  await expect(page.locator('.publication-meta time')).toHaveAttribute('datetime', '2026-08-27');
  await expect(page.getByRole('link', { name: 'Read the full article' })).toHaveAttribute('href', /^https:\/\/www\.linkedin\.com\//);
  await expect(page.locator('[data-pagefind-filter]')).toHaveAttribute('data-pagefind-filter', 'version:shared');
});
