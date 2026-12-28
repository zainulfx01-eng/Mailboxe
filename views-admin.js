import { sb, api, shell, toast, publicShell, icons, emptyState, badge, openDialog, setBusy, getSession, config, esc, requireAdmin } from './app.js';
import {
  fmtDate, fmtDay, timeAgo, maskKey, keyStatus, mailboxStatus, batchStatus, tally, pct, initials,
} from './util.js';

async function fetchRows(table, build) {
  try {
    let q = sb.from(table).select('*');
    if (build) q = build(q);
    const { data, error } = await q;
    if (error) throw error;
    return { data: data || [], error: null };
  } catch (e) {
    return { data: [], error: (e && e.message) || 'Could not read ' + table };
  }
}

async function countWhere(table, build) {
  try {
    let q = sb.from(table).select('id', { count: 'exact', head: true });
    if (build) q = build(q);
    const { count, error } = await q;
    if (error) throw error;
    return count || 0;
  } catch (e) {
    return 0;
  }
}


function readMsState() {
  const hash = location.hash || '';
  const qIndex = hash.indexOf('?');
  if (qIndex === -1) return { ok: false, error: '' };
  const params = new URLSearchParams(hash.slice(qIndex + 1));
  return {
    ok: params.get('ms_ok') === '1',
    error: params.get('ms_error') || '',
  };
}

function errorNotice(message) {
  return `<div class="notice notice-error"><i data-lucide="alert-triangle"></i><div>${esc(message)}</div></div>`;
}

function setupNotice() {
  return `<div class="notice notice-info"><i data-lucide="info"></i><div>Stage 1 is the interface only. Live data appears once the database schema and the worker are connected in the next stages.</div></div>`;
}

function statCard(label, value, icon, tone) {
  const tones = {
    blue: 'background:rgba(52,127,234,.14);color:#7aa9f5',
    green: 'background:rgba(34,197,94,.12);color:#4ade80',
    amber: 'background:rgba(245,158,11,.12);color:#fbbf24',
    grey: 'background:#202A3A;color:#9CA8BC',
  };
  return `<div class="card" style="padding:14px">
    <div class="flex items-start justify-between gap-2">
      <div><p class="stat-label">${esc(label)}</p><p class="stat-value" style="margin-top:6px">${esc(value)}</p></div>
      <div class="stat-icon" style="${tones[tone || 'blue']}"><i data-lucide="${icon}"></i></div>
    </div>
  </div>`;
}

function barBlock(title, entries) {
  const total = entries.reduce((a, e) => a + e.value, 0);
  const rows = entries.map((e) => `<div class="bar-row">
      <span style="width:82px;flex:0 0 82px;color:var(--text-2);font-size:11.5px">${esc(e.label)}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${total ? pct(e.value, total) : 0}%;${e.color ? 'background:' + e.color : ''}"></span></span>
      <span style="width:24px;text-align:right;font-weight:600;font-size:11.5px">${e.value}</span>
    </div>`).join('');
  return `<div class="card" style="padding:16px">
    <p style="font-size:12.5px;font-weight:600;margin:0 0 12px">${esc(title)}</p>
    ${total ? `<div class="space-y-2.5">${rows}</div>` : `<p style="font-size:12px;color:var(--text-2);margin:0">Nothing to plot yet.</p>`}
  </div>`;
}

// ---------------- login ----------------

export async function renderLogin() {
  const session = await getSession();
  if (session) { location.hash = '#/dashboard'; return; }

  const main = publicShell({
    body: `<div style="max-width:400px;margin:8vh auto 0">
      <div class="card" style="padding:22px">
        <h1 style="font-size:19px;font-weight:650;margin:0">Admin sign in</h1>
        <p style="font-size:12.5px;color:var(--text-2);margin:6px 0 18px;line-height:1.55">Restricted area. Use the admin account created for this portal.</p>
        <form id="login-form" class="space-y-3">
          <div><label class="label">Email</label><input class="input" type="email" name="email" autocomplete="username" required placeholder="you@domain.com"/></div>
          <div><label class="label">Password</label><input class="input" type="password" name="password" autocomplete="current-password" required placeholder="Password"/></div>
          <button class="btn btn-primary" style="width:100%;margin-top:4px" type="submit">Sign in</button>
        </form>
        <p id="login-msg" style="font-size:12px;color:#f87171;margin-top:12px;min-height:16px"></p>
      </div>
      <p style="text-align:center;font-size:12px;color:var(--text-2);margin-top:16px">Have an access key? <a href="#/portal" style="color:#7aa9f5">Open the member portal</a></p>
    </div>`,
  });
  icons();

  const form = main.querySelector('#login-form');
  const msg = main.querySelector('#login-msg');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = '';
    if (!sb) { msg.textContent = 'Supabase is not configured yet. Add your URL and anon key in config.js.'; return; }
    const btn = form.querySelector('button[type="submit"]');
    setBusy(btn, true, 'Signing in');
    const fd = new FormData(form);
    const { error } = await sb.auth.signInWithPassword({
      email: String(fd.get('email') || '').trim(),
      password: String(fd.get('password') || ''),
    });
    setBusy(btn, false);
    if (error) { msg.textContent = error.message; return; }
    location.hash = '#/dashboard';
  });
}

// ---------------- dashboard ----------------

