import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 640, height: 480 } });

test('the Dojo defaults to one bot and can start with more', async ({ page }) => {
  await page.addInitScript(() => {
    // Reproduce a spawn layout with a bot across from the player, not a random encounter.
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = values => {
      if (values instanceof Uint32Array && values.length === 1) {
        values[0] = 7;
        return values;
      }
      return random(values);
    };
  });
  await page.goto('/?webgl');
  await page.getByRole('button', { name: 'Dojo', exact: true }).click();
  const count = page.getByLabel('Bots', { exact: true });
  await expect(count).toHaveValue('1');
  await count.fill('3');
  await page.getByRole('button', { name: 'Start Dojo' }).click();
  await expect(page.locator('#hint')).toContainText('DOJO · 3 BOTS');
  await expect(page.locator('#chatLog')).toContainText(/\[Server\] Bot [1-3] \[shot\] <You>/, { timeout: 30_000 });
});
