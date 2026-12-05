import { expect, test } from '@playwright/test';
import { playerOffset } from '../../web/state.js';

async function observeMatch(page) {
  // Use real WebRTC channels, but avoid depending on an external STUN server for two local browsers.
  await page.addInitScript(() => {
    const Peer = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Peer {
      constructor(config = {}) {
        super({ ...config, iceServers: [] });
        this.addEventListener('datachannel', ({ channel }) => {
          channel.addEventListener('message', ({ data }) => {
            if (channel.label === 'control' && typeof data === 'string') {
              const message = JSON.parse(data);
              if (message.type === 'start') window.matchPlayerId = message.id;
            } else if (channel.label === 'play' && data instanceof ArrayBuffer) {
              window.matchSnapshot = Array.from(new Float32Array(data));
            }
          });
        });
      }
    };
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => frame(time => {
      if (!window.suspendHostScheduling) callback(time);
    });
    const interval = window.setInterval.bind(window);
    window.setInterval = (callback, delay, ...args) => interval((...params) => {
      if (!window.suspendHostScheduling) callback(...params);
    }, delay, ...args);
  });
}

async function stateAt(observer, id) {
  return observer.evaluate(offset => {
    const state = window.matchSnapshot;
    return state ? { x: state[offset], z: state[offset + 2], shot: state[offset + 6], tick: state[0] } : null;
  }, playerOffset(id));
}

async function exercisePlayer(player, observer, id) {
  await player.bringToFront();
  if (!await player.evaluate(() => !!document.pointerLockElement)) {
    await player.locator('#view').click({ position: { x: 100, y: 100 } });
  }
  await expect.poll(() => player.evaluate(() => !!document.pointerLockElement)).toBe(true);
  await expect.poll(() => stateAt(observer, id)).not.toBeNull();
  const before = await stateAt(observer, id);
  await player.keyboard.down('KeyW');
  try {
    await expect.poll(async () => {
      const current = await stateAt(observer, id);
      return Math.hypot(current.x - before.x, current.z - before.z);
    }, { timeout: 5_000 }).toBeGreaterThan(0.4);
  } finally {
    await player.keyboard.up('KeyW');
  }
  await expect.poll(async () => {
    const current=await stateAt(observer,id);
    return current.shot<0||current.tick-current.shot>=30;
  }).toBe(true);
  // Don't move the mouse while locked: pointer movement changes the aim.
  await player.mouse.down();
  // Keep the button held long enough for guest input to reach the host between
  // snapshots; an immediate down/up can be lost when the guest is backgrounded.
  await player.waitForTimeout(100);
  await player.mouse.up();
  await expect.poll(async () => (await stateAt(observer, id)).shot).toBeGreaterThan(before.shot);
  await player.evaluate(() => document.exitPointerLock());
  await expect.poll(() => player.evaluate(() => document.pointerLockElement === null)).toBe(true);
}

async function openMatch(hostContext, guestContexts, baseURL, bots=0) {
    const host = await hostContext.newPage();
    await observeMatch(host);
    await host.goto(`${baseURL}/?webgl`);
    await host.getByRole('button', { name: 'New Game', exact: true }).click();
    await host.getByLabel('Your name').fill('Host');
    await host.getByRole('button', { name: 'Create Lobby' }).click();
    const guests = [];
    for (const [i, context] of guestContexts.entries()) {
      if (i > 0) await host.getByRole('button', { name: 'New Invite', exact: true }).click();
      const previousLink = guests.at(-1)?.invite;
      await expect.poll(() => host.locator('#outgoing').inputValue()).not.toBe(previousLink ?? '');
      const invite = await host.locator('#outgoing').inputValue();
      const guest = await context.newPage();
      await observeMatch(guest);
      await guest.goto(invite);
      await guest.getByLabel('Your name').fill(`Guest ${i + 1}`);
      await guest.getByRole('button', { name: 'Join Lobby' }).click();
      await expect(guest.locator('#outgoing')).toBeVisible();
      const reply = await hostContext.newPage();
      await reply.goto(await guest.locator('#outgoing').inputValue());
      await expect(reply.locator('#status')).toContainText('Reply delivered');
      await expect(guest.locator('#status')).toContainText('Joined.');
      await expect(host.locator('#roster')).toContainText(`Guest ${i + 1}`);
      await reply.close();
      guests.push({ guest, invite });
    }
    await host.bringToFront();
    await host.getByLabel('Bots per team').fill(String(bots));
    await host.getByRole('button', { name: 'Start Game' }).click();
    for (const { guest } of guests) await expect(guest.locator('#leaderboard')).toBeVisible();
    return {host,guests};
}

test('the host and both guests can move and fire, even when one guest leaves', async ({ browser, baseURL }) => {
  const hostContext = await browser.newContext(), guestContexts = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const {host,guests}=await openMatch(hostContext,guestContexts,baseURL);
    const observer = guests[0].guest;
    await exercisePlayer(host, observer, 0);
    // Simulate a background tab where rendering stops and timers are throttled.
    // Real guest packets must still drive the host simulation.
    await host.evaluate(() => { window.suspendHostScheduling = true; });
    for (const { guest } of guests) {
      const id = await guest.evaluate(() => window.matchPlayerId);
      expect(id).toBeGreaterThan(0);
      await exercisePlayer(guest, guest, id);
    }
    await guests[0].guest.goto('about:blank');
    const remaining=guests[1].guest;
    await expect(remaining.locator('#ranks')).not.toContainText('Guest 1');
    await expect(remaining.locator('#overlay')).toBeHidden();
    // The higher-numbered guest keeps their input identity after a peer is removed.
    await exercisePlayer(remaining,remaining,await remaining.evaluate(()=>window.matchPlayerId));
    await remaining.goto('about:blank');
    await expect(host.getByRole('button',{name:'Return to lobby'})).toBeVisible();
  } finally {
    await Promise.all([hostContext, ...guestContexts].map(context => context.close()));
  }
});

test('equal numbers of bots play and the host leaving ends the match', async ({ browser, baseURL }) => {
  const hostContext=await browser.newContext(), guestContext=await browser.newContext();
  try {
    const {host,guests}=await openMatch(hostContext,[guestContext],baseURL,2);
    const guest=guests[0].guest;
    for(const color of ['Blue','Red']){
      const names=guest.locator(`#ranks td.${color.toLowerCase()}`).filter({hasText:`${color} Bot`});
      await expect(names).toHaveCount(2);
    }
    await expect.poll(()=>stateAt(guest,2)).not.toBeNull();
    const before=await stateAt(guest,2);
    await expect.poll(async()=>{
      const after=await stateAt(guest,2);
      return Math.hypot(after.x-before.x,after.z-before.z);
    }).toBeGreaterThan(1);
    const tagPattern=/\[Server\] .+ \[shot\] <.+>/;
    const guestTag=guest.locator('#chatLog > div').filter({hasText:tagPattern}).first();
    await expect(guestTag).toBeVisible({timeout:40_000});
    await expect(host.locator('#chatLog')).toContainText(await guestTag.innerText());
    await host.goto('about:blank');
    await expect(guest.getByRole('button',{name:'Return to lobby'})).toBeVisible();
  } finally {
    await Promise.all([hostContext.close(),guestContext.close()]);
  }
});
