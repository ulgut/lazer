import { expect, test } from '@playwright/test';

test('custom movement, shooting, and scope controls work after reload', async ({ page }) => {
  await page.addInitScript(() => {
    const moveTo = CanvasRenderingContext2D.prototype.moveTo;
    CanvasRenderingContext2D.prototype.moveTo = function (x, y) {
      if (this.canvas.id === 'map' && this.fillStyle === '#ffffff') window.playerRadar = [x, y];
      return moveTo.call(this, x, y);
    };
  });
  await page.goto('/?webgl');
  const controls = page.getByRole('button', { name: 'Controls', exact: true });
  const binding = label => page.getByRole('button', { name: `Rebind ${label}`, exact: true });
  await controls.click();
  for (const [action, key] of [['Move forward','I'], ['Shoot','K'], ['Scope','O']]) {
    await binding(action).click();
    await page.keyboard.press(`Key${key}`);
    await expect(binding(action)).toHaveText(key);
  }
  await page.reload();
  await controls.click();
  await expect(binding('Move forward')).toHaveText('I');
  await expect(binding('Shoot')).toHaveText('K');
  await expect(binding('Scope')).toHaveText('O');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Dojo', exact: true }).click();
  await page.getByLabel('Bots', { exact: true }).fill('0');
  await page.getByRole('button', { name: 'Start Dojo' }).click();
  await page.waitForFunction(() => !!document.pointerLockElement && !!window.playerRadar);
  const start = await page.evaluate(() => window.playerRadar);
  await page.keyboard.down('KeyI');
  try {
    await page.waitForFunction(([x,y]) => Math.hypot(window.playerRadar[0]-x,window.playerRadar[1]-y)>3, start);
  } finally { await page.keyboard.up('KeyI'); }
  await page.keyboard.down('KeyO');
  await expect(page.locator('body')).toHaveClass(/scoped/);
  await page.keyboard.down('KeyK');
  try {
    await page.waitForFunction(() => /^scaleX\(0/.test(document.getElementById('chargeFill').style.transform));
  } finally { await page.keyboard.up('KeyK'); }
  await page.keyboard.up('KeyO');
  await expect(page.locator('body')).not.toHaveClass(/scoped/);
});
