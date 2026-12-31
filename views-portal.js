import { api, publicShell, icons, toast, openDialog, setBusy, emptyState, esc } from './app.js';
import { keyFormatError, fmtDate } from './util.js';

const TOKEN_KEY = 'eip-portal-token';
const BATCH_KEY = 'eip-portal-batch';

function getToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
}
function getBatch() {
  try { return JSON.parse(sessionStorage.getItem(BATCH_KEY) || 'null'); } catch (e) { return null; }
}
function saveSession(token, batch) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
    sessionStorage.setItem(BATCH_KEY, JSON.stringify(batch || null));
  } catch (e) { return; }
}
const SAVED_KEY = 'eip-saved-access-key';

function getSavedKey() {
  try { return localStorage.getItem(SAVED_KEY) || ''; } catch (e) { return ''; }
}
function setSavedKey(key) {
  try { localStorage.setItem(SAVED_KEY, key); } catch (e) { return; }
}
function forgetSavedKey() {
  try { localStorage.removeItem(SAVED_KEY); } catch (e) { return; }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(BATCH_KEY);
  } catch (e) { return; }
}

function batchCard(batch, mailboxes) {
  const b = batch || {};
  const lines = [
    b.name ? ['Batch', b.name] : null,
    b.description ? ['About', b.description] : null,
    mailboxes != null ? ['Mailboxes', String(mailboxes)] : null,
    b.expires_at ? ['Expires', fmtDate(b.expires_at)] : null,
  ].filter(Boolean);
  return `<div class="card" style="padding:16px;margin-top:16px">
    <div class="flex items-center gap-2" style="margin-bottom:12px">
      <span class="badge badge-green"><span class="dot"></span>Access granted</span>
    </div>
    <div style="font-size:12.5px;line-height:1.9;color:var(--text-2)">
      ${lines.map((pair) => esc(pair[0]) + ': <span style="color:var(--text)">' + esc(pair[1]) + '</span>').join('<br/>')}
    </div>
    <a href="#/inbox" class="btn btn-primary" style="width:100%;margin-top:14px">Open mailboxes</a>
  </div>`;
}

