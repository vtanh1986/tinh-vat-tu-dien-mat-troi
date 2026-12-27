// Mã chống giả mạo (nonce) của trang đăng nhập phải khớp với cookie, dù trình duyệt gửi thêm yêu cầu khác
import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/index.js';

const HOST = 'https://vi-du.workers.dev';
const users = new Map([['nguoidung@gmail.com', { key: 'nguoidung@gmail.com' }]]);
const env = {
  GOOGLE_CLIENT_ID: 'ma-khach',
  DB: {
    prepare: (sql) => ({ bind: (...a) => ({ sql, first: async () => (/FROM users WHERE key/.test(sql) ? users.get(a[0]) ?? null : null), run: async () => ({}) }) }),
    batch: async (l) => l.map(() => ({ meta: { changes: 1 } })),
  },
};

// Trình duyệt nhỏ: nhớ cookie, tự đi theo chuyển hướng
function browser() {
  const jar = new Map();
  const go = async (path, init = {}) => {
    const headers = { ...init.headers };
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await app.fetch(new Request(HOST + path, { ...init, headers, redirect: 'manual' }), env);
    for (const c of res.headers.getSetCookie()) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(c);
      /Max-Age=0/.test(c) ? jar.delete(k) : jar.set(k, v);
    }
    return res.status === 302 ? go(res.headers.get('location')) : res;
  };
  return { jar, go, nonce: async () => /data-nonce="([0-9a-f]{64})"/.exec(await (await go('/')).text())[1] };
}

const b64 = (x) => Buffer.from(x).toString('base64url');
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
globalThis.fetch = async () => Response.json({ keys: [{ ...jwk, kid: 'k1' }] });
async function credential(nonce, email = 'nguoidung@gmail.com') {
  const now = Math.floor(Date.now() / 1000);
  const text = `${b64(JSON.stringify({ alg: 'RS256', kid: 'k1' }))}.${b64(JSON.stringify({ iss: 'https://accounts.google.com', aud: 'ma-khach', nonce, iat: now, exp: now + 3600, email, email_verified: true }))}`;
  return `${text}.${b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(text)))}`;
}
const login = async (b, nonce, email) => b.go('/api/dang-nhap', { method: 'POST', headers: { origin: HOST, 'content-type': 'application/json' }, body: JSON.stringify({ credential: await credential(nonce, email) }) });

test('đăng nhập bình thường', async () => {
  const b = browser();
  assert.equal((await login(b, await b.nonce())).status, 200);
  assert.ok(b.jar.has('__Host-phien'));
});

test('trình duyệt tự xin biểu tượng trang sau khi mở trang đăng nhập', async () => {
  const b = browser();
  const nonce = await b.nonce();
  await b.go('/favicon.ico');
  assert.equal((await login(b, nonce)).status, 200);
});

test('mở trang đăng nhập ở hai thẻ', async () => {
  const b = browser();
  const first = await b.nonce();
  await b.nonce();
  assert.equal((await login(b, first)).status, 200);
});

test('mã của trình duyệt khác vẫn bị từ chối', async () => {
  const a = browser();
  const b = browser();
  await a.nonce();
  const res = await login(a, await b.nonce());
  assert.equal(res.status, 401);
  assert.ok(!a.jar.has('__Host-phien'));
});

test('mất cookie thì báo mở lại trang', async () => {
  const b = browser();
  const nonce = await b.nonce();
  b.jar.clear();
  const res = await login(b, nonce);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).again, true);
});

test('Gmail chưa cấp quyền bị từ chối', async () => {
  const b = browser();
  assert.equal((await login(b, await b.nonce(), 'nguoila@gmail.com')).status, 403);
});