export async function renderDashboard() {
  const root = shell({
    active: '#/dashboard',
    title: 'Dashboard',
    subtitle: 'Overview of mailboxes, batches and access',
    actions: `<a href="#/batches" class="btn btn-primary btn-sm"><i data-lucide="plus"></i>New batch</a>`,
  });
  root.innerHTML = `<div class="space-y-4"><div class="skeleton" style="height:86px"></div><div class="skeleton" style="height:220px"></div></div>`;
  const { profile } = await requireAdmin();

  const [mb, bt, act, keyRows] = await Promise.all([
    fetchRows('mailboxes', (q) => q.order('created_at', { ascending: false }).limit(200)),
    fetchRows('batches', (q) => q.order('created_at', { ascending: false }).limit(200)),
    fetchRows('activity_logs', (q) => q.order('created_at', { ascending: false }).limit(8)),
    fetchRows('access_keys', (q) => q.limit(300)),
  ]);

  const membersTotal = await countWhere('members');
  const mailboxes = mb.data;
  const batches = bt.data;
  const keys = keyRows.data;
  const activeMailboxes = mailboxes.filter((m) => mailboxStatus(m) === 'active').length;
  const activeKeys = keys.filter((k) => keyStatus(k) === 'active').length;

  const mbTally = tally(mailboxes, (m) => mailboxStatus(m));
  const btTally = tally(batches, (b) => batchStatus(b));

  root.innerHTML = `
    <section class="grid grid-cols-2 lg:grid-cols-5 gap-3">
      ${statCard('Mailboxes', String(mailboxes.length), 'mails', 'blue')}
      ${statCard('Active mailboxes', String(activeMailboxes), 'circle-check', 'green')}
      ${statCard('Batches', String(batches.length), 'layers', 'blue')}
      ${statCard('Active keys', String(activeKeys), 'key-round', 'amber')}
      ${statCard('Members', String(membersTotal), 'users', 'grey')}
    </section>

    ${mb.error || bt.error ? errorNotice(mb.error || bt.error) : ''}
    ${!mb.data.length && !bt.data.length && !mb.error ? setupNotice() : ''}

    <section class="grid lg:grid-cols-2 gap-3">
      ${barBlock('Mailbox health', [
        { label: 'Active', value: mbTally.active || 0, color: 'linear-gradient(90deg,#22C55E,#4ade80)' },
        { label: 'Reauth', value: mbTally.reauth || 0, color: 'linear-gradient(90deg,#F59E0B,#fbbf24)' },
        { label: 'Off', value: mbTally.disconnected || 0, color: 'linear-gradient(90deg,#475569,#94a3b8)' },
      ])}
      ${barBlock('Batch activity', [
        { label: 'Active', value: btTally.active || 0, color: 'linear-gradient(90deg,#347FEA,#6fa6f6)' },
        { label: 'Scheduled', value: btTally.scheduled || 0 },
        { label: 'Expired', value: btTally.expired || 0, color: 'linear-gradient(90deg,#F59E0B,#fbbf24)' },
        { label: 'Inactive', value: btTally.inactive || 0, color: 'linear-gradient(90deg,#475569,#94a3b8)' },
      ])}
    </section>

    <section class="card" style="padding:16px">
      <div class="flex items-center justify-between" style="margin-bottom:12px">
        <p style="font-size:12.5px;font-weight:600;margin:0">Recent activity</p>
        <a href="#/logs" style="font-size:11.5px;color:#7aa9f5">View all</a>
      </div>
      ${act.data.length ? `<div class="space-y-2.5">${act.data.map((row) => `
        <div class="flex items-start gap-3">
          <div class="stat-icon" style="background:#202A3A;color:#9CA8BC;flex:0 0 auto"><i data-lucide="dot"></i></div>
          <div style="min-width:0;flex:1">
            <p style="font-size:12.5px;margin:0">${esc(row.action || row.event || 'Event')}${row.target ? ' · ' + esc(row.target) : ''}</p>
            <p style="font-size:11px;color:var(--text-2);margin:2px 0 0">${esc(row.actor_email || row.actor || 'system')} · ${esc(timeAgo(row.created_at))}</p>
          </div>
        </div>`).join('')}</div>`
        : emptyState('activity', 'No activity recorded yet', 'Actions like signing in, connecting a mailbox or creating a batch will show up here.')}
    </section>

    <p style="font-size:11.5px;color:var(--text-2)">Signed in as ${esc(profile && profile.email ? profile.email : 'admin')}</p>
  `;
  icons();
}

// ---------------- mailboxes ----------------

