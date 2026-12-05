import { once } from 'node:events';
import { expect, test } from '@playwright/test';
import WebSocket from 'ws';

test('unavailable lobby codes have the same public error', async ({ baseURL }) => {
  const sockets = [];
  const send = async (socket, payload) => {
    const result = once(socket, 'message');
    socket.send(JSON.stringify(payload));
    return JSON.parse((await result)[0]);
  };
  const socket = async () => {
    const ws = new WebSocket(new URL('/signal', baseURL.replace(/^http/, 'ws')), { origin: baseURL });
    sockets.push(ws);
    await once(ws, 'open');
    return ws;
  };
  try {
    const host = await socket();
    const room = await send(host, { type: 'create', name: 'Host' });
    expect(room.type).toBe('created');
    await send(host, { type: 'lock' });
    const expected = { type: 'error', text: 'Invalid code' };
    const unknown = `${room.code[0] === '0' ? '1' : '0'}${room.code.slice(1)}`;
    for (const code of ['bad', unknown, room.code]) {
      expect(await send(await socket(), { type: 'join', name: 'Guest', code })).toEqual(expected);
    }
  } finally {
    for (const ws of sockets) ws.close();
  }
});
