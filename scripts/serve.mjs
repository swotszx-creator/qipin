import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('../dist', import.meta.url)), port = process.env.PORT || 4173;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain' };
http.createServer((q, r) => {
  let p; try { p = path.join(dir, decodeURIComponent(q.url.split('?')[0])); } catch { return r.writeHead(400).end(); }
  if (p !== dir && !p.startsWith(dir + path.sep)) return r.writeHead(403).end();
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p)) return r.writeHead(404).end('404');
  r.writeHead(200, { 'content-type': (types[path.extname(p)] || 'application/octet-stream') + '; charset=utf-8' }).end(fs.readFileSync(p));
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
