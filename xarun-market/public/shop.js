import { supabase, esc, usd, moneyCents, storagePublicUrl, localFallbackImage, getSessionUser, trackingCode, enableCopy } from './supabase-client.js';

const groups = ['Fashion', 'Electronics', 'Food'];
const FALLBACK_EXTS = ['png', 'webp', 'webp', 'webp', 'jpg', 'jpg', 'webp', 'webp', 'jpg', 'webp', 'jpg', 'jpg', 'jpg', 'png', 'jpg'];
const el = id => document.getElementById(id);
const read = (key, def) => { try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(def)); } catch { return def; } };
const save = (key, val) => localStorage.setItem(key, JSON.stringify(val));

let products = [];
let cart = read('cart', {});
let group = 'All';

// Expose catalog/cart/actions on window for chatbot.js compatibility
window.data = [];
window.cart = cart;

const categoryOf = i => products[i]?.category || groups[Math.floor(i / 5)] || 'Food';
const imgTag = i => {
  const p = products[i];
  if (!p) return '';
  const fallback = esc(localFallbackImage(p.image_path));
  return `<img class="photo" alt="${esc(p.name)}" loading="lazy" decoding="async" width="500" height="400" src="${esc(storagePublicUrl(p.image_path))}" data-fallback="${fallback}" onerror="if(this.dataset.step!=='1'){this.dataset.step='1';this.src=this.dataset.fallback;}else{this.onerror=null;this.src='/placeholder.svg';}">`;
};

function syncGlobals() {
  window.data = products.map(p => [
    p.name,
    p.price_cents / 100,
    p.description,
    p.category,
    p.image_path,
    storagePublicUrl(p.image_path),
    p.id
  ]);
  window.cart = cart;
}

function tile(i) {
  const p = products[i];
  return `<button class="tile" onclick="detail(${i})">${imgTag(i)}<small>${esc(p.category)}</small><span>${esc(p.name)}</span><b>${usd(p.price_cents / 100)}</b></button>`;
}

function favorites() { return read('favorites', []); }
function toggleSaved(i) {
  const saved = favorites();
  save('favorites', saved.includes(i) ? saved.filter(n => n !== i) : [...saved, i]);
  render();
}

function card(i) {
  const isSaved = favorites().includes(i);
  return `<article class="productwrap">${tile(i)}<div class="actions"><button onclick="change(${i},1)">Quick add</button><button aria-pressed="${isSaved}" onclick="toggleSaved(${i})">${isSaved ? '♥ Saved' : '♡ Save'}</button></div></article>`;
}

function render() {
  const q = el('search').value.toLowerCase();
  const ids = products
    .map((_, i) => i)
    .filter(i => (group === 'All' || products[i].category === group) && products[i].name.toLowerCase().includes(q));
  const sort = el('sort').selectedIndex;
  if (sort) ids.sort((a, b) => (products[a].price_cents - products[b].price_cents) * (sort === 1 ? 1 : -1));
  el('products').innerHTML = ids.map(card).join('') || 'No matching products.';
  el('filters').innerHTML = ['All', ...groups]
    .map(g => `<button class="${group === g ? 'active' : ''}" data-filter="${g}" aria-pressed="${group === g}">${g}</button>`)
    .join(' ');
  el('filters').querySelectorAll('button').forEach(b => { b.onclick = () => { group = b.dataset.filter; render(); }; });
  const count = Object.entries(cart).reduce((sum, [i, n]) => sum + (products[i] ? n : 0), 0);
  el('cart-count').textContent = count;
  el('bag').setAttribute('aria-label', `Cart (${count})`);
  syncGlobals();
}

function show(html, orders = false) {
  el('modal').classList.remove('saved-view');
  el('modal').removeAttribute('aria-labelledby');
  el('track').hidden = !orders;
  el('profile-menu').open = false;
  el('panel').innerHTML = html;
  if (!el('modal').open) el('modal').showModal();
  el('modal').scrollTop = 0;
}

