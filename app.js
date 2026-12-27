import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { config } from './config.js';
import { esc } from './util.js';
import { adminViews } from './views-admin.js';
import { portalViews } from './views-portal.js';

export { config, esc, createClient };

export const sb = (config.SUPABASE_URL && config.SUPABASE_ANON_KEY)
  ? createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: 'eip-auth',
      },
    })
  : null;

export const isConfigured = () => Boolean(sb);

export const NAV = [
  { hash: '#/dashboard', label: 'Dashboard', icon: 'layout-dashboard' },
  { hash: '#/mailboxes', label: 'Mailboxes', icon: 'mails' },
  { hash: '#/batches', label: 'Batches', icon: 'layers' },
  { hash: '#/members', label: 'Members', icon: 'users' },
  { hash: '#/keys', label: 'Access Keys', icon: 'key-round' },
  { hash: '#/logs', label: 'Activity', icon: 'activity' },
  { hash: '#/settings', label: 'Settings', icon: 'settings' },
];

export function icons() {
  if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

export function toast(message, type) {
  const kind = type || 'ok';
  const box = document.getElementById('toasts');
  if (!box) return;
  const icon = kind === 'error' ? 'alert-triangle' : kind === 'warn' ? 'alert-circle' : 'check-circle';
  const el = document.createElement('div');
  el.className = 'toast-item toast-' + kind;
  el.innerHTML = '<i data-lucide="' + icon + '"></i><span style="flex:1">' + esc(message) + '</span>';
  box.appendChild(el);
  icons();
  setTimeout(() => {
    el.classList.add('toast-out');
    setTimeout(() => el.remove(), 240);
  }, 4000);
}

export function setBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) {
    btn.dataset.label = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span><span>' + esc(label || 'Working') + '</span>';
  } else {
    btn.disabled = false;
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
  }
}

export async function getSession() {
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return (data && data.session) || null;
}

