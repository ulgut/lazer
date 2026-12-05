import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 640, height: 480 } });

test('custom movement, shooting, and scope controls work after reload', async ({ page }) => {
  await page.addInitScript(() => {
    const moveTo = CanvasRenderingContext2D.prototype.moveTo;
    CanvasRenderingContext2D.prototype.moveTo = function (x, y) {
      // Only the local player's direction marker calls moveTo on this canvas.
      if (this.canvas.id === 'map') window.playerRadar = [x, y];
      return moveTo.call(this, x, y);
    };
  });
  await page.goto('/?webgl');
  const controls = page.getByRole('button', { name: 'Controls', exact: true });
  const binding = label => page.getByRole('button', { name: `Rebind ${label}`, exact: true });
  await controls.click();
  const sensitivity=page.getByRole('slider',{name:'Mouse sensitivity'});
  await expect(sensitivity).toHaveValue('100');
  await sensitivity.press('End');
  await expect(page.locator('#sensitivityValue')).toHaveText('250%');
  for (const [action, key] of [['Move forward','I'], ['Shoot','K'], ['Scope','O']]) {
    await binding(action).click();
    await page.keyboard.press(`Key${key}`);
    await expect(binding(action)).toHaveText(key);
  }
  await page.reload();
  await controls.click();
  await expect(sensitivity).toHaveValue('250');
  await expect(page.locator('#sensitivityValue')).toHaveText('250%');
  await expect(binding('Move forward')).toHaveText('I');
  await expect(binding('Shoot')).toHaveText('K');
  await expect(binding('Scope')).toHaveText('O');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Dojo', exact: true }).click();
  await page.getByLabel('Bots', { exact: true }).fill('0');
  await page.bringToFront();
  await page.getByRole('button', { name: 'Start Dojo' }).click();
  if (!await page.evaluate(() => !!document.pointerLockElement)) {
    await page.locator('#view').click({position:{x:100,y:100}});
  }
  await expect.poll(() => page.evaluate(() => !!document.pointerLockElement), {timeout:10_000}).toBe(true);
  await expect.poll(() => page.evaluate(() => window.playerRadar ?? null), {timeout:10_000}).not.toBeNull();
  const start = await page.evaluate(() => window.playerRadar);
  await page.keyboard.down('KeyI');
  try {
    await page.waitForFunction(([x,y]) => Math.hypot(window.playerRadar[0]-x,window.playerRadar[1]-y)>3, start, {timeout:10_000});
  } finally { await page.keyboard.up('KeyI'); }
  await page.keyboard.down('KeyO');
  await expect(page.locator('body')).toHaveClass(/scoped/);
  await page.keyboard.down('KeyK');
  try {
    // The fill gets an inline transform only after an actual simulated shot.
    await page.waitForFunction(() => !!document.getElementById('chargeFill').style.transform, null, {timeout:10_000});
  } finally { await page.keyboard.up('KeyK'); }
  await page.keyboard.up('KeyO');
  await expect(page.locator('body')).not.toHaveClass(/scoped/);
});
