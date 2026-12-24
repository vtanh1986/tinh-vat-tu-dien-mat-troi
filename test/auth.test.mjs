// Chạy: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { emailKey } from '../src/auth.js';

const O = 'https://trang.example', AUD = 'ung-dung.apps.googleusercontent.com';
const b64 = (x) => Buffer.from(x).toString('base64url');
const mk = async () => crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const google = await mk(), fake = await mk();
const jwk = { ...(await crypto.subtle.exportKey('jwk', google.publicKey)), kid: 'k1' };
globalThis.fetch = async (u) => { assert.equal(u, 'https://www.googleapis.com/oauth2/v3/certs'); return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=3600' } }); };
const token = async (claims, key = google.privateKey, head = {}) => {
  const now = Math.floor(Date.now() / 1000);
  const t = b64(JSON.stringify({ alg: 'RS256', kid: 'k1', ...head })) + '.' + b64(JSON.stringify({ iss: 'https://accounts.google.com', aud: AUD, exp: now + 3600, iat: now, email_verified: true, ...claims }));
  return t + '.' + b64(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(t))));
};
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  db.exec("INSERT INTO users (key,email,role,created) VALUES ('sep@gmail.com','sep@gmail.com','admin',1)");
  const prepare = (sql) => { let a = []; const s = { bind: (...x) => ((a = x), s), first: async () => db.prepare(sql).get(...a) ?? null, all: async () => ({ results: db.prepare(sql).all(...a) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } }) }; return s; };
  const env = { GOOGLE_CLIENT_ID: AUD, DB: { prepare, batch: async (l) => { const o = []; for (const s of l) o.push(await s.run()); return o; } }, ASSETS: { fetch: async () => new Response('noi dung', { headers: { 'content-type': 'text/plain', etag: 'x' } }) } };
  const jar = () => {
    const c = {};
    return async (path, body, h = {}) => {
      const r = await worker.fetch(new Request(O + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { cookie: Object.entries(c).map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { origin: O } : {}), ...h } }), env);
      for (const s of r.headers.getSetCookie()) { const [k, v] = s.split(';')[0].split('='); assert.match(s, /Secure; HttpOnly; SameSite=Lax/); v ? (c[k] = v) : delete c[k]; }
      r.c = c; return r;
    };
  };
  const login = async (go, claims, ...rest) => { const p = await go('/'); return go('/api/dang-nhap', { credential: await token({ nonce: p.c['__Host-nonce'], ...claims }, ...rest) }); };
  return { db, env, jar, login };
}