export async function renderMailboxes() {
  await requireAdmin();
  const root = shell({
    active: '#/mailboxes',
    title: 'Mailboxes',
    subtitle: 'Microsoft 365 accounts authorized for this portal',
    actions: `<button class="btn btn-primary btn-sm" id="connect-mb"><i data-lucide="plug"></i>Connect</button>
      <button class="btn btn-line btn-sm" id="connect-gmail" style="margin-left:8px"><i data-lucide="mail"></i>Connect Gmail</button>`,
  });
  root.innerHTML = `<div class="skeleton" style="height:120px"></div>`;
  const { data: mailboxes, error } = await fetchRows('mailboxes', (q) => q.order('created_at', { ascending: false }));
  const { data: groups } = await fetchRows('mailbox_groups');

  const msState = readMsState();
  root.innerHTML = `
    ${msState.ok ? '<div class="notice notice-info"><i data-lucide="check-circle"></i><div>Microsoft returned successfully. If no mailbox appears below, the token exchange failed on the worker.</div></div>' : ''}
    ${msState.error ? '<div class="notice notice-error"><i data-lucide="alert-triangle"></i><div>Microsoft said: ' + esc(msState.error) + '</div></div>' : ''}
    ${error ? errorNotice(error) : ''}
    ${!error && !mailboxes.length ? `<div class="notice notice-info"><i data-lucide="info"></i><div>No mailboxes connected. Outlook and Microsoft 365 accounts are added with Microsoft sign-in, never with a password.</div></div>` : ''}
    <div class="flex flex-col sm:flex-row gap-2">
      <input class="input" id="mb-search" placeholder="Search by email, name or group" style="flex:1"/>
      <select class="select" id="mb-filter">
        <option value="all">All status</option>
        <option value="active">Active</option>
        <option value="reauth">Needs reauth</option>
        <option value="disconnected">Disconnected</option>
      </select>
    </div>
    <div id="mb-list" class="grid sm:grid-cols-2 xl:grid-cols-3 gap-3"></div>
    <p style="font-size:11.5px;color:var(--text-2)">${groups.length} mailbox group${groups.length === 1 ? '' : 's'} · tokens are stored server side only</p>
  `;
  icons();

  const list = root.querySelector('#mb-list');
  const search = root.querySelector('#mb-search');
  const filter = root.querySelector('#mb-filter');

  function paint() {
    const term = search.value.trim().toLowerCase();
    const state = filter.value;
    const rows = mailboxes.filter((m) => {
      const hay = [m.email, m.friendly_name, m.group_name].filter(Boolean).join(' ').toLowerCase();
      if (term && hay.indexOf(term) === -1) return false;
      if (state !== 'all' && mailboxStatus(m) !== state) return false;
      return true;
    });
    if (!rows.length) {
      list.innerHTML = `<div class="card" style="grid-column:1/-1">${emptyState(
        'mails',
        mailboxes.length ? 'No mailbox matches that filter' : 'No mailboxes connected',
        mailboxes.length ? 'Try a different search term or switch the status filter.' : 'Connect an Outlook or Microsoft 365 account to start building batches.'
      )}</div>`;
      icons();
      return;
    }
    list.innerHTML = rows.map((m) => {
      const st = mailboxStatus(m);
      const tone = st === 'active' ? 'green' : st === 'reauth' ? 'amber' : 'grey';
      const label = st === 'active' ? 'Connected' : st === 'reauth' ? 'Reauthorize' : 'Disconnected';
      return `<div class="card" style="padding:14px">
        <div class="flex items-start gap-3">
          <div class="stat-icon" style="background:#202A3A;color:#7aa9f5;flex:0 0 auto">${esc(initials(m))}</div>
          <div style="min-width:0;flex:1">
            <p style="font-size:13px;font-weight:600;margin:0;overflow:hidden;text-overflow:ellipsis">${esc(m.friendly_name || m.email || 'Mailbox')}</p>
            <p style="font-size:11.5px;color:var(--text-2);margin:2px 0 0;word-break:break-all">${esc(m.email || '—')}</p>
          </div>
          ${badge(tone, label)}
        </div>
        <p style="font-size:11.5px;color:var(--text-2);margin:10px 0 0">Group: ${esc(m.group_name || 'Ungrouped')} · Added ${esc(timeAgo(m.created_at))}</p>
        <div class="flex gap-2" style="margin-top:12px">
          <button class="btn btn-ghost btn-sm" data-reauth="${esc(m.id)}">${st === 'active' ? 'Reauthorize' : 'Reconnect'}</button>
          <button class="btn btn-danger btn-sm" data-disconnect="${esc(m.id)}">Disconnect</button>
        </div>
      </div>`;
    }).join('');
    icons();
  }

  search.addEventListener('input', paint);
  filter.addEventListener('change', paint);
  paint();

  document.getElementById('connect-mb').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setBusy(btn, true, 'Opening');
    try {
      const res = await api('/admin/microsoft/authorize', { method: 'POST', body: {} });
      if (res && res.url) { window.location.href = res.url; return; }
      throw new Error('The backend did not return a Microsoft sign-in URL.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(btn, false);
    }
  });

  document.getElementById('connect-gmail').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setBusy(btn, true, 'Opening');
    try {
      const res = await api('/admin/google/authorize', { method: 'POST', body: {} });
      if (res && res.url) { window.location.href = res.url; return; }
      throw new Error('The backend did not return a Google sign-in URL. Is GOOGLE_CLIENT_ID set on the worker?');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(btn, false);
    }
  });

  list.addEventListener('click', async (e) => {
    const reauth = e.target.closest('[data-reauth]');
    const off = e.target.closest('[data-disconnect]');
    if (reauth) {
      setBusy(reauth, true, 'Opening');
      try {
        const res = await api('/admin/microsoft/authorize', { method: 'POST', body: { mailbox_id: reauth.dataset.reauth } });
        if (res && res.url) { window.location.href = res.url; return; }
        throw new Error('No sign-in URL returned.');
      } catch (err) { toast(err.message, 'error'); } finally { setBusy(reauth, false); }
    }
    if (off) {
      openDialog({
        title: 'Disconnect this mailbox?',
        description: 'Batches using it will lose access until it is connected again. Stored tokens are deleted on the server.',
        submitLabel: 'Disconnect',
        danger: true,
        onSubmit: async () => {
          await api('/admin/mailboxes/' + off.dataset.disconnect + '/disconnect', { method: 'POST' });
          toast('Mailbox disconnected');
          renderMailboxes();
        },
      });
    }
  });
}

// ---------------- batches ----------------

