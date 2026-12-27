// Pure helpers. No DOM, no network, so tests.html can import them directly.

export function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function maskKey(key) {
  const s = String(key || '');
  if (!s) return '—';
  if (s.length <= 8) return s.slice(0, 1) + '••••••';
  return s.slice(0, 4) + '••••••' + s.slice(-4);
}

export function isPast(iso, now) {
  if (!iso) return false;
  const ref = now ? new Date(now) : new Date();
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  return t <= ref.getTime();
}

// active | expired | revoked | inactive
export function keyStatus(row, now) {
  if (!row) return 'inactive';
  if (row.revoked_at) return 'revoked';
  if (row.active === false) return 'inactive';
  if (isPast(row.expires_at, now)) return 'expired';
  return 'active';
}

// active | reauth | disconnected
export function mailboxStatus(row, now) {
  if (!row) return 'disconnected';
  if (!row.connected_at) return 'disconnected';
  if (row.needs_reauth) return 'reauth';
  if (row.token_expires_at && isPast(row.token_expires_at, now)) return 'reauth';
  return 'active';
}

// active | scheduled | expired | inactive
export function batchStatus(row, now) {
  if (!row) return 'inactive';
  if (row.active === false) return 'inactive';
  if (isPast(row.expires_at, now)) return 'expired';
  if (row.starts_at && !isPast(row.starts_at, now)) return 'scheduled';
  return 'active';
}

export function keyFormatError(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'Enter the access key you were given.';
  if (s.length < 8) return 'That key is too short. Check it and try again.';
  if (s.length > 64) return 'That key is too long.';
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return 'Keys only use letters, numbers and dashes.';
  return '';
}

export function timeAgo(iso, now) {
  if (!iso) return '—';
  const ref = now ? new Date(now) : new Date();
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const diff = Math.floor((ref.getTime() - t) / 1000);
  if (diff < 45) return 'just now';
  if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
  if (diff < 604800) return Math.floor(diff / 86400) + 'd ago';
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export function fmtDay(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

export function tally(rows, pick) {
  const out = {};
  (rows || []).forEach((row) => {
    const k = pick(row);
    out[k] = (out[k] || 0) + 1;
  });
  return out;
}

export function pct(part, whole) {
  if (!whole) return 0;
  return Math.max(2, Math.round((part / whole) * 100));
}

export function initials(row) {
  const source = (row && (row.friendly_name || row.email || row.name)) || '';
  const bits = String(source).replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/);
  if (!bits.length) return '?';
  if (bits.length === 1) return bits[0].slice(0, 2).toUpperCase();
  return (bits[0][0] + bits[1][0]).toUpperCase();
}
