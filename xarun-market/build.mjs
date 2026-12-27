import fs from 'node:fs';
import path from 'node:path';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://ilzqdajguzxjbfdzohkm.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_U42nks1lCYW2Q-UOj8mS1A_7yIVYmXU';
const STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'product-images';
const extMap = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' };

fs.rmSync('site', { recursive: true, force: true });
fs.mkdirSync('site/products', { recursive: true });
fs.mkdirSync('site/vendor', { recursive: true });

// Copy static frontend assets from public/
for (const entry of fs.readdirSync('public', { withFileTypes: true })) {
  if (entry.isDirectory()) continue;
  fs.copyFileSync(path.join('public', entry.name), path.join('site', entry.name));
}

// Copy bundled product images with proper extensions as fallback before Storage upload
const catalog = JSON.parse(fs.readFileSync('public/catalog.json', 'utf8'));
for (let i = 0; i < catalog.length; i++) {
  const mime = fs.readFileSync(`public/products/${i}.type`, 'utf8').trim();
  const ext = extMap[mime] || 'jpg';
  fs.copyFileSync(`public/products/${i}.image`, `site/products/${i}.${ext}`);
}

// Copy pinned @supabase/supabase-js browser bundle (no external CDN dependency)
const supabaseBundle = 'node_modules/@supabase/supabase-js/dist/umd/supabase.js';
if (!fs.existsSync(supabaseBundle)) {
  throw new Error('Missing @supabase/supabase-js browser bundle. Run npm install first.');
}
fs.copyFileSync(supabaseBundle, 'site/vendor/supabase.js');

// Public runtime config (publishable key ONLY — never put a secret/service_role key here)
const configJs = `window.XARUN_SUPABASE = ${JSON.stringify({
  url: SUPABASE_URL,
  publishableKey: SUPABASE_PUBLISHABLE_KEY,
  storageBucket: STORAGE_BUCKET
})};\n`;
fs.writeFileSync('site/supabase-config.js', configJs);

// Netlify headers for caching & privacy
fs.writeFileSync('site/_headers', `/*
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff

/products/*
  Cache-Control: public, max-age=86400

/vendor/*
  Cache-Control: public, max-age=86400
`);

console.log(`Built static Supabase storefront in site/ (${catalog.length} products).`);
