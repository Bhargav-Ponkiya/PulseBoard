import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function check(page: Page, name: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const report = violations.flatMap((v) => v.nodes.slice(0, 4).map((n) => `${v.id}: ${n.target.join(' ')} ${n.any[0]?.message ?? ''}`));
  expect.soft(report, `${name}: WCAG A/AA`).toEqual([]);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.waitForTimeout(150);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect.soft(width, `${name}: scrolls sideways at 320 px`).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1280, height: 720 });
}

test('public pages', async ({ page }) => {
  for (const path of ['/', '/accuracy', '/login', '/register']) {
    await page.goto(path);
    await expect(page.locator('h1').first()).toBeVisible();
    await check(page, path);
  }
});

test('every dashboard page', async ({ page }) => {
  await page.goto('/demo');
  await expect(page.getByRole('heading', { name: 'Acme Shop (demo)' })).toBeVisible();
  const base = new URL(page.url()).pathname;
  await page.waitForLoadState('load');
  await check(page, 'overview');
  for (const tab of ['incidents', 'logs', 'monitors', 'settings']) {
    await page.goto(`${base}/${tab}`);
    await expect(page.locator('h1').first()).toBeVisible();
    await page.waitForTimeout(1500);
    await check(page, tab);
  }
  await page.goto(`${base}/incidents`);
  await page.getByRole('main').getByRole('link', { name: /checkout-api/ }).first().click();
  await expect(page.getByText('Root-cause report').first()).toBeVisible();
  await check(page, 'incident');
});

test('the keyboard reaches the content first', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: /skip/i })).toBeFocused();
});
