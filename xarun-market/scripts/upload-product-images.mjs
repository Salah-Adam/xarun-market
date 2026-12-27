// One-time script to upload local product images (public/products/0..14.image)
// to the Supabase Storage `product-images` bucket using a server-only secret key.
// Usage: SUPABASE_URL=... SUPABASE_SECRET_KEY=sb_secret_... node scripts/upload-product-images.mjs
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
if (!url || !secretKey) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY in .env or environment first.');
}

const supabase = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const extMap = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' };
const catalog = JSON.parse(fs.readFileSync('public/catalog.json', 'utf8'));

for (let i = 0; i < catalog.length; i++) {
  const mime = fs.readFileSync(`public/products/${i}.type`, 'utf8').trim();
  const ext = extMap[mime] || 'jpg';
  const objectPath = `${i}.${ext}`;
  const bytes = fs.readFileSync(`public/products/${i}.image`);

  const { error } = await supabase.storage
    .from('product-images')
    .upload(objectPath, bytes, { contentType: mime, upsert: true, cacheControl: '3600' });
  if (error) {
    console.error(`Failed ${objectPath}:`, error.message);
    process.exitCode = 1;
    continue;
  }
  console.log(`Uploaded ${objectPath} (${bytes.length} bytes, ${mime})`);
}
