// Đọc ảnh mái bằng Workers AI, chỉ trong phần miễn phí mỗi ngày của Cloudflare.
// Mỗi lần gọi giữ chỗ trước số neuron tối đa rồi mới chạy, nên không bao giờ vượt mức miễn phí,
// kể cả khi tài khoản đang dùng gói trả phí.
export const FREE = 10_000;
// giá neuron cho mỗi token: https://developers.cloudflare.com/workers-ai/platform/pricing/
const MODELS = [
  { id: '@cf/qwen/qwen3.8-27b', in: 40_909 / 1e6, out: 290_909 / 1e6, max: 5000, effort: 'low' },
  { id: '@cf/google/gemma-4-26b-a4b-it', in: 9_091 / 1e6, out: 27_273 / 1e6, max: 8000 },
];
const INPUT = 6000;
const need = (m) => Math.ceil(INPUT * m.in + m.max * m.out);

const table = (env) => env.DB.prepare('CREATE TABLE IF NOT EXISTS ai_use (day TEXT PRIMARY KEY, n INTEGER NOT NULL)').run();
const today = () => new Date().toISOString().slice(0, 10);
async function hold(env, day, n) {
  await env.DB.prepare('INSERT OR IGNORE INTO ai_use (day, n) VALUES (?, 0)').bind(day).run();
  const r = await env.DB.prepare('UPDATE ai_use SET n = n + ? WHERE day = ? AND n + ? <= ?').bind(n, day, n, FREE).run();
  return r.meta.changes === 1;
}
const give = (env, day, n) => env.DB.prepare('UPDATE ai_use SET n = MAX(0, n - ?) WHERE day = ?').bind(n, day).run();

// lấy phần JSON trong câu trả lời, bỏ phần suy nghĩ và khung ``` nếu có
export function pickJson(text) {
  const t = String(text || '').replace(/^[\s\S]*<\/think>/, '');
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const d = JSON.parse(t.slice(a, b + 1));
    return d && typeof d === 'object' ? d : null;
  } catch {
    return null;
  }
}

export async function readImage(env, { prompt, image, think }) {
  const spent = { status: 429, body: { code: 'het_luot', error: 'Đã dùng hết lượt đọc ảnh miễn phí hôm nay.' } };
  await table(env);
  const day = today();
  let tried = false;
  for (const m of MODELS) {
    const n = need(m);
    if (!(await hold(env, day, n))) continue;
    tried = true;
    try {
      const out = await env.AI.run(m.id, {
        messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: image } }, { type: 'text', text: prompt }] }],
        max_completion_tokens: m.max,
        temperature: 0,
        chat_template_kwargs: { enable_thinking: !!think },
        ...(think && m.effort ? { reasoning_effort: m.effort } : {}),
      });
      const u = out?.usage;
      if (u?.prompt_tokens >= 0 && u?.completion_tokens >= 0) await give(env, day, n - Math.ceil(u.prompt_tokens * m.in + u.completion_tokens * m.out));
      const data = pickJson(out?.choices?.[0]?.message?.content ?? out?.response);
      if (data) return { status: 200, body: { data, model: m.id } };
      console.warn('doc-anh: tra loi khong phai JSON', m.id, out?.choices?.[0]?.finish_reason || '');
    } catch (e) {
      // Lỗi thì giữ nguyên phần đã trừ vì không biết Cloudflare đã tính hay chưa
      console.warn('doc-anh: loi', m.id, String(e?.message || e).slice(0, 200));
      if (/\b3036\b|daily free allocation/i.test(String(e?.message || e))) return spent;
    }
  }
  return tried ? { status: 502, body: { code: 'loi', error: 'AI chưa đọc được ảnh này.' } } : spent;
}