function detail(i) {
  const p = products[i];
  if (!p) return;
  save('viewed', p.category);
  const recs = products
    .map((_, j) => j !== i && products[j].category === p.category ? `<button onclick="detail(${j})">${esc(products[j].name)}</button>` : '')
    .join(' ');
  show(`<h2>${esc(p.name)}</h2>${imgTag(i)}<p>${esc(p.description)}</p><p>In stock · ${moneyCents(p.price_cents)}</p><button class="buy" onclick="change(${i},1)">Add to cart</button><h3>Recommended for you</h3>${recs}`);
}

function change(i, n) {
  cart[i] = (cart[i] || 0) + n;
  if (cart[i] <= 0) delete cart[i];
  save('cart', cart);
  render();
  basket();
}

const totalCents = () => Object.entries(cart).reduce((s, [i, n]) => s + (products[i] ? n * products[i].price_cents : 0), 0);

function basket() {
  const entries = Object.entries(cart).filter(([i, n]) => products[i] && n > 0);
  show('<h2>Your cart</h2>' + (entries.length
    ? entries.map(([i, n]) => `<div class="row">${esc(products[i].name)} · ${moneyCents(products[i].price_cents * n)}<p><button aria-label="Decrease quantity" onclick="change(${i},-1)">−</button> ${n} <button aria-label="Increase quantity" onclick="change(${i},1)">+</button> <button onclick="change(${i},-${n})">Remove</button></p></div>`).join('')
      + `<p>Total <b>${moneyCents(totalCents())}</b></p><button class="buy" onclick="checkout()">Checkout</button>`
    : 'Your cart is empty.'));
}

