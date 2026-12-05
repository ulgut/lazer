import { expect, test } from '@playwright/test';

test('invalid invite and reply links show the same generic error', async ({ page }) => {
  await page.goto('/?webgl#invite=not-a-valid-invite');
  await page.getByLabel('Your name').fill('Guest');
  await page.getByRole('button', { name: 'Join Lobby' }).click();
  await expect(page.locator('#status')).toHaveText('Invalid code');

  await page.goto('/?reply-test#reply=not-a-valid-reply');
  await expect(page.locator('#status')).toHaveText('Invalid code');
});
