import { supabase, esc, moneyCents, storagePublicUrl, localFallbackImage, isAdminUser, trackingCode } from './supabase-client.js';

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

function renderProducts() {
  const container = document.querySelector('#product-list');
  if (!container) return;
  container.innerHTML = products.map(p => {
    const fallback = esc(localFallbackImage(p.image_path));
    return `<article class="orderrow" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
      <img src="${esc(storagePublicUrl(p.image_path))}" data-fallback="${fallback}" onerror="if(this.dataset.step!=='1'){this.dataset.step='1';this.src=this.dataset.fallback;}else{this.onerror=null;this.src='/placeholder.svg';}" alt="${esc(p.name)}" style="width:64px;height:64px;object-fit:contain;background:#fff;border:1px solid #d8ded5;border-radius:8px;padding:4px">
      <div style="flex:1;min-width:180px">
        <b>${esc(p.name)}</b> <small>(${esc(p.category)})</small><br>
        <small>${moneyCents(p.price_cents)} · <code>${esc(p.image_path)}</code> · ${p.active ? 'Active' : 'Hidden'}</small>
      </div>
      <label style="margin:0;font-size:13px">Upload image
        <input type="file" accept="image/png,image/jpeg,image/webp" data-upload-id="${p.id}" data-path="${esc(p.image_path)}" style="max-width:220px;font-size:12px">
      </label>
    </article>`;
  }).join('');

  container.querySelectorAll('[data-upload-id]').forEach(input => {
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const ext = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' }[file.type] || 'jpg';
      const id = Number(input.dataset.uploadId);
      const path = `${id}.${ext}`;
      message.textContent = `Uploading image for product #${id}…`;
      try {
        const { error: uploadError } = await supabase.storage
          .from('product-images')
          .upload(path, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
        if (uploadError) throw uploadError;
        const { error: updateError } = await supabase
          .from('products')
          .update({ image_path: path })
          .eq('id', id);
        if (updateError) throw updateError;
        message.textContent = `Updated image for product #${id} in Supabase Storage.`;
        await dashboard();
      } catch (err) {
        message.textContent = err.message || 'Image upload failed.';
      }
    };
  });
}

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
    <section class="metrics">${metrics.map(([label, value]) => `<article><span>${label}</span><strong>${value}</strong></article>`).join('')}</section>
    <div class="sectiontitle"><h2 id="orderlist">Orders</h2><span id="count"></span></div>
    <div class="toolbar">
      <input id="find" aria-label="Search orders" placeholder="Search customer, city or order number">
      <button id="refresh">Refresh</button>
      <button id="lock">Sign out</button>
    </div>
    <div class="statusfilters" role="group" aria-label="Filter by order status">
      ${['All', ...statuses].map(s => `<button data-status="${s}" aria-pressed="${s === selectedStatus}">${s}</button>`).join('')}
    </div>
    <section id="list"></section>
    <div class="sectiontitle" style="margin-top:34px"><h2 id="catalog">Products &amp; images</h2><span>Supabase Storage</span></div>
    <section id="product-list"></section>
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
    await supabase.auth.signOut();
    location.replace('/account');
  };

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
