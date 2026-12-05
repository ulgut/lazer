import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';

const files = new Map(Object.entries({
  '/': ['index.html', 'text/html'],
  '/index.html': ['index.html', 'text/html'],
  '/main.js': ['main.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
  '/chat.css': ['chat.css', 'text/css'],
  '/lazer_bg.wasm': ['lazer_bg.wasm', 'application/wasm'],
  '/three-LICENSE.txt': ['three-LICENSE.txt', 'text/plain'],
}));

const server = createServer((req, res) => {
  const file = files.get(req.url?.split('?')[0]);
  if (!file || !['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(404).end();
    return;
  }
  const [name, type] = file;
  const stream = createReadStream(new URL(`./dist/${name}`, import.meta.url));
  stream.on('error', () => {
    if (res.headersSent) res.destroy();
    else res.writeHead(503, { 'Content-Type': 'text/plain' }).end('Run npm run build first.');
  });
  stream.on('open', () => {
    res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') { stream.destroy(); res.end(); }
    else stream.pipe(res);
  });
});

const host = process.env.HOST || '127.0.0.1', port = Number(process.env.PORT || 8080);
server.listen(port, host, () => console.log(`Lazer: http://${host}:${port}/`));
