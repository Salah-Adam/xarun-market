import { supabase, esc, moneyCents, storagePublicUrl, isAdminUser, trackingCode } from './supabase-client.js';

const workspace = document.querySelector('#workspace');
const message = document.querySelector('#message');
const statuses = ['Received', 'Packing', 'Shipped', 'Delivered', 'Cancelled'];

let orders = [];
let products = [];
let query = '';
let selectedStatus = 'All';

function renderOrders() {
  const matching = orders.filter(order =>
    (selectedStatus === 'All' || order.status === selectedStatus) &&
    `${order.id} ${trackingCode(order.id)} ${order.customer_name} ${order.customer_city} ${order.customer_phone}`.toLowerCase().includes(query.toLowerCase())
  );
  document.querySelector('#count').textContent = `${matching.length} orders`;
  document.querySelector('#list').innerHTML = matching.map(order => {
    const items = Array.isArray(order.items) ? order.items : [];
    const created = new Date(order.created_at).toISOString().replace('T', ' ').slice(0, 16);
    return `<article class="orderrow">
      <div class="orderheading">
        <div><b>${esc(order.customer_name)}</b><small>${esc(order.customer_city)} · ${esc(created)} UTC</small></div>
        <span class="badge ${esc(order.status)}">${esc(order.status)}</span>
        <b>${moneyCents(order.total_cents)}</b>
      </div>
      <details>
        <summary>View order details</summary>
        <p class="orderid" title="${esc(order.id)}">${esc(trackingCode(order.id))}</p>
        <div class="detailgrid">
          <section><h3>Delivery</h3><p>${esc(order.customer_phone)}</p><p>${esc(order.customer_address)}, ${esc(order.customer_city)}</p></section>
          <section><h3>Items</h3><ul>${items.map(item => `<li>${esc(item.name)} × ${item.qty} · ${moneyCents(item.qty * item.price_cents)}</li>`).join('')}</ul><p>${esc(order.method)} · Simulated payment</p></section>
        </div>
        <label>Update fulfillment<select data-id="${esc(order.id)}">${statuses.map(s => `<option ${order.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      </details>
    </article>`;
  }).join('') || `<div class="empty"><h3>No orders to show</h3><p>${orders.length ? 'Try a different status or search.' : 'Customer purchases will appear here after checkout.'}</p></div>`;
}

const $ = id => document.getElementById(id);
const editor = $('editor');
const form = $('new-product');
const bucket = supabase.storage.from('product-images');
let previewUrl;
const norm = s => s.trim().replace(/\s+/g,' ').toLowerCase();

function renderProducts() {
  const found = products.filter(p => norm(p.name+' '+p.category).includes(norm($('product-search').value)));
  $('product-count').textContent = found.length + ' products';
  $('product-list').innerHTML = found.map(p => `<article class="sku">
    <img src="${esc(storagePublicUrl(p.image_path))}" alt="${esc(p.name)}" loading="lazy" onerror="this.onerror=null;this.src='/placeholder.svg'">
    <div><small>${esc(p.category)} · ${p.active?'Active':'Hidden'}</small><h3>${esc(p.name)}</h3><strong>${moneyCents(p.price_cents)}</strong></div>
    <section class="sku-actions"><button data-price="${p.id}">Edit price</button>
    <button data-photo="${p.id}">Change photo</button></section>
    <input type="file" id="file-${p.id}" hidden accept="image/png,image/jpeg,image/webp">
  </article>`).join('') || '<p>No matching products.</p>';
  document.querySelectorAll('[data-price]').forEach(btn => {
    btn.onclick = () => editPrice(products.find(p => p.id === Number(btn.dataset.price)));
  });
  document.querySelectorAll('[data-photo]').forEach(btn => {
    const id = Number(btn.dataset.photo);
    const picker = $('file-'+id);
    btn.onclick = () => picker.click();
    picker.onchange = async () => {
      if (!picker.files[0]) return;
      btn.disabled = true;
      btn.textContent = 'Uploading…';
      try {
        const path = await upload(picker.files[0]);
        const {error} = await supabase.from('products').update({image_path:path}).eq('id',id).select('id').single();
        if (error) throw error;
        products.find(p => p.id === id).image_path = path;
        renderProducts();
        message.textContent = 'Photo updated.';
      } catch (err) {
        message.textContent = err.message;
        btn.disabled = false;
        btn.textContent = 'Change photo';
        picker.value = '';
      }
    };
  });
}

function editPrice(product) {
  const dialog = $('price-editor');
  const input = $('price-input');
  const save = $('price-save');
  const cancel = $('price-cancel');
  const original = product.price_cents;
  $('price-product').textContent = product.name + ' · ' + moneyCents(original);
  $('price-error').textContent = '';
  input.value = (original / 100).toFixed(2);
  cancel.onclick = () => dialog.close();
  dialog.oncancel = e => { if (save.disabled) e.preventDefault(); };
  $('price-form').onsubmit = async e => {
    e.preventDefault();
    if (save.disabled || !input.reportValidity()) return;
    const cents = Math.round(input.valueAsNumber * 100);
    if (cents === original) { dialog.close(); return; }
    save.disabled = cancel.disabled = input.disabled = true;
    save.textContent = 'Saving…';
    try {
      const {data,error} = await supabase.from('products')
        .update({price_cents:cents}).eq('id',product.id).eq('price_cents',original)
        .select('price_cents').maybeSingle();
      if (error) throw error;
      if (!data) throw Error('Price changed elsewhere. Reload this page before trying again.');
      product.price_cents = data.price_cents;
      dialog.close();
      renderProducts();
      message.textContent = product.name + ' updated from ' + moneyCents(original) + ' to ' + moneyCents(data.price_cents) + '.';
    } catch (err) {
      $('price-error').textContent = err.message || 'Unable to save the price.';
    } finally {
      save.disabled = cancel.disabled = input.disabled = false;
      save.textContent = 'Save price';
    }
  };
  dialog.showModal();
  input.select();
}

function checkFile(file) {
  const ext = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[file?.type];
  if (!ext || !file.size || file.size > 5242880) throw Error('Choose a JPG, PNG or WebP up to 5 MB.');
  return ext;
}

async function upload(file) {
  const ext = checkFile(file);
  const path = Date.now() + String(crypto.getRandomValues(new Uint32Array(1))[0]).padStart(10,'0') + '.' + ext;
  const {error} = await bucket.upload(path,file,{contentType:file.type,upsert:false});
  if (error) throw error;
  return path;
}

$('dismiss').onclick = () => editor.close();
editor.oncancel = e => { if ($('publish').disabled) e.preventDefault(); };
editor.onclose = () => {
  form.reset();
  $('problem').textContent = '';
  $('preview').hidden = true;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
};
form.elements.photo.onchange = async e => {
  const img = $('preview');
  img.hidden = true;
  $('problem').textContent = '';
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  const file = e.target.files[0];
  if (!file) return;
  try {
    checkFile(file);
    img.src = previewUrl = URL.createObjectURL(file);
    await img.decode();
    img.hidden = false;
  } catch (err) {
    e.target.value = '';
    $('problem').textContent = err.message;
  }
};
form.onsubmit = async e => {
  e.preventDefault();
  const btn = $('publish');
  if (btn.disabled) return;
  const data = new FormData(form);
  const name = data.get('title').trim();
  const desc = data.get('description').trim();
  btn.disabled = $('dismiss').disabled = true;
  btn.textContent = 'Publishing…';
  try {
    if (!name || !desc) throw Error('Enter a product name and description.');
    if (products.some(p => norm(p.name) === norm(name))) throw Error('A product with this name already exists.');
    await $('preview').decode();
    const path = await upload(data.get('photo'));
    const {error} = await supabase.rpc('add_market_product',{
      p_name:name,p_category:data.get('category'),p_price_cents:Math.round(Number(data.get('price'))*100),
      p_description:desc,p_image_path:path
    });
    if (error) throw error;
    editor.close();
    message.textContent = name + ' published.';
    location.hash = 'catalog';
    await dashboard();
  } catch (err) {
    if (editor.open) $('problem').textContent = err.message;
    else message.textContent = 'Published. Refresh to reload the catalog.';
  } finally {
    btn.disabled = $('dismiss').disabled = false;
    btn.textContent = 'Publish product';
  }
};

function showTab() {
  const tab = ['#orderlist','#catalog'].includes(location.hash) ? location.hash : '#overview';
  $('heading').textContent = {'#overview':'Store overview','#orderlist':'Orders','#catalog':'Products'}[tab];
  document.querySelectorAll('aside nav a').forEach(a => {
    if (a.hash === tab) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  $('summary').hidden = tab !== '#overview';
  $('orders-panel').hidden = tab === '#catalog';
  $('catalog-panel').hidden = tab !== '#catalog';
  $('orders-label').textContent = tab === '#overview' ? 'Orders' : 'All orders';
  window.scrollTo(0,0);
}
window.addEventListener('hashchange', () => { if ($('summary')) showTab(); });

async function dashboard() {
  const [ordersRes, productsRes] = await Promise.all([
    supabase.from('orders').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }),
    supabase.from('products').select('*').order('sort_order').order('id')
  ]);
  if (ordersRes.error) throw ordersRes.error;
  if (productsRes.error) throw productsRes.error;
  orders = ordersRes.data || [];
  products = productsRes.data || [];

  document.body.classList.add('unlocked');
  document.querySelector('#heading').textContent = 'Store overview';
  const metrics = [
    ['Total orders', orders.length],
    ['To pack', orders.filter(order => order.status === 'Received').length],
    ['On the way', orders.filter(order => order.status === 'Shipped').length],
    ['Active order value', moneyCents(orders.filter(order => order.status !== 'Cancelled').reduce((sum, order) => sum + order.total_cents, 0))]
  ];

  workspace.innerHTML = `
    <section id="summary" class="metrics">${metrics.map(([label, value]) => `<article><span>${label}</span><strong>${value}</strong></article>`).join('')}</section>
    <section id="orders-panel" class="console"><div class="sectiontitle"><h2 id="orders-label">Orders</h2><span id="count"></span></div>
    <div class="toolbar">
      <input id="find" aria-label="Search orders" placeholder="Search customer, city or order number">
      <button id="refresh">Refresh</button>

    </div>
    <div class="statusfilters" role="group" aria-label="Filter by order status">
      ${['All', ...statuses].map(s => `<button data-status="${s}" aria-pressed="${s === selectedStatus}">${s}</button>`).join('')}
    </div>
    <section id="list"></section>
    </section>
    <section id="catalog-panel" hidden>
      <div class="toolbar"><input type="search" id="product-search" aria-label="Search products" placeholder="Search products or categories"><button id="add">+ Add product</button></div>
      <p id="product-count"></p><section id="product-list"></section>
    </section>
  `;

  const search = document.querySelector('#find');
  search.value = query;
  search.oninput = () => { query = search.value; renderOrders(); };

  document.querySelector('.statusfilters').onclick = event => {
    const status = event.target.dataset.status;
    if (!status) return;
    selectedStatus = status;
    document.querySelectorAll('[data-status]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.status === selectedStatus));
    renderOrders();
  };

  document.querySelector('#list').onchange = async event => {
    const field = event.target;
    const previous = orders.find(order => order.id === field.dataset.id);
    if (!previous) return;
    field.disabled = true;
    try {
      const { error } = await supabase.from('orders').update({ status: field.value }).eq('id', field.dataset.id);
      if (error) throw error;
      message.textContent = 'Order status updated.';
      await dashboard();
    } catch (error) {
      field.value = previous.status;
      field.disabled = false;
      message.textContent = error.message || 'Unable to update order status.';
    }
  };

  document.querySelector('#refresh').onclick = async () => {
    try { message.textContent = ''; await dashboard(); } catch (err) { message.textContent = err.message; }
  };
  document.querySelector('#lock').onclick = async () => {
    const {error} = await supabase.auth.signOut();
    if (error) { message.textContent = error.message; return; }
    location.replace('/account');
  };

  $('add').onclick = () => editor.showModal();
  $('product-search').oninput = renderProducts;
  showTab();
  renderOrders();
  renderProducts();
}

async function init() {
  workspace.replaceChildren();
  document.body.classList.remove('unlocked');
  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!session?.user || !(await isAdminUser(session.user))) {
      location.replace('/account');
      return;
    }
    message.textContent = '';
    await dashboard();
  } catch (error) {
    message.textContent = error.message || 'Unable to load store administration.';
  }
}

init();