export async function renderBatches() {
  await requireAdmin();
  const root = shell({
    active: '#/batches',
    title: 'Batch management',
    subtitle: 'Groups of mailboxes unlocked by one access key',
    actions: `<button class="btn btn-primary btn-sm" id="new-batch"><i data-lucide="plus"></i>New</button>`,
  });
  root.innerHTML = `<div class="skeleton" style="height:140px"></div>`;
  const { data: batches, error } = await fetchRows('batches', (q) => q.order('created_at', { ascending: false }));

  root.innerHTML = `
    ${error ? errorNotice(error) : ''}
    <div class="flex flex-col sm:flex-row gap-2">
      <input class="input" id="bt-search" placeholder="Search batches" style="flex:1"/>
      <select class="select" id="bt-filter">
        <option value="all">All states</option>
        <option value="active">Active</option>
        <option value="scheduled">Scheduled</option>
        <option value="expired">Expired</option>
        <option value="inactive">Inactive</option>
      </select>
    </div>
    <div id="bt-list"></div>
  `;
  icons();

  const list = root.querySelector('#bt-list');
  function paint() {
    const term = root.querySelector('#bt-search').value.trim().toLowerCase();
    const state = root.querySelector('#bt-filter').value;
    const rows = batches.filter((b) => {
      const hay = [b.name, b.description].filter(Boolean).join(' ').toLowerCase();
      if (term && hay.indexOf(term) === -1) return false;
      if (state !== 'all' && batchStatus(b) !== state) return false;
      return true;
    });
    if (!rows.length) {
      list.innerHTML = `<div class="card">${emptyState('layers', batches.length ? 'No batch matches' : 'No batches yet', batches.length ? 'Adjust the search or filter.' : 'Create a batch, assign mailboxes and the portal hands out one key for the whole set.')}</div>`;
      icons();
      return;
    }
    list.innerHTML = `<div class="table-wrap"><table class="data">
      <thead><tr><th>Batch</th><th>State</th><th>Members</th><th>Created</th><th>Expires</th><th style="text-align:right">Actions</th></tr></thead>
      <tbody>${rows.map((b) => {
        const st = batchStatus(b);
        const tone = st === 'active' ? 'green' : st === 'scheduled' ? 'blue' : st === 'expired' ? 'amber' : 'grey';
        return `<tr>
          <td><p style="font-weight:600;margin:0">${esc(b.name || 'Untitled batch')}</p>
              <p style="font-size:11.5px;color:var(--text-2);margin:2px 0 0">${esc(b.description || 'No description')}</p></td>
          <td>${badge(tone, st)}</td>
          <td>${esc(String(b.member_count == null ? '—' : b.member_count))}${b.max_members ? ' / ' + esc(String(b.max_members)) : ''}</td>
          <td style="color:var(--text-2)">${esc(fmtDay(b.created_at))}</td>
          <td style="color:var(--text-2)">${esc(b.expires_at ? fmtDay(b.expires_at) : 'No expiry')}</td>
          <td style="text-align:right;white-space:nowrap">
            <button class="btn btn-line btn-sm" data-toggle="${esc(b.id)}" data-active="${b.active === false ? 'false' : 'true'}">${b.active === false ? 'Activate' : 'Deactivate'}</button>
            <button class="btn btn-line btn-sm" data-detail="${esc(b.id)}">Details</button>
            <button class="btn btn-danger btn-sm" data-del="${esc(b.id)}">Delete</button>
          </td>
        </tr>`;
      }).join('')}</tbody></table></div>`;
    icons();
  }
  root.querySelector('#bt-search').addEventListener('input', paint);
  root.querySelector('#bt-filter').addEventListener('change', paint);
  paint();

  document.getElementById('new-batch').addEventListener('click', async () => {
    const { data: boxes } = await fetchRows('mailboxes', (q) => q.select('id,email,friendly_name,provider').order('created_at', { ascending: false }));
    const { data: links } = await fetchRows('batch_mailboxes', (q) => q.select('mailbox_id,batches(name,batch_type,app_name)'));

    // group mailboxes by the batch they already sit in: "Free", "Type 1", or the app name
    const used = {};
    (links || []).forEach((l) => {
      const b = l.batches || {};
      used[l.mailbox_id] = b.batch_type === 'otp' ? (b.app_name || 'OTP batch') : 'Type 1';
    });

    const providerLabel = (p) => (p === 'google' ? 'Gmail' : 'Outlook');

    // headings are "<batch group> · <provider>" so Gmail never shares a row with Hotmail
    const groups = {};
    (boxes || []).forEach((m) => {
      const batchGroup = used[m.id] || 'Free mailboxes';
      const head = batchGroup + ' · ' + providerLabel(m.provider);
      if (!groups[head]) groups[head] = [];
      groups[head].push(m);
    });

    const rank = (name) => (name === 'Free mailboxes' ? 0 : name === 'Type 1' ? 1 : 2);
    const headOrder = Object.keys(groups).sort((a, b) => {
      const [ga, pa] = a.split(' · ');
      const [gb, pb] = b.split(' · ');
      if (rank(ga) !== rank(gb)) return rank(ga) - rank(gb);
      if (ga !== gb) return ga.localeCompare(gb);
      return pa === 'Outlook' ? -1 : pb === 'Outlook' ? 1 : 0;
    });

    const sections = headOrder.map((head) => {
      const rows = groups[head].map((m) => `
        <label style="display:flex;align-items:center;gap:8px;padding:9px 10px;border:1px solid var(--border);border-radius:10px;background:#202A3A;font-size:12.5px">
          <input type="checkbox" name="mailbox_ids" value="${esc(m.id)}" style="width:16px;height:16px;accent-color:#347FEA"/>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0">${esc(m.friendly_name || m.email || m.id)}</span>
        </label>`).join('');
      const tone = head.indexOf('Free mailboxes') === 0 ? '#22C55E' : '#F59E0B';
      return `<div style="margin-top:12px">
        <p style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:${tone};margin:0 0 6px">${esc(head)}</p>
        <div style="display:flex;flex-direction:column;gap:6px">${rows}</div>
      </div>`;
    }).join('');

    const dlg = openDialog({
      title: 'Create batch',
      description: 'Pick the type, then tick the mailboxes. The access key is generated once and shown after saving.',
      submitLabel: 'Create batch',
      busyLabel: 'Creating',
      body: `
        <div>
          <label class="label">Batch type</label>
          <div class="flex gap-2">
            <label style="flex:1;display:flex;align-items:center;gap:6px;padding:9px 10px;border:1px solid var(--border);border-radius:10px;background:#202A3A;font-size:12px">
              <input type="radio" name="batch_type" value="general" checked style="accent-color:#347FEA"/>
              <span>Type 1</span>
            </label>
            <label style="flex:1;display:flex;align-items:center;gap:6px;padding:9px 10px;border:1px solid var(--border);border-radius:10px;background:#202A3A;font-size:12px">
              <input type="radio" name="batch_type" value="otp" style="accent-color:#347FEA"/>
              <span>OTP selling</span>
            </label>
          </div>
        </div>
        <div id="app-wrap" style="display:none">
          <label class="label">App or site name</label>
          <input class="input" name="app_name" maxlength="60" placeholder="Catrove" autocomplete="off"/>
          <p style="font-size:11px;color:var(--text-2);margin:6px 0 0">Members only get an OTP when the newest mail comes from this app. Anything else is hidden.</p>
        </div>
        ${boxes && boxes.length ? `<label style="display:flex;align-items:center;gap:8px;padding:9px 10px;border:1px solid var(--border);border-radius:10px;background:#171E2B;font-size:12px;color:#9CA8BC">
          <input type="checkbox" id="tick-all" style="width:16px;height:16px;accent-color:#347FEA"/>
          <span id="tick-count">Select all</span>
        </label>` : ''}
        ${sections || '<div class="notice notice-info"><i data-lucide="info"></i><div>No mailboxes connected yet. Connect one on the Mailboxes page first.</div></div>'}`,
      onSubmit: async (fd) => {
        const ids = fd.getAll('mailbox_ids');
        const type = String(fd.get('batch_type') || 'general');
        const appName = String(fd.get('app_name') || '').trim();
        if (type === 'otp' && !appName) throw new Error('Put the app or site name for an OTP batch');
        if (!ids.length) throw new Error('Tick at least one mailbox');
        const stamp = new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
        const body = {
          name: type === 'otp' ? appName + ' · ' + stamp : 'Type 1 · ' + stamp,
          mailbox_ids: ids,
          batch_type: type,
          app_name: type === 'otp' ? appName : null,
        };
        const res = await api('/admin/batches', { method: 'POST', body });
        const key = res && (res.access_key || res.key);
        renderBatches();
        if (key) {
          const wrap = openDialog({
            title: 'Batch created',
            description: 'This access key is shown only once. Copy it now and send it to your members.',
            submitLabel: 'Done',
            body: `<div class="flex gap-2">
                <input class="input" id="new-key" value="${esc(key)}" readonly style="font-family:ui-monospace,monospace;font-size:14px;letter-spacing:.06em;user-select:all;flex:1"/>
                <button type="button" class="btn btn-primary btn-sm" id="copy-key" style="white-space:nowrap"><i data-lucide="copy"></i>Copy</button>
              </div>
              <p style="font-size:11.5px;color:var(--text-2);margin:0">${type === 'otp' ? 'OTP batch for ' + esc(appName) : 'Type 1 batch'} · ${ids.length} mailbox${ids.length === 1 ? '' : 'es'}</p>`,
            onSubmit: async (fd2, w) => { w.remove(); },
          });
          icons();
          const copyBtn = wrap.querySelector('#copy-key');
          if (copyBtn) {
            copyBtn.addEventListener('click', async () => {
              const val = wrap.querySelector('#new-key').value;
              try {
                await navigator.clipboard.writeText(val);
                copyBtn.textContent = 'Copied';
                toast('Access key copied', 'ok');
              } catch (e) {
                const inp = wrap.querySelector('#new-key');
                inp.focus();
                inp.select();
                toast('Long-press the key and copy it', 'warn');
              }
            });
          }
        } else {
          toast('Batch created');
        }
      },
    });

    // toggle the app name field with the type
    const radios = dlg.querySelectorAll('input[name="batch_type"]');
    const appWrap = dlg.querySelector('#app-wrap');
    radios.forEach((r) => r.addEventListener('change', () => {
      const otp = dlg.querySelector('input[name="batch_type"]:checked').value === 'otp';
      appWrap.style.display = otp ? 'block' : 'none';
      if (otp) {
        const inp = appWrap.querySelector('input[name="app_name"]');
        if (inp) setTimeout(() => inp.focus(), 50);
      }
    }));

    const tickAll = dlg.querySelector('#tick-all');
    if (tickAll) {
      const allBoxes = dlg.querySelectorAll('input[name="mailbox_ids"]');
      const label = dlg.querySelector('#tick-count');
      const sync = () => {
        const on = Array.from(allBoxes).filter((b) => b.checked).length;
        label.textContent = on ? on + ' of ' + allBoxes.length + ' selected' : 'Select all';
        tickAll.checked = on === allBoxes.length && allBoxes.length > 0;
      };
      tickAll.addEventListener('change', () => {
        allBoxes.forEach((b) => { b.checked = tickAll.checked; });
        sync();
      });
      allBoxes.forEach((b) => b.addEventListener('change', sync));
    }
  });

  list.addEventListener('click', async (e) => {
    const toggle = e.target.closest('[data-toggle]');
    const del = e.target.closest('[data-del]');
    const detail = e.target.closest('[data-detail]');
    if (toggle) {
      setBusy(toggle, true, '');
      try {
        await api('/admin/batches/' + toggle.dataset.toggle + '/status', {
          method: 'POST',
          body: { active: toggle.dataset.active !== 'true' },
        });
        toast('Batch updated');
        renderBatches();
      } catch (err) { toast(err.message, 'error'); setBusy(toggle, false); }
    }
    if (del) {
      openDialog({
        title: 'Delete batch?',
        description: 'Members lose access immediately and its access keys stop working. This cannot be undone.',
        submitLabel: 'Delete batch',
        danger: true,
        onSubmit: async () => {
          await api('/admin/batches/' + del.dataset.del, { method: 'DELETE' });
          toast('Batch deleted');
          renderBatches();
        },
      });
    }
    if (detail) {
      const b = batches.find((x) => x.id === detail.dataset.detail);
      if (!b) return;
      openDialog({
        title: b.name || 'Batch details',
        description: b.description || 'No description set.',
        submitLabel: 'Close',
        body: `<div style="font-size:12.5px;line-height:1.9;color:var(--text-2)">
          State: <span style="color:var(--text)">${esc(batchStatus(b))}</span><br/>
          Created: <span style="color:var(--text)">${esc(fmtDate(b.created_at))}</span><br/>
          Starts: <span style="color:var(--text)">${esc(b.starts_at ? fmtDate(b.starts_at) : 'Immediately')}</span><br/>
          Expires: <span style="color:var(--text)">${esc(b.expires_at ? fmtDate(b.expires_at) : 'No expiry')}</span><br/>
          Max members: <span style="color:var(--text)">${esc(String(b.max_members || 'Unlimited'))}</span>
        </div>`,
        onSubmit: async (fd, wrap) => { wrap.remove(); },
      });
    }
  });
}

