// Kiểm tra mã đăng nhập (ID token) của Google.
const CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
let keys = { at: 0, until: 0, list: [] };

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (s) => JSON.parse(new TextDecoder().decode(bytes(s)));

async function publicKey(kid) {
  const now = Date.now();
  const found = keys.list.find((k) => k.kid === kid);
  // Tải lại khi hết hạn, hoặc khi Google vừa đổi khóa (không quá một lần mỗi phút)
  if (now < keys.until && (found || now - keys.at < 60_000)) return found;
  const res = await fetch(CERTS);
  if (!res.ok) throw new Error('certs');
  const age = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 3600);
  keys = { at: now, until: now + age * 1000, list: (await res.json()).keys };
  return keys.list.find((k) => k.kid === kid);
}

/** Trả về email đã được Google xác nhận, hoặc null nếu mã không hợp lệ. */
export async function verifyGoogle(token, clientId, nonce) {
  if (!clientId || !nonce || typeof token !== 'string' || token.length > 8000) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let head, body, sig;
  try {
    head = json(parts[0]);
    body = json(parts[1]);
    sig = bytes(parts[2]);
  } catch {
    return null;
  }
  if (head?.alg !== 'RS256' || !body) return null;
  const jwk = await publicKey(head.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signed = new TextEncoder().encode(parts[0] + '.' + parts[1]);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, signed))) return null;
  const now = Date.now() / 1000;
  if (body.aud !== clientId || body.nonce !== nonce) return null;
  if (body.iss !== 'https://accounts.google.com' && body.iss !== 'accounts.google.com') return null;
  if (!(body.exp > now) || body.iat > now + 300) return null;
  if (body.email_verified !== true || typeof body.email !== 'string') return null;
  // Google chỉ bảo đảm chủ sở hữu với @gmail.com và Google Workspace (có hd)
  if (!/@gmail\.com$/i.test(body.email) && !body.hd) return null;
  return body.email;
}

/** Hai cách viết của cùng một Gmail (a.b+x@gmail.com và ab@gmail.com) cho cùng một khóa. */
export function emailKey(raw) {
  const email = String(raw || '').trim().toLowerCase();
  if (email.length > 254 || !/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email)) return null;
  let [name, domain] = email.split('@');
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') name = name.split('+')[0].replace(/\./g, '');
  return name ? `${name}@${domain}` : null;
}

export const randomId = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
export async function sha256(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
