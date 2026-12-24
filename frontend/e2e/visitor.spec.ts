import { expect, test } from '@playwright/test';

test('a visitor watches an incident happen and reads its root cause within 60 s', async ({ page }) => {
  const started = Date.now();
  await page.goto('/');
  await page.getByRole('link', { name: 'Open the live demo' }).first().click();
  await expect(page.getByRole('heading', { name: 'Acme Shop (demo)' })).toBeVisible();
  await expect(page.getByText('Live', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Simulate an incident' }).click();
  // The summary turns red while errors are still streaming, not afterwards.
  await expect(page.getByText('1 active incident')).toBeVisible();
  await expect(page.getByText('The incident is ready to read.')).toHaveCount(0);
  await expect(page.getByText('17 of 17 error logs received')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText('12 folded into the one open incident')).toBeVisible();
  await expect(page.getByText('The incident is ready to read.')).toBeVisible();

  await page.getByRole('link', { name: 'Open the incident' }).click();
  await expect(page.getByText('Root-cause report').first()).toBeVisible();
  await expect(page.getByText('checkout: apply member discount before tax').first()).toBeVisible();
  await expect(page.getByText('1 raised · 12 suppressed')).toBeVisible();
  await expect(page.locator('dt', { hasText: 'Errors' }).locator('..')).toContainText('17');
  // The demo is shared, so visitors cannot change its incidents.
  await expect(page.getByRole('button', { name: 'Resolve' })).toHaveCount(0);
  expect(Date.now() - started).toBeLessThan(60_000);
});

test('shows the wake screen while services start, then continues', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/status', async (route) => {
    calls += 1;
    if (calls === 1) await route.abort('connectionrefused');
    else await route.continue();
  });
  await page.goto('/demo');
  await expect(page.getByRole('heading', { name: 'Waking the services' })).toBeVisible();
  await expect(page.getByText('30 to 90 seconds')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Acme Shop (demo)' })).toBeVisible();
});

test('explains when the demo is switched off', async ({ page }) => {
  await page.route('**/api/demo/session', (route) =>
    route.fulfill({ status: 503, json: { success: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'The live demo is paused.' } } }),
  );
  await page.goto('/demo');
  await expect(page.getByText(/paused/i).first()).toBeVisible();
});