// ---------------- members ----------------

export async function renderMembers() {
  await requireAdmin();
  const root = shell({
    active: '#/members',
    title: 'Members',
    subtitle: 'People who can open batches with an access key',
    actions: `<button class="btn btn-primary btn-sm" id="invite"><i data-lucide="user-plus"></i>Invite</button>`,
  });
  root.innerHTML = `<div class="skeleton" style="height:140px"></div>`;
  const { data: members, error } = await fetchRows('members', (q) => q.order('created_at', { ascending: false }));

  root.innerHTML = `
    ${error ? errorNotice(error) : ''}
    <input class="input" id="mem-search" placeholder="Search members by name or email"/>
    <div id="mem-list"></div>
  `;
  icons();

  const list = root.querySelector('#mem-list');
  function paint() {
    const term = root.querySelector('#mem-search').value.trim().toLowerCase();
    const rows = members.filter((m) => {
      if (!term) return true;
      return [m.full_name, m.email, m.status].filter(Boolean).join(' ').toLowerCase().indexOf(term) > -1;
    });
    if (!rows.length) {
      list.innerHTML = `<div class="card">${emptyState('users', members.length ? 'No member matches' : 'No members yet', members.length ? 'Try another search.' : 'Invite a member, assign them to a batch and send them the batch access key.')}</div>`;
      icons();
      return;
    }
    list.innerHTML = `<div class="table-wrap"><table class="data">
      <thead><tr><th>Member</th><th>Status</th><th>Joined</th><th style="text-align:right">Actions</th></tr></thead>
      <tbody>${rows.map((m) => {
        const st = String(m.status || 'active').toLowerCase();
        const tone = st === 'active' ? 'green' : st === 'suspended' ? 'amber' : 'red';
        return `<tr>
          <td><p style="font-weight:600;margin:0">${esc(m.full_name || 'Unnamed member')}</p>
              <p style="font-size:11.5px;color:var(--text-2);margin:2px 0 0">${esc(m.email || '—')}</p></td>
          <td>${badge(tone, st)}</td>
          <td style="color:var(--text-2)">${esc(timeAgo(m.created_at))}</td>
          <td style="text-align:right;white-space:nowrap">
            <button class="btn btn-line btn-sm" data-act="suspend" data-id="${esc(m.id)}">${st === 'suspended' ? 'Reactivate' : 'Suspend'}</button>
            <button class="btn btn-danger btn-sm" data-act="revoke" data-id="${esc(m.id)}">Revoke</button>
          </td>
        </tr>`;
      }).join('')}</tbody></table></div>`;
    icons();
  }
  root.querySelector('#mem-search').addEventListener('input', paint);
  paint();

  document.getElementById('invite').addEventListener('click', () => {
    openDialog({
      title: 'Invite member',
      description: 'They get an email with a sign-up link. Access still needs a valid batch key.',
      submitLabel: 'Send invite',
      busyLabel: 'Sending',
      body: `
        <div><label class="label">Full name</label><input class="input" name="full_name" required maxlength="80" placeholder="Amina Yusuf"/></div>
        <div><label class="label">Email</label><input class="input" type="email" name="email" required placeholder="amina@example.com"/></div>`,
      onSubmit: async (fd) => {
        await api('/admin/members/invite', {
          method: 'POST',
          body: { full_name: String(fd.get('full_name') || '').trim(), email: String(fd.get('email') || '').trim() },
        });
        toast('Invite sent');
        renderMembers();
      },
    });
  });

  list.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.dataset.id;
    if (btn.dataset.act === 'suspend') {
      setBusy(btn, true, '');
      try {
        await api('/admin/members/' + id + '/status', { method: 'POST', body: { toggle: true } });
        toast('Member updated');
        renderMembers();
      } catch (err) { toast(err.message, 'error'); setBusy(btn, false); }
    }
    if (btn.dataset.act === 'revoke') {
      openDialog({
        title: 'Revoke member access?',
        description: 'Their keys stop working and any open session is signed out.',
        submitLabel: 'Revoke access',
        danger: true,
        onSubmit: async () => {
          await api('/admin/members/' + id + '/revoke', { method: 'POST' });
          toast('Member access revoked');
          renderMembers();
        },
      });
    }
  });
}

