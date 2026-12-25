import { expect, test } from '@playwright/test';

const cases: Array<{ name: string; headers: Record<string, string>; why: string }> = [
  { name: 'restricted', headers: { 'x-vercel-ip-country': 'DE' }, why: 'EEA, UK or Switzerland' },
  { name: 'unknown', headers: {}, why: 'we couldn’t tell your country' },
];

for (const { name, headers, why } of cases) {
  test.describe(`a visitor from a ${name} country`, () => {
    test.use({ extraHTTPHeaders: headers });

    test('sees why AI is off, the ranked suspect and a saved report', async ({ page }) => {
      await page.goto('/demo');
      await expect(page.getByRole('note')).toContainText(why);
      await page.getByRole('button', { name: 'Simulate an incident' }).click();
      await expect(page.getByText('saved from an earlier run, no AI call made')).toBeVisible({ timeout: 40_000 });
      await page.getByRole('link', { name: 'Open the incident' }).click();
      await expect(page.getByText('Saved report, written by Gemini for an earlier run')).toBeVisible();
      await expect(page.getByText('checkout: apply member discount before tax').first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Retry report' })).toHaveCount(0);
      // Let the run end: the demo allows one at a time, and four an hour per visitor.
      await page.waitForTimeout(8_000);
    });
  });
}

test('an allowed visitor sees no notice', async ({ page }) => {
  await page.goto('/demo');
  await expect(page.getByRole('heading', { name: 'Acme Shop (demo)' })).toBeVisible();
  await expect(page.getByRole('note')).toHaveCount(0);
});
