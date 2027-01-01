import { supabase, esc, moneyCents, isAdminUser, trackingCode, enableCopy } from './supabase-client.js';

const historyPanel = document.querySelector('#history');
const feedback = document.querySelector('#feedback');
const signoutLink = document.querySelector('#signout');
const intro = feedback.previousElementSibling;

let recoveryMode = false;

async function loadHistory() {
  feedback.textContent = 'Loading your orders…';
  try {
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session?.user) {
      feedback.textContent = '';
      renderAuth('login');
      return;
    }
    if (await isAdminUser(session.user)) {
      location.replace('/admin');
      return;
    }
    const { data: orders, error } = await supabase
      .from('orders')
      .select('id, created_at, items, total_cents, method, status')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });
    if (error) throw error;

    signoutLink.hidden = false;
    feedback.textContent = `Signed in as ${session.user.email}`;
    const stages = ['Received', 'Packing', 'Shipped', 'Delivered'];
    intro.hidden = true;
    historyPanel.innerHTML = (orders?.length ? '<div class="orders-heading"><h2>My orders</h2><a href="/#track">Track order</a><button id="reload">Refresh status</button></div>' : '') +
      (orders || []).map(order => {
        const items = Array.isArray(order.items) ? order.items : [];
        const created = new Date(order.created_at).toISOString().replace('T', ' ').slice(0, 16);
        return `<article class="ordercard">
          <div class="orderheading"><div><b>${esc(trackingCode(order.id))}</b> <button type="button" data-copy>Copy</button></div><span class="badge ${esc(order.status)}">${esc(order.status)}</span></div>
          <small>${esc(created)} UTC</small>
          <ol class="progress">${order.status === 'Cancelled'
            ? '<li>Order cancelled</li>'
            : stages.map((s, i) => `<li class="${i <= stages.indexOf(order.status) ? 'reached' : ''}">${s}</li>`).join('')}</ol>
          <ul>${items.map(item => `<li>${esc(item.name)} × ${item.qty} <b>${moneyCents(item.price_cents * item.qty)}</b></li>`).join('')}</ul>
          <p>Total <b>${moneyCents(order.total_cents)}</b> · ${esc(order.method)}</p>
        </article>`;
      }).join('') +
      ((orders || []).length ? '' : '<section class="console"><h2>Your next find is waiting</h2><p>Your purchases will appear here after checkout.</p><a class="primary" href="/">Explore the market →</a></section>');
    enableCopy(historyPanel);
    const reload = document.querySelector('#reload');
    if (reload) reload.onclick = () => { reload.disabled = true; loadHistory(); };
  } catch (error) {
    feedback.textContent = error.message || 'Your order history is unavailable. Please try again.';
    historyPanel.innerHTML = '<button id="retry">Try again</button>';
    document.querySelector('#retry').onclick = loadHistory;
  }
}

function renderAuth(mode = 'login') {
  intro.hidden = mode !== 'login';
  signoutLink.hidden = true;
  const needsEmail = mode !== 'reset';
  const needsPassword = ['login', 'signup', 'reset'].includes(mode);
  const titles = {
    login: 'Welcome back',
    signup: 'Create your account',
    resend: 'Resend verification email',
    forgot: 'Reset your password',
    reset: 'Choose a new password'
  };
  const labels = {
    login: 'Sign in',
    signup: 'Create account',
    resend: 'Send verification email',
    forgot: 'Send reset link',
    reset: 'Save new password'
  };
  const hints = {
    login: 'Enter your email and password to continue.',
    signup: 'Enter your email and choose a password of at least 12 characters.',
    resend: 'Enter your email to receive a new confirmation link.',
    forgot: 'Enter your email to receive a password reset link.',
    reset: 'Choose a new password of at least 12 characters for Xarun Market.'
  };

  historyPanel.innerHTML = `<section class="console">
    <h2>${titles[mode]}</h2>
    <p>${hints[mode]}</p>
    <form id="customer-login">
      ${needsEmail ? '<label>Email address<input type="email" name="email" required autocomplete="username" placeholder="you@gmail.com"></label>' : ''}
      ${needsPassword ? `<label>Password<input type="password" name="password" required minlength="12" maxlength="128" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"></label>` : ''}
      <button type="submit">${labels[mode]}</button>
    </form>
    <div class="authlinks">
      <button type="button" data-mode="login">Sign in</button>
      <button type="button" data-mode="signup">Create account</button>
      <button type="button" data-mode="forgot">Forgot password?</button>
      <button type="button" data-mode="resend">Resend verification email</button>
    </div>
  </section>`;

  historyPanel.querySelectorAll('[data-mode]').forEach(btn => {
    if (btn.dataset.mode === mode) {
      btn.remove();
      return;
    }
    btn.onclick = () => { feedback.textContent = ''; recoveryMode = false; renderAuth(btn.dataset.mode); };
  });

  document.querySelector('#customer-login').onsubmit = async event => {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('button');
    button.disabled = true;
    feedback.textContent = mode === 'signup' ? 'Creating your account…' : '';
    const email = form.elements.email?.value.trim().toLowerCase();
    const password = form.elements.password?.value;
    const redirectTo = location.origin + '/account';

    try {
      if (mode === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (await isAdminUser(data.user)) { location.replace('/admin'); return; }
        if (new URLSearchParams(location.search).get('return') === 'checkout') {
          location.href = '/?open=cart#shop';
          return;
        }
        await loadHistory();
        return;
      }
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } });
        if (error) throw error;
        if (data.session) {
          if (new URLSearchParams(location.search).get('return') === 'checkout') {
            location.href = '/?open=cart#shop';
            return;
          }
          await loadHistory();
          return;
        }
        renderAuth('login');
        feedback.textContent = 'Check your email inbox (and spam folder) to confirm your account, then sign in.';
        return;
      }
      if (mode === 'resend') {
        const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: redirectTo } });
        if (error) throw error;
        renderAuth('login');
        feedback.textContent = 'If that account is pending verification, a new confirmation email has been sent.';
        return;
      }
      if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) throw error;
        renderAuth('login');
        feedback.textContent = 'If an account exists for that email, a password reset link has been sent.';
        return;
      }
      if (mode === 'reset') {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        recoveryMode = false;
        feedback.textContent = 'Password updated successfully.';
        await loadHistory();
      }
    } catch (error) {
      feedback.textContent = error.message || 'Request failed. Please try again.';
      button.disabled = false;
    }
  };
}

signoutLink.onclick = async event => {
  event.preventDefault();
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    historyPanel.replaceChildren();
    await loadHistory();
  } catch (error) {
    feedback.textContent = error.message || 'Unable to sign out. Try again.';
  }
};

supabase.auth.onAuthStateChange(event => {
  if (event === 'PASSWORD_RECOVERY') {
    recoveryMode = true;
    feedback.textContent = '';
    renderAuth('reset');
  }
});

if (location.hash.includes('type=recovery')) {
  recoveryMode = true;
  renderAuth('reset');
} else if (!recoveryMode) {
  loadHistory();
}