export async function renderPortal() {
  const main = publicShell({
    body: `<div style="max-width:440px;margin:7vh auto 0">
      <h1 style="font-size:24px;font-weight:700;letter-spacing:-.02em;margin:0">EMAIL INBOX PORTAL</h1>
      <p style="font-size:13px;color:var(--text-2);margin:8px 0 20px;line-height:1.6">Enter your access key to access your assigned email service.</p>
      <form id="key-form" class="card" style="padding:18px">
        <label class="label">Access key</label>
        <input class="input" id="key-input" name="key" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" style="font-family:ui-monospace,monospace;letter-spacing:.08em"/>
        <p id="key-error" style="font-size:12px;color:#f87171;margin:8px 0 0;min-height:16px"></p>
        <button class="btn btn-primary" type="submit" id="key-submit" style="width:100%;margin-top:10px">Load Batch</button>
        <button class="btn btn-line" type="button" id="key-clear" style="width:100%;margin-top:8px;display:none">Clear</button>
      </form>
      <div id="key-result"></div>
      <p style="font-size:11.5px;color:var(--text-2);margin-top:20px;line-height:1.6">Keys are personal to your batch. Do not share them. Repeated wrong attempts are rate limited.</p>
    </div>`,
  });
  icons();

  const form = main.querySelector('#key-form');
  const input = main.querySelector('#key-input');
  const errEl = main.querySelector('#key-error');
  const result = main.querySelector('#key-result');
  const submit = main.querySelector('#key-submit');
  const clearBtn = main.querySelector('#key-clear');

  const existing = getToken();
  const saved = getBatch();
  if (existing && saved) {
    result.innerHTML = batchCard(saved, saved.mailbox_count);
    clearBtn.style.display = 'block';
    clearBtn.textContent = 'Use a different key';
  }

  // this device remembers the last working key, so a returning member lands straight in
  const remembered = getSavedKey();
  if (!existing && remembered) {
    result.innerHTML = '<div class="skeleton" style="height:64px;margin-top:16px"></div>';
    setBusy(submit, true, 'Opening');
    try {
      const res = await api('/portal/validate', { method: 'POST', body: { key: remembered }, auth: false });
      const token = res && (res.token || res.session_token);
      if (!token) throw new Error('expired');
      const batch = res.batch || {};
      saveSession(token, Object.assign({}, batch, { mailbox_count: res.mailbox_count != null ? res.mailbox_count : batch.mailbox_count }));
      location.hash = '#/inbox';
      return;
    } catch (err) {
      // expired, revoked or rate limited: drop it quietly and show the form
      if (err.status !== 429) forgetSavedKey();
      result.innerHTML = '';
      setBusy(submit, false);
    }
  }

  clearBtn.addEventListener('click', () => {
    clearSession();
    forgetSavedKey();
    input.value = '';
    result.innerHTML = '';
    errEl.textContent = '';
    clearBtn.style.display = 'none';
    input.focus();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    const raw = input.value;
    const bad = keyFormatError(raw);
    if (bad) { errEl.textContent = bad; return; }
    setBusy(submit, true, 'Checking');
    try {
      const res = await api('/portal/validate', { method: 'POST', body: { key: raw.trim() }, auth: false });
      const token = res && (res.token || res.session_token);
      if (!token) throw new Error('The server did not return a session. Try again.');
      const batch = res.batch || {};
      saveSession(token, Object.assign({}, batch, { mailbox_count: res.mailbox_count != null ? res.mailbox_count : batch.mailbox_count }));
      setSavedKey(raw.trim());
      input.value = '';
      toast('Access granted', 'ok');
      location.hash = '#/inbox';
      return;
    } catch (err) {
      errEl.textContent = err.status === 429 ? 'Too many attempts. Wait a minute and try again.' : (err.message || 'That key did not work.');
    } finally {
      setBusy(submit, false);
    }
  });
}


function extractCode(text) {
  const raw = String(text || '');
  if (!raw) return '';
  const lines = raw.split(/\n/);
  const lone = lines.map((l) => l.trim()).filter((l) => /^\d{4,8}$/.test(l));
  if (lone.length) return lone[lone.length - 1];
  const near = raw.match(/(?:code|otp|passcode|pin|verification|verify|one[- ]time)(?:\s|\W){0,24}(\d{4,8})/i);
  if (near) return near[1];
  const digits = raw.match(/\b(\d{4,8})\b/g);
  if (digits && digits.length) return digits[digits.length - 1];
  return '';
}

function emailCard(m) {
  const used = Boolean(m.used);
  return `<div class="email-card${used ? ' used' : ''}" data-card="${esc(m.id)}">
    <div class="flex items-start justify-between gap-3">
      <p class="email-addr"><i data-lucide="mail" style="width:15px;height:15px;color:#7aa9f5;flex:0 0 auto"></i>${esc(m.email || m.address || '')}</p>
      <span class="status-pill ${used ? 'status-used' : 'status-available'}"><span class="dot"></span>${used ? 'Used' : 'Available'}</span>
    </div>
    <div class="email-actions">
      <button class="btn btn-copy btn-sm" data-copy="${esc(m.email || m.address || '')}"><i data-lucide="copy"></i>Copy</button>
      <button class="btn btn-otp btn-sm" data-otp="${esc(m.id)}"><i data-lucide="inbox"></i>Get OTP</button>
      <button class="btn btn-used btn-sm${used ? ' is-used' : ''}" data-used="${esc(m.id)}" data-state="${used ? 'true' : 'false'}">${used ? 'Unmark' : 'Mark Used'}</button>
    </div>
  </div>`;
}

