// Local static server for the Supabase-backed storefront in site/.
// Runs the full storefront, Auth, Postgres (RLS), and Storage flows using the public publishable key.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import '../build.mjs';

const port = Number(process.env.PORT || 3000);
const root = path.resolve('site');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};

http.createServer((req, res) => {
  const urlPath = new URL(req.url, `http://127.0.0.1:${port}`).pathname;
  const routes = { '/': '/index.html', '/account': '/account.html', '/admin': '/admin.html' };
  const target = routes[urlPath] || urlPath;
  const filePath = path.resolve(root, '.' + target);
  if (!filePath.startsWith(root) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': mime[ext] || 'application/octet-stream',
    'Referrer-Policy': 'no-referrer'
  });
  fs.createReadStream(filePath).pipe(res);
}).listen(port, '127.0.0.1', () => {
  console.log(`Xarun Market (Supabase) listening on http://127.0.0.1:${port}`);
});
