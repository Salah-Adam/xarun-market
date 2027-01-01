// Shared browser client for Xarun Market (Supabase Auth, Postgres + RLS, Storage)
// Uses ONLY the public project URL and publishable key (never any secret/service_role key).
const cfg = window.XARUN_SUPABASE || {
  url: 'https://ilzqdajguzxjbfdzohkm.supabase.co',
  publishableKey: 'sb_publishable_U42nks1lCYW2Q-UOj8mS1A_7yIVYmXU',
  storageBucket: 'product-images'
};

export const SUPABASE_URL = cfg.url;
export const STORAGE_BUCKET = cfg.storageBucket || 'product-images';

export function trackingCode(id) {
  return String(id).replace(/^XM-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-([0-9A-F]{4})([0-9A-F]{4})([0-9A-F]{4})$/, 'XM-$1-$2-$3');
}

export function enableCopy(panel) {
  panel.querySelectorAll('[data-copy]').forEach(button => {
    button.onclick = async () => {
      const code = button.previousElementSibling;
      try {
        await navigator.clipboard.writeText(code.textContent);
        button.textContent = 'Copied!';
      } catch {
        const selection = window.getSelection();
        selection.selectAllChildren(code);
        button.textContent = 'Selected – copy manually';
      }
    };
  });
}
export const supabase = window.supabase.createClient(cfg.url, cfg.publishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});

export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[ch]));

export const moneyCents = cents => '$' + (Number(cents || 0) / 100).toFixed(2);
export const usd = dollars => '$' + Number(dollars || 0).toFixed(2);

export function storagePublicUrl(imagePath) {
  // Original seed files vary in extension across offline and live catalogs.
  // New uploads use unique numeric names and take precedence.
  const seed = /^(\d|1[0-4])\.(?:png|jpg|webp)$/.exec(imagePath);
  if (seed) return '/market-' + seed[1] + '.png';
  return `${SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/${encodeURIComponent(imagePath)}`;
}

export function localFallbackImage(imagePath) {
  return '/products/' + imagePath;
}

export async function getSessionUser() {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data?.session?.user) return null;
  return data.session.user;
}

export async function isAdminUser(user) {
  if (!user) return false;
  const { data, error } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();
  return !error && !!data;
}