async function checkout() {
  const user = await getSessionUser();
  if (!user) {
    show('<h2>Sign in to checkout</h2><p>Your orders will be saved to your account. Your cart is saved in this browser.</p><a class="primary" href="/account?return=checkout">Sign in with email</a>');
    return;
  }

  const entries = Object.entries(cart).filter(([i, n]) => products[i] && n > 0);
  if (!entries.length) { basket(); return; }

  show('<h2>Checkout</h2><p id="delivery-loading" role="status">Checking delivery details…</p>');
  const loading = el('delivery-loading');
  let previous;
  let failed = false;
  try {
    const {data, error} = await supabase.from('orders')
      .select('customer_name,customer_phone,customer_city,customer_address,method')
      .eq('user_id', user.id)
      .order('created_at', {ascending:false})
      .order('id', {ascending:false})
      .limit(1).maybeSingle();
    if (error) throw error;
    previous = data;
  } catch {
    failed = true;
  }
  if (!el('modal').open || loading !== el('delivery-loading')) return;
  const fields = [
    ['Name', 'customer_name', 2, 240, 'name'],
    ['Phone', 'customer_phone', 5, 40, 'tel'],
    ['City', 'customer_city', 2, 240, 'address-level2'],
    ['Address', 'customer_address', 4, 240, 'street-address']
  ];
  const saved = fields.map(([, key]) => previous?.[key]?.trim() || '');
  const methods = ['EVC Plus', 'Zaad', 'eDahab', 'Cash on delivery'];
  const reusable = methods.includes(previous?.method) &&
    fields.every(([, , min, max], i) => saved[i].length >= min && saved[i].length <= max);

  function drawOrder(review) {
    show(`<h2>${review ? 'Review order' : 'Checkout'}</h2>
      <p>${entries.map(([i, n]) => `${esc(products[i].name)} × ${n}`).join(' • ')}</p>
      ${failed ? '<p role="alert">Could not load your last delivery details. <button id="retry-details">Retry</button> or enter them below.</p>' : ''}
      <form id="order">
        ${review ? `<section class="tracking-line">
          <div style="overflow-wrap:anywhere"><strong>Deliver to</strong>
            <p>${esc(saved[0])} · ${esc(saved[1])}<br>${esc(saved[3])}, ${esc(saved[2])}</p>
            <strong>Payment</strong> · ${esc(previous.method)}
          </div>
          <button type="button" id="edit-delivery">Edit</button>
        </section>` : `
        ${fields.map(([label, key, min, max, auto], i) => `<label>${label}<input name="${key}" type="${auto === 'tel' ? 'tel' : 'text'}" autocomplete="${auto}" required minlength="${min}" maxlength="${max}" value="${esc(saved[i])}"></label>`).join('')}
        <label>Payment method<select>${methods.map(m => `<option${m === previous?.method ? ' selected' : ''}>${m}</option>`).join('')}</select></label>
        ${reusable ? '<button type="button" id="cancel-edit">Cancel changes</button>' : ''}`}
        <p>Demo checkout. No payment is collected.</p>
        <div class="checkout-footer">
          <p role="status" id="error"></p>
          <button type="submit" class="buy">Place order · ${moneyCents(totalCents())}</button>
        </div>
      </form>`);
    if (review) el('edit-delivery').onclick = () => drawOrder(false);
    else if (reusable) el('cancel-edit').onclick = () => drawOrder(true);
    if (failed) el('retry-details').onclick = checkout;
    el('order').onsubmit = event => submitOrder(event, review);
  }
  drawOrder(reusable);

  async function submitOrder(e, review) {
    e.preventDefault();
    const form = e.target;
    const button = form.querySelector('[type=submit]');
    if (button.disabled) return;
    const label = button.textContent;
    button.textContent = 'Placing order…';
    form.querySelector('#error').textContent = '';
    button.disabled = true;
    const items = entries.map(([i, n]) => [products[i].id, n]);
    const customer = review ? saved : [...form.querySelectorAll('input')].map(f => f.value.trim());
    const method = review ? previous.method : form.querySelector('select').value;
    const controls = form.querySelectorAll('button, input, select');
    controls.forEach(control => control.disabled = true);
    try {
      if ((await getSessionUser())?.id !== user.id) throw Error('Account changed. Please reopen checkout.');
      const fingerprint = JSON.stringify([user.id, items, customer, method]);
      const pending = read('pendingOrder', null);
      const id = pending?.fingerprint === fingerprint ? pending.id : 'XM-' + crypto.randomUUID().toUpperCase();
      save('pendingOrder', { id, fingerprint });
      const { data, error } = await supabase.rpc('place_order', {
        p_id: id,
        p_items: items,
        p_customer: customer,
        p_method: method
      });
      if (error) throw new Error(error.message);
      save('pendingOrder', null);
      cart = {};
      save('cart', cart);
      render();
      const code = trackingCode(data?.id || id);
      show(`<h2>Order confirmed</h2><p>Tracking number</p><div class="tracking-line"><b>${esc(code)}</b><button type="button" data-copy>Copy</button></div><p>Find this number again in My orders next to Cart.</p><button type="button" class="buy" id="track-now">Track order</button> <a href="/account">View my orders</a>`);
      enableCopy(el('panel'));
      el('track-now').onclick = () => {
        openTrack();
        el('number').value = code;
        el('lookup').requestSubmit();
      };
    } catch (err) {
      form.querySelector('#error').textContent = err.message || 'Unable to place order. Please try again.';
      button.textContent = label;
      controls.forEach(control => control.disabled = false);
    }
  }
}

