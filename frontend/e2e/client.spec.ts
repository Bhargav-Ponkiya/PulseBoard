import { expect, test } from '@playwright/test';

test('a new client signs up, sends errors and works the incident to resolution', async ({ page, request }) => {
  await page.goto('/register');
  await page.getByLabel('Name').fill('Client');
  await page.getByLabel('Email').fill('client@example.test');
  await page.getByLabel('Password').fill('e2e-password-1');
  await page.getByLabel('Password').press('Enter');

  await page.getByLabel('Project name').fill('Client Shop');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { name: 'Send your first log' })).toBeVisible();
  const key = (await page.locator('code').first().innerText()).trim();
  expect(key).toMatch(/^pb_live_[\w-]{32}$/);

  await page.getByRole('button', { name: 'Open the dashboard' }).click();
  await expect(page.getByText('Waiting for the first logs or checks')).toBeVisible();

  const sent = await request.post('http://127.0.0.1:3205/ingest/logs', {
    headers: { 'X-API-Key': key },
    data: { logs: Array.from({ length: 6 }, () => ({ service: 'orders', level: 'error', message: 'Order write failed: pool exhausted' })) },
  });
  expect(sent.status()).toBe(202);

  // No reload: the live stream brings the incident in.
  await page.getByRole('link', { name: /orders: Order write failed/ }).click();
  await page.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(page.getByText('Acknowledged by Client')).toBeVisible();
  await page.getByRole('button', { name: 'Resolve' }).click();
  await expect(page.getByRole('main').getByText('resolved', { exact: true }).first()).toBeVisible();

  // The session survives a reload through the refresh cookie.
  await page.reload();
  await expect(page.getByText('Acknowledged by Client')).toBeVisible();
});

test('unknown pages and wrong passwords are explained', async ({ page }) => {
  await page.goto('/nope');
  await expect(page.getByText('This page does not exist').first()).toBeVisible();
  await page.goto('/login');
  await page.getByLabel('Email').fill('nobody@example.test');
  await page.getByLabel('Password').fill('wrong-password-1');
  await page.getByLabel('Password').press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: /./ })).toBeVisible();
});
