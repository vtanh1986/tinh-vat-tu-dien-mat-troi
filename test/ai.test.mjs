// Đọc ảnh bằng AI: chỉ người đăng nhập, không vượt phần miễn phí mỗi ngày
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import app from '../src/index.js';
import { sha256 } from '../src/auth.js';
import { FREE, pickJson } from '../src/ai.js';

const HOST = 'https://vi-du.workers.dev';
async function make(run) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE users (key TEXT, email TEXT, role TEXT); CREATE TABLE sessions (id TEXT, key TEXT, exp INTEGER)');
  db.prepare('INSERT INTO users VALUES (?, ?, ?)').run('a@gmail.com', 'a@gmail.com', 'user');
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(await sha256('a'.repeat(64)), 'a@gmail.com', 9e12);
  const q = (sql, a = []) => ({ bind: (...b) => q(sql, b), first: async () => db.prepare(sql).get(...a) ?? null, run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } }) });
  const calls = [];
  const env = { DB: { prepare: (sql) => q(sql) }, AI: { run: async (id, input) => (calls.push([id, input]), run(id, calls.length)) } };
  const send = (body, cookie = 'a', method = 'POST') => app.fetch(new Request(HOST + '/api/doc-anh', { method, headers: { origin: HOST, 'content-type': 'application/json', cookie: `__Host-phien=${cookie.repeat(64)}` }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }), env);
  return { calls, send, used: () => db.prepare('SELECT n FROM ai_use').get()?.n ?? 0, env };
}
const image = 'data:image/jpeg;base64,/9j/AAAA';
const good = (text, i = 2000, o = 800) => ({ choices: [{ message: { content: text } }], usage: { prompt_tokens: i, completion_tokens: o } });

test('trả JSON và chỉ tính đúng phần đã dùng', async () => {
  const t = await make(() => good('```json\n{"found":true}\n```'));
  const r = await t.send({ prompt: 'x', image, think: true });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).data, { found: true });
  assert.equal(t.calls[0][1].reasoning_effort, 'low');
  assert.ok(t.used() > 300 && t.used() < 320, String(t.used()));
});
test('chưa đăng nhập thì bị chặn', async () => {
  const t = await make(() => good('{}'));
  assert.equal((await t.send({ prompt: 'x', image }, 'b')).status, 401);
  assert.equal(t.calls.length, 0);
});
test('dữ liệu sai thì không gọi AI', async () => {
  const t = await make(() => good('{}'));
  for (const b of [{ prompt: 'x', image: 'https://vi-du.com/a.jpg' }, { prompt: 'x'.repeat(9000), image }, {}]) assert.equal((await t.send(b)).status, 400);
  assert.equal(t.calls.length, 0);
});
test('mô hình đầu lỗi thì dùng mô hình dự phòng', async () => {
  const t = await make((id, n) => { if (n === 1) throw new Error('3040: Out of capacity'); return good('{"a":1}'); });
  assert.equal((await t.send({ prompt: 'x', image })).status, 200);
  assert.match(t.calls[1][0], /gemma/);
});
test('gọi liên tục cũng không vượt phần miễn phí', async () => {
  const t = await make(() => good('{"a":1}', 6000, 5000));
  let last;
  for (let i = 0; i < 80; i++) { last = await t.send({ prompt: 'x', image }); assert.ok(t.used() <= FREE); if (last.status !== 200) break; }
  assert.equal(last.status, 429);
  assert.equal((await last.json()).code, 'het_luot');
});
test('gọi cùng lúc cũng không vượt', async () => {
  const t = await make(() => ({ response: 'không có JSON' }));
  const l = await Promise.all(Array.from({ length: 40 }, () => t.send({ prompt: 'x', image })));
  assert.ok(t.used() <= FREE);
  assert.ok(l.some((r) => r.status === 429));
});
test('hết phần miễn phí của tài khoản', async () => {
  const t = await make(() => { throw new Error('3036: you have used up your daily free allocation of 10,000 neurons'); });
  assert.equal((await t.send({ prompt: 'x', image })).status, 429);
  assert.equal(t.calls.length, 1);
});
test('hỏi trang có AI hay không', async () => {
  const t = await make(() => good('{}'));
  assert.deepEqual(await (await t.send(null, 'a', 'GET')).json(), { ai: true });
  delete t.env.AI;
  assert.deepEqual(await (await t.send(null, 'a', 'GET')).json(), { ai: false });
});
test('tách JSON', () => {
  assert.deepEqual(pickJson('<think>{x}</think> đây: {"a":[1]} hết'), { a: [1] });
  assert.equal(pickJson('không'), null);
});