async function openMyOrders() {
  show('<h2>My orders</h2><p id="orders-loading" role="status">Loading orders…</p>', true);
  const pending = el('orders-loading');
  const current = () => el('modal').open && el('orders-loading') === pending;
  try {
    const user = await getSessionUser();
    if (!current()) return;
    if (!user) {
      show('<h2>My orders</h2><p>Sign in to see your orders and delivery updates.</p><a class="primary" href="/account#history">Sign in</a>', true);
      return;
    }
    const {data, error} = await supabase.from('orders')
      .select('id, created_at, items, total_cents, status')
      .eq('user_id', user.id)
      .order('created_at', {ascending:false}).order('id', {ascending:false}).limit(5);
    if (error) throw error;
    if (!current() || (await getSessionUser())?.id !== user.id) throw Error('Account changed');
    if (!current()) return;
    if (!data?.length) {
      show('<h2>My orders</h2><p>No orders yet. Your purchases will appear here after checkout.</p><button class="buy" id="browse-products">Shop products</button>', true);
      el('browse-products').onclick = () => { el('modal').close(); location.hash = 'shop'; };
      return;
    }
    show(`<h2>My orders</h2>${data.map(order => {
      const date = new Date(order.created_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
      const items = Array.isArray(order.items) ? order.items : [];
      return `<article class="quick-order">
        <div><small>${esc(date)}</small><span class="badge ${esc(order.status)}">${esc(order.status)}</span></div>
        <p>${items.map(item => esc(item.name) + ' × ' + esc(item.qty)).join(', ')}</p>
        <div><span><b>${esc(trackingCode(order.id))}</b> <button type="button" data-copy>Copy</button></span><strong>${moneyCents(order.total_cents)}</strong></div>
      </article>`;
    }).join('')}<p><a href="/account#history">View full order history →</a></p>`, true);
    enableCopy(el('panel'));
  } catch {
    if (!current()) return;
    show('<h2>My orders</h2><p>Could not load your orders.</p><button id="retry-orders">Try again</button>', true);
    el('retry-orders').onclick = openMyOrders;
  }
}

function openTrack() {
  show(`<h2>Track your order</h2>
    <form id="lookup"><label>Tracking number<input required id="number" spellcheck="false" autocomplete="off" placeholder="XM-56EC-98BD-9AA7"></label><button class="buy" type="submit">Find order</button></form>
    <p id="status" role="status"></p>`);
  el('number').focus();
  el('lookup').onsubmit = async e => {
    e.preventDefault();
    const id = el('number').value.replace(/\s/g, '').toUpperCase();
    const status = el('status');
    status.textContent = 'Checking your order…';
    const submit = e.target.querySelector('button');
    submit.disabled = true;
    try {
      const { data, error } = await supabase.rpc('track_order', { p_id: id });
      if (error) throw error;
      status.textContent = data
        ? `${data.status} · ${moneyCents(data.total_cents)} · ${data.method}`
        : 'Order not found.';
    } catch {
      status.textContent = 'Tracking is unavailable. Please try again.';
    } finally {
      submit.disabled = false;
    }
  };
}

function browse(department) {
  group = department;
  el('search').value = '';
  render();
}

// Expose functions used by inline onclick handlers & chatbot.js
Object.assign(window, { detail, change, toggleSaved, basket, checkout, browse, categoryOf });

async function loadProducts() {
  try {
    const { data, error } = await supabase
      .from('products')
      .select('id, name, price_cents, category, description, image_path')
      .eq('active', true)
      .order('sort_order')
      .order('id');
    if (error) throw error;
    products = data || [];
  } catch {
    try {
      const res = await fetch('/catalog.json');
      const fallback = await res.json();
      products = fallback.map((p, i) => ({
        id: i,
        name: p[0],
        price_cents: Math.round(Number(p[1]) * 100),
        category: groups[Math.floor(i / 5)],
        description: p[2],
        image_path: `${i}.${FALLBACK_EXTS[i] || 'jpg'}`
      }));
    } catch {
      el('products').textContent = 'Unable to load products right now.';
      return;
    }
  }
  render();
  if (new URLSearchParams(location.search).get('open') === 'cart') {
    history.replaceState(null, '', location.pathname + location.hash);
    basket();
  }
}