// ---------------- access keys ----------------

export async function renderKeys() {
  await requireAdmin();
  const root = shell({
    active: '#/keys',
    title: 'Access keys',
    subtitle: 'One key unlocks one batch',
  });
  root.innerHTML = `<div class="skeleton" style="height:140px"></div>`;
  const { data: keys, error } = await fetchRows('access_keys', (q) => q.order('created_at', { ascending: false }));

  root.innerHTML = `
    ${error ? errorNotice(error) : ''}
    <div class="flex flex-col sm:flex-row gap-2">
      <input class="input" id="key-search" placeholder="Search by key prefix or batch" style="flex:1"/>
      <select class="select" id="key-filter">
        <option value="all">All keys</option>
        <option value="active">Active</option>
        <option value="expired">Expired</option>
        <option value="revoked">Revoked</option>
      </select>
    </div>
    <div id="key-list"></div>
    <p style="font-size:11.5px;color:var(--text-2)">Keys are stored hashed on the server. A full key is shown only once, when it is created or regenerated.</p>
  `;
  icons();

  const list = root.querySelector('#key-list');
  function paint() {
    const term = root.querySelector('#key-search').value.trim().toLowerCase();
    const state = root.querySelector('#key-filter').value;
    const rows = keys.filter((k) => {
      const hay = [k.key_prefix, k.batch_name, k.label].filter(Boolean).join(' ').toLowerCase();
      if (term && hay.indexOf(term) === -1) return false;
      if (state !== 'all' && keyStatus(k) !== state) return false;
      return true;
    });
    if (!rows.length) {
      list.innerHTML = `<div class="card">${emptyState('key-round', keys.length ? 'No key matches' : 'No access keys yet', keys.length ? 'Try another search or filter.' : 'Keys are generated with each batch. Create a batch to issue the first one.')}</div>`;
      icons();
      return;
    }
    list.innerHTML = `<div class="table-wrap"><table class="data">
      <thead><tr><th>Key</th><th>Batch</th><th>Status</th><th>Expires</th><th>Last used</th><th style="text-align:right">Actions</th></tr></thead>
      <tbody>${rows.map((k) => {
        const st = keyStatus(k);
        const tone = st === 'active' ? 'green' : st === 'expired' ? 'amber' : 'red';
        return `<tr>
          <td style="font-family:ui-monospace,monospace;font-size:12px">${esc(maskKey(k.key_prefix || k.key_preview))}</td>
          <td>${esc(k.batch_name || '—')}</td>
          <td>${badge(tone, st)}</td>
          <td style="color:var(--text-2)">${esc(k.expires_at ? fmtDay(k.expires_at) : 'No expiry')}</td>
          <td style="color:var(--text-2)">${esc(k.last_used_at ? timeAgo(k.last_used_at) : 'Never')}</td>
          <td style="text-align:right;white-space:nowrap">
            <button class="btn btn-line btn-sm" data-regen="${esc(k.id)}">Regenerate</button>
            <button class="btn btn-line btn-sm" data-revoke="${esc(k.id)}">Revoke</button>
            <button class="btn btn-danger btn-sm" data-delbatch="${esc(k.batch_id || '')}">Delete batch</button>
          </td>
        </tr>`;
      }).join('')}</tbody></table></div>`;
    icons();
  }
  root.querySelector('#key-search').addEventListener('input', paint);
  root.querySelector('#key-filter').addEventListener('change', paint);
  paint();

  list.addEventListener('click', (e) => {
    const regen = e.target.closest('[data-regen]');
    const revoke = e.target.closest('[data-revoke]');
    const delBatch = e.target.closest('[data-delbatch]');
    if (delBatch) {
      const bid = delBatch.dataset.delbatch;
      if (!bid) { toast('This key has no batch attached', 'error'); return; }
      openDialog({
        title: 'Delete the whole batch?',
        description: 'This removes the batch, its access keys, its members and its mailbox links. Portals opened with this key are signed out now. Cannot be undone.',
        submitLabel: 'Delete batch',
        danger: true,
        onSubmit: async () => {
          await api('/admin/batches/' + bid, { method: 'DELETE' });
          toast('Batch deleted');
          renderKeys();
        },
      });
    }
    if (regen) {
      openDialog({
        title: 'Regenerate this key?',
        description: 'The old key stops working immediately. Send the new one to members.',
        submitLabel: 'Regenerate',
        busyLabel: 'Generating',
        onSubmit: async () => {
          const res = await api('/admin/keys/' + regen.dataset.regen + '/regenerate', { method: 'POST' });
          const key = res && (res.access_key || res.key);
          if (key) {
            openDialog({
              title: 'New access key',
              description: 'This is the only time this key is shown. Copy it before closing.',
              submitLabel: 'I copied it',
              body: `<div class="input" style="font-family:ui-monospace,monospace;font-size:13px;user-select:all">${esc(key)}</div>`,
              onSubmit: async (fd, wrap) => { wrap.remove(); renderKeys(); },
            });
          } else {
            toast('Key regenerated');
            renderKeys();
          }
        },
      });
    }
    if (revoke) {
      openDialog({
        title: 'Revoke this key?',
        description: 'Members using it lose access right away. This is not reversible.',
        submitLabel: 'Revoke key',
        danger: true,
        onSubmit: async () => {
          await api('/admin/keys/' + revoke.dataset.revoke + '/revoke', { method: 'POST' });
          toast('Key revoked');
          renderKeys();
        },
      });
    }
  });
}

