import { verifyGoogle, emailKey, randomId, sha256 } from './auth.js';
import { readImage } from './ai.js';
import { loginPage, adminPage, topBar } from './pages.js';

const DAY = 86_400_000;
const SESSION = 30 * DAY;
const NONCE_SECONDS = 86_400;
const COOKIE = '__Host-phien';
const NONCE = '__Host-nonce';
const BASE = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'cache-control': 'private, no-store',
};

const reply = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { ...BASE, ...headers } });
const cookie = (name, value, seconds) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;
const readCookie = (req, name) => {
  const hit = (req.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(name + '='));
  const value = hit?.slice(name.length + 1);
  return /^[0-9a-f]{64}$/.test(value || '') ? value : null;
};

function page(html, nonce, headers = []) {
  const res = new Response(html, {
    headers: {
      ...BASE,
      'content-type': 'text/html;charset=utf-8',
      'cross-origin-opener-policy': 'same-origin-allow-popups',
      'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}' https://accounts.google.com/gsi/client; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; style-src 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style; font-src https://fonts.gstatic.com; img-src 'self' data: https://*.googleusercontent.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
    },
  });
  for (const c of headers) res.headers.append('set-cookie', c);
  return res;
}

// Quyền được tra lại ở mỗi yêu cầu nên xóa khỏi danh sách là mất quyền ngay
async function currentUser(req, env) {
  const id = readCookie(req, COOKIE);
  if (!id) return null;
  return env.DB.prepare('SELECT u.key, u.email, u.role FROM sessions s JOIN users u ON u.key = s.key WHERE s.id = ? AND s.exp > ?')
    .bind(await sha256(id), Date.now())
    .first();
}

async function login(req, env) {
  const nonce = readCookie(req, NONCE);
  const body = await req.json().catch(() => null);
  const email = await verifyGoogle(body?.credential, env.GOOGLE_CLIENT_ID, nonce);
  if (!email) {
    // Chỉ ghi loại lỗi, không ghi email hay mã đăng nhập
    console.warn(nonce ? 'dang-nhap: ma khong hop le' : 'dang-nhap: thieu cookie');
    const error = nonce
      ? 'Google chưa xác nhận được lần đăng nhập này. Hãy tải lại trang rồi thử lại.'
      : 'Trình duyệt không giữ được cookie của trang. Hãy cho phép cookie, hoặc mở trang bằng Chrome hay Edge ở cửa sổ thường.';
    return reply({ error, again: true }, 401);
  }
  const key = emailKey(email);
  const user = key && (await env.DB.prepare('SELECT key FROM users WHERE key = ?').bind(key).first());
  if (!user) return reply({ error: `${email} chưa được cấp quyền. Hãy nhờ người quản trị thêm Gmail này, hoặc đăng nhập bằng tài khoản khác.` }, 403);
  const id = randomId();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE exp < ?').bind(now),
    env.DB.prepare('INSERT INTO sessions (id, key, exp) VALUES (?, ?, ?)').bind(await sha256(id), key, now + SESSION),
    env.DB.prepare('UPDATE users SET last_login = ? WHERE key = ?').bind(now, key),
  ]);
  const res = reply({ ok: true });
  res.headers.append('set-cookie', cookie(COOKIE, id, SESSION / 1000));
  res.headers.append('set-cookie', cookie(NONCE, '', 0));
  return res;
}

const listUsers = async (env) =>
  (await env.DB.prepare("SELECT key, email, note, role, created, last_login FROM users ORDER BY role = 'admin' DESC, created DESC").all()).results;

async function addUsers(req, env) {
  const body = await req.json().catch(() => null);
  const words = String(body?.emails || '').split(/[\s,;]+/).filter(Boolean).slice(0, 200);
  if (!words.length) return reply({ error: 'Hãy nhập ít nhất một Gmail.' }, 400);
  const note = String(body?.note || '').trim().slice(0, 120);
  const good = new Map();
  const bad = [];
  for (const w of words) {
    const key = emailKey(w);
    key ? good.set(key, w.toLowerCase()) : bad.push(w.slice(0, 100));
  }
  // Luôn thêm với quyền 'user': không có đường nào trên trang tạo thêm người quản trị
  const done = good.size
    ? await env.DB.batch([...good].map(([key, email]) => env.DB.prepare("INSERT OR IGNORE INTO users (key, email, note, role, created) VALUES (?, ?, ?, 'user', ?)").bind(key, email, note, Date.now())))
    : [];
  const added = done.reduce((n, r) => n + r.meta.changes, 0);
  return reply({ added, existed: good.size - added, bad, users: await listUsers(env) });
}

async function removeUser(req, env) {
  const body = await req.json().catch(() => null);
  const key = String(body?.key || '');
  const [, gone] = await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE key = ? AND key IN (SELECT key FROM users WHERE role = 'user')").bind(key),
    env.DB.prepare("DELETE FROM users WHERE key = ? AND role = 'user'").bind(key),
  ]);
  if (!gone.meta.changes) return reply({ error: 'Không xóa được tài khoản này.' }, 400);
  return reply({ users: await listUsers(env) });
}

// Thư viện thiết bị dùng chung: ai đăng nhập cũng đọc được, chỉ người quản trị sửa.
// Bảng tự tạo khi chưa có nên không cần chạy lại schema.sql.
const deviceTable = (env) => env.DB.prepare('CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, data TEXT NOT NULL, created INTEGER NOT NULL)').run();
async function listDevices(env, admin) {
  await deviceTable(env);
  const { results } = await env.DB.prepare('SELECT data FROM devices ORDER BY created, id LIMIT 3000').all();
  return reply({ admin, items: results.map((r) => JSON.parse(r.data)) });
}

