import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/** Runs the request behind a copied command, the way Claude Code would. */
async function ask(request: APIRequestContext, command: string): Promise<{ status: number; text: string }> {
  const [, url] = /--transport http \S+ (\S+)/.exec(command) ?? [];
  const [, token] = /--header "Authorization: (Bearer \S+)"$/.exec(command) ?? [];
  const response = await request.post(url, {
    headers: { Accept: 'application/json, text/event-stream', ...(token ? { Authorization: token } : {}) },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_incidents', arguments: {} } },
  });
  return { status: response.status(), text: await response.text() };
}

const command = (page: Page) => page.getByText(/^claude mcp add/);

test('an owner connects Claude Code with one command and revokes it', async ({ page, request }) => {
  await page.goto('/register');
  await page.getByLabel('Name').fill('Editor');
  await page.getByLabel('Email').fill('editor@example.test');
  await page.getByLabel('Password').fill('e2e-password-1');
  await page.getByLabel('Password').press('Enter');
  await page.getByLabel('Project name').fill('Editor Shop');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('button', { name: 'Open the dashboard' }).click();
  await page.getByRole('link', { name: 'Settings' }).first().click();

  await page.getByLabel('Token name').fill('My laptop');
  await page.getByRole('button', { name: 'Create token' }).click();
  const copied = await command(page).innerText();
  expect(await ask(request, copied)).toMatchObject({ status: 200, text: expect.stringContaining('No incidents.') });

  // The token is shown once: a reload keeps its name, not its value.
  await page.reload();
  const row = page.getByRole('list', { name: 'MCP tokens' }).getByRole('listitem');
  await expect(row).toContainText('My laptop');
  await expect(row).toContainText('last used');
  await expect(command(page)).toHaveCount(0);

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Revoke My laptop' }).click();
  await expect(row).toHaveCount(0);
  expect((await ask(request, copied)).status).toBe(401);
});

test('a visitor gets a working command without an account', async ({ page, request }) => {
  await page.goto('/');
  const shown = await command(page).innerText();
  expect(shown).not.toContain('Bearer');
  await page.goto('/demo');
  await expect(page.getByRole('heading', { name: 'Acme Shop (demo)' })).toBeVisible();
  await page.getByRole('link', { name: 'Settings' }).first().click();
  await expect(command(page)).toHaveText(shown);
  await expect(page.getByLabel('Token name')).toHaveCount(0);
  expect(await ask(request, shown)).toMatchObject({ status: 200, text: expect.stringContaining('checkout-api') });
});