// ---------------- logs ----------------

export async function renderLogs() {
  await requireAdmin();
  const root = shell({
    active: '#/logs',
    title: 'Activity logs',
    subtitle: 'Who did what, and when',
  });
  root.innerHTML = `<div class="skeleton" style="height:160px"></div>`;
  const { data: logs, error } = await fetchRows('activity_logs', (q) => q.order('created_at', { ascending: false }).limit(200));
  const actionNames = Array.from(new Set(logs.map((l) => l.action || l.event).filter(Boolean)));

  root.innerHTML = `
    ${error ? errorNotice(error) : ''}
    <div class="flex flex-col sm:flex-row gap-2">
      <input class="input" id="log-search" placeholder="Search actions, actors, targets" style="flex:1"/>
      <select class="select" id="log-filter">
        <option value="all">All actions</option>
        ${actionNames.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join('')}
      </select>
    </div>
    <div id="log-list"></div>
  `;
  icons();

  const list = root.querySelector('#log-list');
  function paint() {
    const term = root.querySelector('#log-search').value.trim().toLowerCase();
    const state = root.querySelector('#log-filter').value;
    const rows = logs.filter((l) => {
      const hay = [l.action, l.event, l.actor_email, l.actor, l.target, l.detail].filter(Boolean).join(' ').toLowerCase();
      if (term && hay.indexOf(term) === -1) return false;
      if (state !== 'all' && (l.action || l.event) !== state) return false;
      return true;
    });
    if (!rows.length) {
      list.innerHTML = `<div class="card">${emptyState('scroll-text', logs.length ? 'No log matches' : 'No activity yet', logs.length ? 'Try another search.' : 'Sign-ins, key checks and mailbox changes are recorded here automatically.')}</div>`;
      icons();
      return;
    }
    list.innerHTML = `<div class="table-wrap"><table class="data">
      <thead><tr><th>When</th><th>Action</th><th>Actor</th><th>Target</th><th>Detail</th></tr></thead>
      <tbody>${rows.map((l) => `<tr>
        <td style="color:var(--text-2);white-space:nowrap">${esc(timeAgo(l.created_at))}</td>
        <td>${badge(l.severity === 'error' ? 'red' : 'grey', l.action || l.event || 'event')}</td>
        <td>${esc(l.actor_email || l.actor || 'system')}</td>
        <td style="color:var(--text-2)">${esc(l.target || '—')}</td>
        <td style="color:var(--text-2);font-size:12px">${esc(l.detail || '')}</td>
      </tr>`).join('')}</tbody></table></div>`;
    icons();
  }
  root.querySelector('#log-search').addEventListener('input', paint);
  root.querySelector('#log-filter').addEventListener('change', paint);
  paint();
}