test('chưa đăng nhập thì không lấy được gì', async () => {
  const { jar } = setup(), go = jar();
  for (const p of ['/index.html', '/quan-tri', '/abc']) assert.equal((await go(p)).status, 302);
  const home = await go('/'); assert.match(await home.text(), /Đăng nhập bằng Gmail/);
  assert.equal((await go('/api/nguoi-dung')).status, 401);
  assert.equal((await go('/api/xoa-quyen', { key: 'x' })).status, 401);
});
test('mã Google giả hoặc sai đều bị từ chối', async () => {
  const { jar, login } = setup(), e = { email: 'sep@gmail.com' };
  const cases = [[{ ...e }, fake.privateKey], [{ ...e, aud: 'khac' }], [{ ...e, iss: 'https://evil.com' }], [{ ...e, exp: 1 }], [{ ...e, nonce: 'a'.repeat(64) }], [{ ...e, email_verified: false }], [{ email: 'sep@congty.vn' }], [{ ...e }, google.privateKey, { alg: 'none' }], [{ ...e }, google.privateKey, { alg: 'HS256' }], [{ ...e }, google.privateKey, { kid: 'la' }]];
  for (const c of cases) { const go = jar(); assert.equal((await login(go, ...c)).status, 401, JSON.stringify(c[0])); assert.equal((await go('/index.html')).status, 302); }
  const go = jar(); await go('/'); for (const v of ['', 'a.b', 'a.b.c', null, 5, {}]) assert.equal((await go('/api/dang-nhap', { credential: v })).status, 401);
});
test('quản trị thêm, người dùng vào, xóa quyền là mất ngay', async () => {
  const { jar, login, db } = setup(), ad = jar(), u = jar();
  assert.equal((await login(ad, { email: 'S.ep@gmail.com' })).status, 200);
  assert.equal((await ad('/quan-tri')).status, 200);
  assert.equal((await login(u, { email: 'thohan@gmail.com' })).status, 403);
  const d = await (await ad('/api/nguoi-dung', { emails: 'Tho.Han@gmail.com, sai@\n<b>@x.y; thohan+1@gmail.com sep@gmail.com', note: 'Tổ 1', role: 'admin' })).json();
  assert.equal(d.added, 1); assert.equal(d.existed, 1); assert.equal(d.bad.length, 2);
  assert.equal((await login(u, { email: 'thohan@gmail.com' })).status, 200);
  assert.equal(await (await u('/')).text(), 'noi dung');
  assert.equal((await u('/quan-tri')).status, 302);
  assert.equal((await u('/api/nguoi-dung')).status, 403);
  assert.equal((await u('/api/nguoi-dung', { emails: 'x@gmail.com' })).status, 403);
  assert.equal((await u('/api/xoa-quyen', { key: 'sep@gmail.com' })).status, 403);
  assert.equal(db.prepare("SELECT count(*) n FROM users WHERE role='admin'").get().n, 1);
  assert.equal((await ad('/api/xoa-quyen', { key: 'sep@gmail.com' })).status, 400);
  assert.equal((await ad('/api/xoa-quyen', { key: 'thohan@gmail.com' })).status, 200);
  assert.equal((await u('/index.html')).status, 302);
  assert.equal((await ad('/quan-tri')).status, 200);
});
test('trang khác không gửi lệnh thay được; đăng xuất và hết hạn', async () => {
  const { jar, login, db } = setup(), ad = jar();
  await login(ad, { email: 'sep@gmail.com' });
  for (const origin of ['https://evil.com', 'null']) assert.equal((await ad('/api/nguoi-dung', { emails: 'a@gmail.com' }, { origin })).status, 403);
  db.exec('UPDATE sessions SET exp = 1'); assert.equal((await ad('/quan-tri')).status, 302);
  await login(ad, { email: 'sep@gmail.com' }); assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n, 1);
  const copy = { ...(await ad('/')).c }; assert.equal((await ad('/dang-xuat', {})).status, 303);
  const back = await jar()('/quan-tri', null, { cookie: `__Host-phien=${copy['__Host-phien']}` }); assert.equal(back.status, 302);
});
test('thư viện thiết bị: mọi người đọc, chỉ quản trị sửa', async () => {
  const { jar, login } = setup(), ad = jar(), u = jar(), d = { id: 'abc123', k: 'pv', name: "O'Pin", v: { W: 600 } };
  assert.equal((await jar()('/api/thiet-bi')).status, 401);
  await login(ad, { email: 'sep@gmail.com' }); await ad('/api/nguoi-dung', { emails: 'tho@gmail.com' }); await login(u, { email: 'tho@gmail.com' });
  assert.deepEqual(await (await ad('/api/thiet-bi')).json(), { admin: true, items: [] });
  assert.deepEqual((await (await ad('/api/thiet-bi', { add: [d, { ...d, id: 'abc124' }] })).json()).items.length, 2);
  assert.equal((await u('/api/thiet-bi', { del: ['abc123'] })).status, 403);
  const seen = await (await u('/api/thiet-bi')).json(); assert.equal(seen.admin, false); assert.deepEqual(seen.items[0], d);
  for (const bad of [{}, { add: [{ ...d, id: '<b>' }] }, { add: [{ ...d, k: 'x' }] }, { add: [{ ...d, name: 'x'.repeat(3000) }] }, { add: Array(501).fill(d) }]) assert.equal((await ad('/api/thiet-bi', bad)).status, 400);
  assert.equal((await ad('/api/thiet-bi', { add: [d] }, { origin: 'https://evil.com' })).status, 403);
  assert.equal((await (await ad('/api/thiet-bi', { del: ['abc123'], add: [] })).json()).items.length, 1);
});
test('chuẩn hóa Gmail', () => {
  assert.equal(emailKey(' A.B+c@GoogleMail.com '), 'ab@gmail.com');
  assert.equal(emailKey('a.b@congty.vn'), 'a.b@congty.vn');
  for (const x of ['', 'a', '@gmail.com', '...@gmail.com', 'a@b', 'a b@gmail.com', 'á@gmail.com', "a'@gmail.com"]) assert.equal(emailKey(x), null, x);
});