export async function api(path, opts) {
  const options = opts || {};
  const base = String(config.WORKER_URL || '').replace(/\/+$/, '');
  if (!base) {
    throw new Error('Backend is not connected yet. Set WORKER_URL in config.js.');
  }
  let bearer = options.token || null;
  if (!bearer && options.auth !== false) {
    const session = await getSession();
    bearer = session ? session.access_token : null;
  }
  const res = await fetch(base + path, {
    method: options.method || 'GET',
    headers: Object.assign(
      { 'content-type': 'application/json' },
      bearer ? { authorization: 'Bearer ' + bearer } : {}
    ),
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || 'Request failed (' + res.status + ')';
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

function blocker(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

export async function requireAdmin() {
  if (!sb) {
    renderSetupNeeded();
    throw blocker('setup', 'Supabase not configured');
  }
  const session = await getSession();
  if (!session) {
    location.hash = '#/login';
    throw blocker('auth', 'No session');
  }
  const { data: profile, error } = await sb
    .from('profiles')
    .select('id,email,full_name,role')
    .eq('id', session.user.id)
    .maybeSingle();
  if (error) {
    renderBlocked('Database not ready', 'Tables from Stage 2 are not created yet, so admin data cannot load. Portal pages still open normally.', error.message);
    throw blocker('db', error.message);
  }
  if (!profile || profile.role !== 'admin') {
    renderBlocked('Admins only', 'This signed-in account does not have the admin role. Ask the owner to promote it in the profiles table.');
    throw blocker('role', 'Not an admin');
  }
  return { session, profile };
}

export function renderSetupNeeded() {
  const app = document.getElementById('app');
  if (!app) return;
  app.innerHTML = '<div class="min-h-screen grid place-items-center p-6"><div class="card p-6 max-w-md text-center">'
    + '<div class="empty-icon mx-auto"><i data-lucide="plug-zap"></i></div>'
    + '<h2 class="text-base font-semibold mt-3">Connect your Supabase project</h2>'
    + '<p class="muted mt-2" style="font-size:12.5px;color:var(--text-2);line-height:1.6">Open <b>config.js</b> and fill in SUPABASE_URL and SUPABASE_ANON_KEY from your project settings, then reload this page.</p>'
    + '</div></div>';
  icons();
}

function renderBlocked(title, body, detail) {
  const app = document.getElementById('app');
  if (!app) return;
  app.innerHTML = '<div class="min-h-screen grid place-items-center p-6"><div class="card p-6 max-w-md">'
    + '<div class="empty-icon"><i data-lucide="shield-alert"></i></div>'
    + '<h2 class="text-base font-semibold mt-3">' + esc(title) + '</h2>'
    + '<p style="font-size:12.5px;color:var(--text-2);line-height:1.6;margin-top:8px">' + esc(body) + '</p>'
    + (detail ? '<p class="mt-3" style="font-size:11.5px;color:#f87171;word-break:break-word">' + esc(detail) + '</p>' : '')
    + '<a href="#/portal" class="btn btn-ghost mt-4" style="display:inline-flex">Open member portal</a>'
    + '</div></div>';
  icons();
}

function navHtml(active) {
  return NAV.map((n) =>
    '<a href="' + n.hash + '" class="nav-link' + (active === n.hash ? ' active' : '') + '">'
    + '<i data-lucide="' + n.icon + '"></i><span>' + esc(n.label) + '</span></a>'
  ).join('');
}

let shellWired = false;
function wireShell() {
  if (shellWired) return;
  shellWired = true;
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    if (action === 'drawer-open') {
      const d = document.getElementById('drawer');
      if (d) d.classList.remove('hidden');
    }
    if (action === 'drawer-close') {
      const d = document.getElementById('drawer');
      if (d) d.classList.add('hidden');
    }
    if (action === 'signout') {
      e.preventDefault();
      if (sb) sb.auth.signOut().finally(() => { location.hash = '#/login'; });
    }
  });
}

export function shell(opts) {
  const o = opts || {};
  const app = document.getElementById('app');
  const nav = navHtml(o.active);
  const actions = o.actions || '';
  app.innerHTML =
    '<div class="flex min-h-screen">'
    + '<aside class="sidebar hidden lg:flex flex-col">'
    +   '<div class="px-5 py-5 flex items-center gap-3" style="border-bottom:1px solid var(--border)">'
    +     '<div class="brand-mark"><i data-lucide="inbox"></i></div>'
    +     '<div><p style="font-size:14px;font-weight:600;line-height:1.1">Email Inbox</p>'
    +     '<p style="font-size:11px;color:var(--text-2)">Access Portal</p></div>'
    +   '</div>'
    +   '<nav class="flex-1 p-3 space-y-1 overflow-y-auto">' + nav + '</nav>'
    +   '<div class="p-3" style="border-top:1px solid var(--border)">'
    +     '<button class="nav-link w-full" data-action="signout"><i data-lucide="log-out"></i><span>Sign out</span></button>'
    +   '</div>'
    + '</aside>'
    + '<div class="flex-1 min-w-0 flex flex-col">'
    +   '<header class="topbar">'
    +     '<button class="icon-btn lg:hidden" data-action="drawer-open" aria-label="Open menu"><i data-lucide="menu"></i></button>'
    +     '<div class="min-w-0 flex-1"><h1 class="page-title">' + esc(o.title || '') + '</h1>'
    +     (o.subtitle ? '<p class="page-sub">' + esc(o.subtitle) + '</p>' : '') + '</div>'
    +     '<div class="flex items-center gap-2">' + actions + '</div>'
    +   '</header>'
    +   '<main id="view" class="flex-1 p-4 lg:p-6 space-y-5" style="padding-bottom:60px"></main>'
    + '</div>'
    + '</div>'
    + '<div id="drawer" class="drawer hidden">'
    +   '<div class="drawer-backdrop" data-action="drawer-close"></div>'
    +   '<aside class="drawer-panel">'
    +     '<div class="flex items-center justify-between px-4 py-4" style="border-bottom:1px solid var(--border)">'
    +       '<span style="font-weight:600;font-size:14px">Menu</span>'
    +       '<button class="icon-btn" data-action="drawer-close"><i data-lucide="x"></i></button>'
    +     '</div>'
    +     '<nav class="p-3 space-y-1 flex-1 overflow-y-auto">' + nav + '</nav>'
    +     '<div class="p-3" style="border-top:1px solid var(--border)">'
    +       '<button class="nav-link w-full" data-action="signout"><i data-lucide="log-out"></i><span>Sign out</span></button>'
    +     '</div>'
    +   '</aside>'
    + '</div>';
  wireShell();
  icons();
  return document.getElementById('view');
}

export function publicShell(opts) {
  const o = opts || {};
  const app = document.getElementById('app');
  app.innerHTML =
    '<div class="min-h-screen flex flex-col">'
    + '<header class="w-full max-w-3xl mx-auto px-5 pt-8 pb-2 flex items-center justify-between">'
    +   '<div class="flex items-center gap-2.5">'
    +     '<div class="brand-mark"><i data-lucide="inbox"></i></div>'
    +     '<span style="font-size:13px;font-weight:600">Email Inbox Portal</span>'
    +   '</div>'
    +   '<a href="#/login" style="font-size:12px;color:var(--text-2)">Admin</a>'
    + '</header>'
    + '<main class="w-full max-w-3xl mx-auto px-4 pb-14 flex-1">' + (o.body || '') + '</main>'
    + '</div>';
  icons();
  return app.querySelector('main');
}

export function emptyState(icon, title, body, actionHtml) {
  return '<div class="empty"><div class="empty-icon"><i data-lucide="' + icon + '"></i></div>'
    + '<h3>' + esc(title) + '</h3><p>' + esc(body) + '</p>'
    + (actionHtml || '') + '</div>';
}

export function badge(kind, label) {
  return '<span class="badge badge-' + kind + '"><span class="dot"></span>' + esc(label) + '</span>';
}

export function openDialog(cfg) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML =
    '<div class="modal-backdrop" data-close></div>'
    + '<div class="modal card" style="padding:20px">'
    +   '<div class="flex items-start justify-between gap-3" style="margin-bottom:14px">'
    +     '<h3 style="font-size:15px;font-weight:600;margin:0">' + esc(cfg.title) + '</h3>'
    +     '<button type="button" class="icon-btn" data-close><i data-lucide="x"></i></button>'
    +   '</div>'
    +   '<p style="font-size:12.5px;color:var(--text-2);margin:0 0 14px;line-height:1.55">' + esc(cfg.description || '') + '</p>'
    +   '<form class="space-y-3">' + (cfg.body || '')
    +     '<div class="flex gap-2" style="padding-top:6px">'
    +       '<button type="submit" class="btn ' + (cfg.danger ? 'btn-danger' : 'btn-primary') + '" style="flex:1">' + esc(cfg.submitLabel || 'Save') + '</button>'
    +       '<button type="button" class="btn btn-ghost" data-close>Cancel</button>'
    +     '</div>'
    +   '</form>'
    + '</div>';
  document.body.appendChild(wrap);
  icons();
  const form = wrap.querySelector('form');
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) wrap.remove();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type="submit"]');
    setBusy(btn, true, cfg.busyLabel || 'Saving');
    try {
      await cfg.onSubmit(new FormData(form), wrap);
      wrap.remove();
    } catch (err) {
      toast(err.message || 'Something went wrong', 'error');
    } finally {
      setBusy(btn, false);
    }
  });
  return wrap;
}

const routes = Object.assign({}, portalViews, adminViews);

function route() {
  const hash = location.hash || '#/login';
  const render = routes[hash];
  if (!render) { location.hash = '#/login'; return; }
  Promise.resolve()
    .then(() => render())
    .catch((err) => {
      if (err && (err.code === 'auth' || err.code === 'setup' || err.code === 'role' || err.code === 'db')) return;
      console.error(err);
      toast(err && err.message ? err.message : 'Page failed to load', 'error');
    });
}

window.addEventListener('hashchange', route);
route();
