import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { answer } from '../public/chatbot-core.js';

const catalog = JSON.parse(fs.readFileSync('public/catalog.json', 'utf8'));

test('product search respects category and budget', () => {
  assert.deepEqual(answer('headphones', catalog).ids, [5]);
  assert.deepEqual(answer('food under $5', catalog).ids, [14, 12, 13]);
  assert.deepEqual(answer('bariis', catalog).ids, [10]);
  assert.deepEqual(answer('products under $1', catalog).ids, []);
});

test('cart totals use current quantities and prices', () => {
  assert.match(answer('my cart', catalog, { 0: 2, 14: 3 }).text, /\$34\.00/);
  assert.match(answer('my cart', catalog, {}).text, /empty/);
});

test('help stays within known store information', () => {
  assert.match(answer('payment options', catalog).text, /no real payment/);
  assert.equal(answer('track my order', catalog).action, 'track');
  assert.equal(answer('reset password', catalog).action, 'account');
  assert.match(answer('shipping', catalog).text, /not listed/);
  assert.match(answer('weather forecast', catalog).text, /couldn’t find/);
});

test('built static site includes pages, Supabase client, chatbot, and all 15 fallback product images', async () => {
  await import('../build.mjs');
  for (const file of [
    'site/index.html',
    'site/account.html',
    'site/admin.html',
    'site/shop.js',
    'site/account.js',
    'site/admin.js',
    'site/supabase-client.js',
    'site/supabase-config.js',
    'site/vendor/supabase.js',
    'site/chatbot.js',
    'site/chatbot-core.js',
    'site/chatbot.css'
  ]) {
    assert.ok(fs.existsSync(file), `Missing built file: ${file}`);
  }
  const products = fs.readdirSync('site/products').filter(name => /\.(png|jpg|webp)$/.test(name));
  assert.equal(products.length, 15, 'Expected 15 product images in site/products/');
  const config = fs.readFileSync('site/supabase-config.js', 'utf8');
  assert.match(config, /sb_publishable_/);
  assert.doesNotMatch(config, /sb_secret_|service_role/);
});