el('my-orders').onclick = openMyOrders;
el('bag').onclick = basket;
el('modal-close').onclick = () => el('modal').close();
el('sort').onchange = render;
function revealCatalog() {
  const heading = el('shop');
  const top = heading.getBoundingClientRect().top;
  if (top > 160 || top < 60) heading.scrollIntoView({behavior:'instant'});
}
el('search').oninput = () => {
  group = 'All';
  render();
  revealCatalog();
};
el('market-search').onsubmit = event => {
  event.preventDefault();
  render();
  el('search').blur();
  el('shop').scrollIntoView();
};
el('track').onclick = openTrack;
if (location.hash === '#track') openTrack();
function showSaved() {
  const ids = favorites().filter(i => Number.isInteger(i) && products[i]).reverse();
  const heart = el('saved').querySelector('svg').outerHTML;
  const rows = ids.map(i => {
    const p = products[i];
    return `<li class="wish-row">
      <button class="wish-info" data-view="${i}">${imgTag(i)}
        <span><small>${esc(p.category)}</small><strong>${esc(p.name)}</strong><b>${usd(p.price_cents / 100)}</b></span>
      </button>
      <button class="wish-remove" data-remove="${i}" aria-label="Remove ${esc(p.name)} from saved" title="Remove from saved">${heart}</button>
      <button class="wish-add" data-add="${i}">Add to cart</button>
    </li>`;
  }).join('');
  show(`<section class="wishlist">
    <h2 id="wish-title">Saved${ids.length ? ` <span>${ids.length}</span>` : ''}</h2>
    ${rows ? `<ul>${rows}</ul>` : `<div class="wish-empty">
      <div class="wish-art" aria-hidden="true">${heart}</div>
      <h3>No saved items yet</h3>
      <p>Tap the heart on a product to keep it here for later.</p>
      <button class="wish-add" id="wish-browse">Explore products &rarr;</button>
    </div>`}
  </section>`);
  const modal = el('modal');
  modal.classList.add('saved-view');
  modal.setAttribute('aria-labelledby', 'wish-title');
  const list = el('panel').querySelector('.wishlist');
  list.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    const {add, view, remove} = button.dataset;
    if (add !== undefined) return change(Number(add), 1);
    if (view !== undefined) return detail(Number(view));
    if (remove !== undefined) {
      const top = modal.scrollTop;
      const pos = ids.indexOf(Number(remove));
      toggleSaved(Number(remove));
      showSaved();
      modal.scrollTop = top;
      const remaining = modal.querySelectorAll('[data-remove]');
      (remaining[pos] || remaining[pos-1] || el('wish-browse')).focus();
    } else if (button.id === 'wish-browse') {
      modal.close();
      browse('All');
      el('shop').scrollIntoView();
    }
  };
}
el('saved').onclick = showSaved;
document.querySelectorAll('[data-dept]').forEach(a => a.onclick = () => browse(a.dataset.dept));
document.body.classList.toggle('dark', read('dark', false));
const profile = el('profile-menu');
document.addEventListener('click', e => {
  if (!profile.contains(e.target)) profile.open = false;
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && profile.open) {
    profile.open = false;
    profile.querySelector('summary').focus();
  }
});
profile.addEventListener('focusout', e => {
  if (e.relatedTarget && !profile.contains(e.relatedTarget)) profile.open = false;
});
supabase.auth.onAuthStateChange((event, session) => {
  el('profile-link').textContent = session?.user ? 'My profile' : 'Sign in';
  el('logout').hidden = !session?.user;
});
el('logout').onclick = async () => {
  el('logout').disabled = true;
  try {
    const {error} = await supabase.auth.signOut({scope:'local'});
    if (error) throw error;
    location.replace('/');
  } catch {
    show('<h2>Sign out failed</h2><p>Please try again.</p>');
  } finally {
    el('logout').disabled = false;
  }
};
el('settings').onclick = () => {
  show('<h2>Settings</h2><label class="theme-toggle">Dark mode<input id="theme" type="checkbox" role="switch"></label><p>Applies to the storefront on this device.</p>');
  const theme = el('theme');
  theme.checked = document.body.classList.contains('dark');
  theme.onchange = () => {
    document.body.classList.toggle('dark', theme.checked);
    save('dark', theme.checked);
  };
};

loadProducts();