async function changeDevices(req, env) {
  const body = await req.json().catch(() => null);
  const isId = (id) => typeof id === 'string' && /^[a-z0-9]{4,20}$/.test(id);
  const del = Array.isArray(body?.del) ? body.del.filter(isId) : [];
  const add = Array.isArray(body?.add) ? body.add : [];
  const rows = add.filter((d) => d && isId(d.id) && ['pv', 'inv', 'bat'].includes(d.k) && JSON.stringify(d).length <= 2000).map((d) => ({ id: d.id, data: JSON.stringify(d) }));
  if (add.length > 500 || rows.length !== add.length || del.length > 3000 || (!rows.length && !del.length)) return reply({ error: 'Dữ liệu thiết bị không hợp lệ.' }, 400);
  await deviceTable(env);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM devices WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(del)),
    env.DB.prepare("INSERT OR REPLACE INTO devices (id, data, created) SELECT json_extract(value, '$.id'), json_extract(value, '$.data'), ? FROM json_each(?)").bind(Date.now(), JSON.stringify(rows)),
  ]);
  return listDevices(env, true);
}

// Đọc ảnh mái bằng AI: ai đăng nhập cũng dùng được
async function photo(req, env) {
  if (+(req.headers.get('content-length') || 0) > 3_000_000) return reply({ error: 'Ảnh quá lớn.' }, 413);
  const body = await req.json().catch(() => null);
  const ok = typeof body?.prompt === 'string' && body.prompt.length <= 8000 && typeof body.image === 'string' && body.image.length <= 3_000_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]/.test(body.image);
  if (!ok) return reply({ error: 'Ảnh không hợp lệ.' }, 400);
  const r = await readImage(env, body);
  return reply(r.body, r.status);
}

async function handle(req, env) {
  const url = new URL(req.url);
  const path = url.pathname;
  const post = req.method === 'POST';
  if (!post && req.method !== 'GET' && req.method !== 'HEAD') return reply({ error: 'Không hỗ trợ.' }, 405);
  // Chặn trang khác gửi lệnh thay người dùng
  if (post && req.headers.get('origin') !== url.origin) return reply({ error: 'Yêu cầu không hợp lệ.' }, 403);
  if (post && path === '/api/dang-nhap') return login(req, env);

  const user = await currentUser(req, env);
  if (post && path === '/dang-xuat') {
    const id = readCookie(req, COOKIE);
    if (id) await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256(id)).run();
    return new Response(null, { status: 303, headers: { ...BASE, location: '/', 'set-cookie': cookie(COOKIE, '', 0) } });
  }
  if (!user) {
    if (path.startsWith('/api/')) return reply({ error: 'Bạn cần đăng nhập lại.' }, 401);
    // Trình duyệt tự xin biểu tượng trang; không để yêu cầu này mở thêm một trang đăng nhập
    if (path === '/favicon.ico') return new Response(null, { status: 204, headers: BASE });
    if (path !== '/') return new Response(null, { status: 302, headers: { ...BASE, location: '/' } });
    // Giữ mã đang có: đổi mã sẽ làm hỏng trang đăng nhập đã mở trước đó trên cùng trình duyệt
    const loginNonce = readCookie(req, NONCE) || randomId();
    const nonce = randomId();
    return page(loginPage(env.GOOGLE_CLIENT_ID, loginNonce, nonce), nonce, [cookie(NONCE, loginNonce, NONCE_SECONDS)]);
  }

  if (path === '/api/thiet-bi' && !post) return listDevices(env, user.role === 'admin');
  if (path === '/api/doc-anh') return post && env.AI ? photo(req, env) : reply({ ai: !!env.AI });
  if (path === '/quan-tri' || path.startsWith('/api/')) {
    if (user.role !== 'admin') {
      return path === '/quan-tri' ? new Response(null, { status: 302, headers: { ...BASE, location: '/' } }) : reply({ error: 'Chỉ người quản trị làm được việc này.' }, 403);
    }
    if (path === '/quan-tri' && !post) {
      const nonce = randomId();
      return page(adminPage(user.email, nonce), nonce);
    }
    if (path === '/api/nguoi-dung') return post ? addUsers(req, env) : reply({ users: await listUsers(env) });
    if (path === '/api/thiet-bi') return changeDevices(req, env);
    if (path === '/api/xoa-quyen' && post) return removeUser(req, env);
    return reply({ error: 'Không có mục này.' }, 404);
  }
  if (post) return reply({ error: 'Không hỗ trợ.' }, 405);

  // Bỏ các header điều kiện để luôn nhận được nội dung mới, có thanh tài khoản
  const asset = await env.ASSETS.fetch(new Request(url, { method: req.method }));
  const res = new Response(asset.body, asset);
  res.headers.delete('etag');
  for (const [k, v] of Object.entries(BASE)) res.headers.set(k, v);
  if (!(res.headers.get('content-type') || '').startsWith('text/html')) return res;
  return new HTMLRewriter().on('main', { element: (e) => void e.prepend(topBar(user), { html: true }) }).transform(res);
}

export default {
  async fetch(req, env) {
    try {
      return await handle(req, env);
    } catch (e) {
      console.error(e);
      return reply({ error: 'Máy chủ gặp lỗi. Hãy thử lại sau.' }, 500);
    }
  },
};
