import { expect, test } from '@playwright/test';

test('the Dojo defaults to one bot and can start with more', async ({ page }) => {
  await page.goto('/?webgl');
  await page.getByRole('button', { name: 'Dojo', exact: true }).click();
  const count = page.getByLabel('Bots', { exact: true });
  await expect(count).toHaveValue('1');
  await count.fill('3');
  await page.getByRole('button', { name: 'Start Dojo' }).click();
  await expect(page.locator('#hint')).toContainText('DOJO · 3 BOTS');
  await expect(page.locator('#chatLog')).toContainText(/\[Server\] Bot [1-3] \[shot\] <You>/, { timeout: 12_000 });
});