export async function renderInbox() {
  const token = getToken();
  if (!token) {
    publicShell({
      body: `<div style="max-width:420px;margin:10vh auto 0" class="card">
        ${emptyState('key-round', 'No active access key', 'Enter your access key to load your assigned mailboxes.', '<a href="#/portal" class="btn btn-primary btn-sm" style="margin-top:6px">Enter access key</a>')}
      </div>`,
    });
    icons();
    return;
  }

  const main = publicShell({
    body: `<div style="margin-top:14px">
      <div class="flex items-center justify-between gap-3">
        <div style="min-width:0">
          <h1 style="font-size:17px;font-weight:650;margin:0">Your mailboxes</h1>
          <p id="batch-line" style="font-size:11.5px;color:var(--text-2);margin:3px 0 0"></p>
        </div>
        <button type="button" id="change-key" style="font-size:12px;color:#7aa9f5;white-space:nowrap;background:none;border:0;padding:0">Change key</button>
      </div>
      <div id="otp-banner-host"></div>
      <div id="inbox-list" class="grid gap-3" style="margin-top:14px">
        <div class="skeleton" style="height:92px"></div>
        <div class="skeleton" style="height:92px"></div>
      </div>
    </div>`,
  });
  icons();

  const changeBtn = main.querySelector('#change-key');
  if (changeBtn) {
    changeBtn.addEventListener('click', () => {
      clearSession();
      forgetSavedKey();
      location.hash = '#/portal';
    });
  }

  const batch = getBatch();
  const line = main.querySelector('#batch-line');
  let mailboxes = [];
  const isOtpBatch = Boolean(batch && batch.batch_type === 'otp');
  const appName = batch && batch.app_name ? batch.app_name : '';
  function batchLine() {
    const bits = [];
    if (batch && batch.name) bits.push(batch.name);
    if (line && mailboxes.length) {
      const total = mailboxes.length;
      const used = mailboxes.filter((m) => m.used).length;
      bits.push(total + (total === 1 ? ' email' : ' emails'));
      if (used) bits.push(used + ' used');
    }
    if (batch && batch.expires_at) bits.push('expires ' + fmtDate(batch.expires_at));
    if (line) line.textContent = bits.join(' · ');
  }
  batchLine();

  if (isOtpBatch && appName) {
    const head = main.querySelector('#otp-banner-host');
    if (head) {
      head.innerHTML = `<div class="card" style="padding:11px 13px;margin-top:12px;display:flex;align-items:center;gap:9px;border-color:#293344">
        <i data-lucide="shield-check" style="width:16px;height:16px;color:#22C55E;flex:0 0 auto"></i>
        <div style="font-size:12px;line-height:1.5;color:#9CA8BC">OTP batch for <span style="color:#F4F6FC;font-weight:600">${esc(appName)}</span>. Only codes from this app are shown.</div>
      </div>`;
      icons();
    }
  }

  const list = main.querySelector('#inbox-list');

  async function load() {
    try {
      const res = await api('/portal/mailboxes', { token });
      mailboxes = (res && (res.mailboxes || res.data)) || [];
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        clearSession();
        list.innerHTML = `<div class="card">${emptyState('lock', 'Session expired', 'That key session has ended. Enter your access key again.', '<a href="#/portal" class="btn btn-primary btn-sm" style="margin-top:6px">Enter access key</a>')}</div>`;
        icons();
        return;
      }
      list.innerHTML = `<div class="card">${emptyState('alert-triangle', 'Could not load mailboxes', err.message || 'The server did not answer. Try again in a moment.')}</div>`;
      icons();
      return;
    }
    paint();
  }

  function paint() {
    batchLine();
    if (!mailboxes.length) {
      list.innerHTML = `<div class="card">${emptyState('inbox', 'No mailboxes in this batch', 'Your key is valid but no mailbox is assigned to it yet. Contact the administrator.')}</div>`;
      icons();
      return;
    }
    list.innerHTML = mailboxes.map(emailCard).join('');
    icons();
  }

  list.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-copy]');
    const otp = e.target.closest('[data-otp]');
    const used = e.target.closest('[data-used]');

    if (copy) {
      const value = copy.dataset.copy;
      try {
        await navigator.clipboard.writeText(value);
        toast('Email copied successfully', 'ok');
      } catch (err) {
        const ta = document.createElement('textarea');
        ta.value = value;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); toast('Email copied successfully', 'ok'); }
        catch (e2) { toast('Copy failed, long-press the address to copy', 'warn'); }
        ta.remove();
      }
    }

    if (otp) {
      setBusy(otp, true, 'Fetching');
      try {
        const res = await api('/portal/mailboxes/' + otp.dataset.otp + '/latest', { token });
        setBusy(otp, false);
        const msg = res && (res.message || res.latest || null);
        if (!msg) {
          const wanted = res && res.filtered ? (res.app_name || appName) : '';
          openDialog({
            title: wanted ? 'No code from ' + wanted + ' yet' : 'Inbox is empty',
            description: wanted
              ? 'The newest mail in this mailbox is not from ' + wanted + '. Wait for the code to arrive, then tap Get OTP again.'
              : 'No messages in this mailbox yet. Try again in a few seconds.',
            submitLabel: 'Close',
            onSubmit: async (fd, wrap) => { wrap.remove(); },
          });
          return;
        }
        const bodyText = msg.body || msg.body_preview || '';
        const code = extractCode(bodyText);
        const viewer = openDialog({
          title: msg.subject || '(no subject)',
          description: 'From ' + (msg.from || msg.sender || 'unknown sender') + ' · ' + fmtDate(msg.received_at || msg.receivedDateTime),
          submitLabel: 'Close',
          body: `<div class="card-quiet" style="padding:12px;max-height:34vh;overflow:auto"><div class="msg-view">${esc(bodyText || '(no body text)')}</div></div>
            ${code ? `<div class="flex items-center gap-2" style="margin-top:12px">
                <div class="input" id="otp-value" style="flex:1;font-family:ui-monospace,monospace;font-size:18px;letter-spacing:.14em;text-align:center;user-select:all">${esc(code)}</div>
                <button type="button" class="btn btn-primary btn-sm" id="copy-otp" style="white-space:nowrap"><i data-lucide="copy"></i>Copy OTP</button>
              </div>` : `<p style="font-size:11.5px;color:var(--text-2);margin:0">No code found in this message. It may be an older email or not a verification mail.</p>`}`,
          onSubmit: async (fd, wrap) => { wrap.remove(); },
        });
        icons();
        const copyOtp = viewer.querySelector('#copy-otp');
        if (copyOtp) {
          copyOtp.addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(code);
              copyOtp.textContent = 'Copied';
              toast('OTP copied: ' + code, 'ok');
            } catch (err) {
              toast('Copy failed, long-press the code to copy it', 'warn');
            }
          });
        }
      } catch (err) {
        setBusy(otp, false);
        toast(err.status === 404 ? 'No messages in that mailbox yet' : (err.message || 'Could not fetch the latest email'), 'error');
      }
    }

    if (used) {
      const id = used.dataset.used;
      const nextState = used.dataset.state !== 'true';
      const previous = mailboxes.slice();
      mailboxes = mailboxes.map((m) => (String(m.id) === String(id) ? Object.assign({}, m, { used: nextState }) : m));
      paint();
      try {
        await api('/portal/mailboxes/' + id + '/used', { method: 'POST', body: { used: nextState }, token });
        toast(nextState ? 'Marked as used' : 'Marked available', 'ok');
      } catch (err) {
        mailboxes = previous;
        paint();
        toast(err.message || 'Could not update that mailbox', 'error');
      }
    }
  });

  load();
}

export const portalViews = {
  '#/portal': renderPortal,
  '#/inbox': renderInbox,
};