// ---------------- settings ----------------

export async function renderSettings() {
  const { session, profile } = await requireAdmin();
  const root = shell({ active: '#/settings', title: 'Settings', subtitle: 'Portal configuration and account' });
  const portalLink = location.origin + location.pathname + '#/portal';
  root.innerHTML = `
    <section class="card" style="padding:16px">
      <p style="font-size:12.5px;font-weight:600;margin:0 0 12px">Account</p>
      <div style="font-size:12.5px;line-height:1.9;color:var(--text-2)">
        Signed in as <span style="color:var(--text)">${esc(session.user.email || '')}</span><br/>
        Role <span style="color:var(--text)">${esc(profile.role)}</span><br/>
        Name <span style="color:var(--text)">${esc(profile.full_name || 'Not set')}</span>
      </div>
    </section>

    <section class="card" style="padding:16px">
      <p style="font-size:12.5px;font-weight:600;margin:0 0 12px">Connections</p>
      <div class="space-y-2" style="font-size:12.5px;color:var(--text-2)">
        <div class="flex items-center justify-between gap-3"><span>Supabase</span>${config.SUPABASE_URL ? badge('green', 'Configured') : badge('amber', 'Missing')}</div>
        <div class="flex items-center justify-between gap-3"><span>Backend worker</span>${config.WORKER_URL ? badge('green', 'Configured') : badge('amber', 'Missing')}</div>
        <div class="flex items-center justify-between gap-3"><span>Microsoft sign-in</span>${config.WORKER_URL ? badge('blue', 'Set up on worker') : badge('grey', 'Not set')}</div>
      </div>
      <p style="font-size:11.5px;color:var(--text-2);margin:12px 0 0;line-height:1.6">Secrets live on the worker only. Nothing in this app can read a refresh token or the service-role key.</p>
    </section>

    <section class="card" style="padding:16px">
      <p style="font-size:12.5px;font-weight:600;margin:0 0 8px">Member portal link</p>
      <p style="font-size:11.5px;color:var(--text-2);margin:0 0 10px">Share this with members instead of the admin address.</p>
      <div class="flex gap-2">
        <input class="input" id="portal-link" value="${esc(portalLink)}" readonly style="font-size:12px"/>
        <button class="btn btn-ghost btn-sm" id="copy-link">Copy</button>
      </div>
    </section>

    <section class="card" style="padding:16px">
      <p style="font-size:12.5px;font-weight:600;margin:0 0 8px">Limits in force</p>
      <div style="font-size:12.5px;color:var(--text-2);line-height:1.85">
        Access key checks are rate limited per IP on the worker.<br/>
        Every key check, sign-in and mailbox change is written to activity logs.<br/>
        Tokens are encrypted at rest and never sent to the browser.
      </div>
    </section>
  `;
  icons();
  root.querySelector('#copy-link').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(portalLink);
      toast('Portal link copied');
    } catch (err) {
      toast('Copy failed, select the field and copy manually', 'warn');
    }
  });
}

export const adminViews = {
  '#/login': renderLogin,
  '#/dashboard': renderDashboard,
  '#/mailboxes': renderMailboxes,
  '#/batches': renderBatches,
  '#/members': renderMembers,
  '#/keys': renderKeys,
  '#/logs': renderLogs,
  '#/settings': renderSettings,
};
