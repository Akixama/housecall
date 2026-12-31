export function cleanUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) throw new Error('Paste a website link first');
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`); } catch { throw new Error('That does not look like a website link'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http and https links work');
  if (!u.hostname.includes('.') && u.hostname !== 'localhost') throw new Error('That does not look like a website link');
  return u.href;
}

// Addresses that only exist on this computer or home network.
export function isPrivate(href) {
  const h = new URL(href).hostname;
  return h === 'localhost' || /\.(localhost|local|internal)$/.test(h) || h.startsWith('[')
    || /^(0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(h);
}
