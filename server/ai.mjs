// AI assistant backend. Mount it once:  app.use('/api/ai', createAiRouter({ auth: yourAuthMiddleware }))
//
// What it does
//   POST /chat      forwards the conversation + tool list to Groq (cloud) or a local OpenAI-compatible LLM
//   POST /extract   reads a photo / CSV / text and returns product rows (used for "add these products")
//   GET  /status    { ready, provider }  for every signed-in user
//   GET/PUT /config, POST /test   admin only
// The API key never reaches the browser. It lives in data/ai_config.json (or the GROQ_API_KEY env var).
// Needs Node 18+ (global fetch) and express.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULTS = {
  provider: 'groq',                       // 'groq' | 'local'
  groq_api_key: '',
  groq_model: 'openai/gpt-oss-120b',
  vision_model: 'qwen/qwen3.8-27b',
  local_url: 'http://localhost:11434',    // Ollama default; LM Studio is http://localhost:1234
  local_model: 'llama3.1:8b',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createAiRouter({
  auth,                                                   // your existing "must be signed in" middleware
  dataDir = path.join(process.cwd(), 'data'),
  getUser = (req) => req.user,                            // change if your auth stores the user elsewhere
} = {}) {
  const file = path.join(dataDir, 'ai_config.json');
  const load = () => { try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return { ...DEFAULTS }; } };
  const save = (c) => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(c, null, 2), { mode: 0o600 }); };
  const keyOf = (c) => process.env.GROQ_API_KEY || c.groq_api_key;
  const isReady = (c) => (c.provider === 'local' ? !!(c.local_url && c.local_model) : !!keyOf(c));
  const isAdmin = (req) => getUser(req)?.role === 'admin';

  /* ---------- one call to the model, with retry on rate limits ---------- */
  async function complete(c, payload, timeoutMs = 90000) {
    const local = c.provider === 'local';
    const label = local ? 'Local LLM' : 'Groq';
    let url; let headers;
    if (local) {
      if (!c.local_url || !c.local_model) return { error: 'Local LLM is not configured. Admin: Settings → AI Assistant.' };
      url = c.local_url.replace(/\/+$/, '') + '/v1/chat/completions';
      headers = { 'Content-Type': 'application/json', Authorization: 'Bearer local' };
      payload.model = payload.model || c.local_model;
      timeoutMs = Math.max(timeoutMs, 240000);
    } else {
      const key = keyOf(c);
      if (!key) return { error: 'The AI key is not set yet. Admin: Settings → AI Assistant.' };
      url = 'https://api.groq.com/openai/v1/chat/completions';
      headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` };
      payload.model = payload.model || c.groq_model;
    }
    const attempts = local ? 1 : 4;
    let retriedToolFail = false;
    for (let i = 1; i <= attempts; i++) {
      let res;
      try {
        res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(timeoutMs) });
      } catch (e) {
        return { error: `${label} request failed: ${e.name === 'TimeoutError' ? 'timed out' : e.message}` };
      }
      const text = await res.text();
      let data = null; try { data = JSON.parse(text); } catch { /* not json */ }
      const msg = data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || text.slice(0, 300);

      if (res.status === 429 && i < attempts) {
        let wait = 5; const m = /try again in\s+([0-9.]+)\s*(ms|s|m)/i.exec(msg);
        if (m) { wait = parseFloat(m[1]); if (m[2] === 'ms') wait /= 1000; if (m[2] === 'm') wait *= 60; }
        await sleep(Math.min(12, Math.max(1, wait) + 1) * 1000);
        continue;
      }
      // models sometimes emit a malformed tool call; one cold retry usually fixes it
      if (res.status === 400 && /failed_generation|failed to call a function/i.test(text) && !retriedToolFail) {
        retriedToolFail = true; payload.temperature = 0; i--; continue;
      }
      if (!res.ok) {
        if (res.status === 429) return { error: 'The AI is busy right now (rate limit). Wait a few seconds and try again.' };
        return { error: `${label} error (${res.status}): ${msg}` };
      }
      return data;
    }
    return { error: 'The AI did not respond. Please try again.' };
  }

  /* ---------- input hygiene: only forward what the chat needs ---------- */
  const cleanMessages = (messages) => messages.slice(-60).map((m) => {
    if (!m || !['system', 'user', 'assistant', 'tool'].includes(m.role)) return null;
    const o = { role: m.role, content: typeof m.content === 'string' ? m.content : null };
    if (m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length) {
      o.tool_calls = m.tool_calls.map((t) => ({
        id: String(t.id), type: 'function',
        function: { name: String(t.function?.name || ''), arguments: typeof t.function?.arguments === 'string' ? t.function.arguments : JSON.stringify(t.function?.arguments || {}) },
      }));
    }
    if (m.role === 'tool') { o.tool_call_id = String(m.tool_call_id || ''); if (m.name) o.name = String(m.name); o.content = String(m.content ?? ''); }
    return o;
  }).filter(Boolean);

  const cleanTools = (tools) => (Array.isArray(tools) ? tools : []).slice(0, 40)
    .filter((t) => t?.type === 'function' && t.function?.name)
    .map((t) => ({ type: 'function', function: { name: String(t.function.name), description: String(t.function.description || '').slice(0, 600), parameters: t.function.parameters && typeof t.function.parameters === 'object' ? t.function.parameters : { type: 'object', properties: {} } } }));

  /* ---------- product extraction (photo / bill / price list / csv) ---------- */
  const EXTRACT_PROMPT =
    'You extract product data for an inventory app from the content below (a photo, bill, price list, or spreadsheet/CSV/text).\n'
    + 'Return ONLY valid JSON, no explanation: {"products":[{"product_name":string,"category_name":string|null,"unit":string|null,"purchase_price":number|null,"selling_price":number|null,"stock_quantity":number|null,"min_stock_level":number|null}]}\n'
    + 'Rules: use null for anything not clearly present - NEVER invent values. Prices are plain numbers without currency symbols. '
    + 'Map headers: MRP/rate/price/sale price -> selling_price; cost/buy/purchase rate -> purchase_price; qty/stock/quantity -> stock_quantity; unit/uom/pcs/mt/kg -> unit. '
    + 'If only one price exists, put it in selling_price. If the image is a photo of a single product, return that one product using its visible name. '
    + 'Ignore totals, headers, addresses, GST and page numbers. Return at most 80 products.';

  const toNum = (v) => { if (v === null || v === undefined || v === '') return null; const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : null; };
  function parseProducts(txt) {
    txt = String(txt || '').replace(/```(?:json)?/gi, '').trim();
    let arr = null;
    const a = txt.indexOf('{'); const b = txt.lastIndexOf('}');
    if (a >= 0 && b > a) { try { arr = JSON.parse(txt.slice(a, b + 1)); } catch { /* try next */ } }
    if (!arr) { const s = txt.indexOf('['); const e = txt.lastIndexOf(']'); if (s >= 0 && e > s) { try { arr = JSON.parse(txt.slice(s, e + 1)); } catch { /* try next */ } } }
    if (!arr && a >= 0) { const cut = txt.lastIndexOf('},'); if (cut > a) { try { arr = JSON.parse(txt.slice(a, cut + 1) + ']}'); } catch { /* give up */ } } }
    const list = Array.isArray(arr) ? arr : arr?.products;
    if (!Array.isArray(list)) return [];
    const s = (v) => { const t = String(v ?? '').trim(); return t || null; };
    return list.filter((p) => p && typeof p === 'object').map((p) => ({
      product_name: String(p.product_name || p.name || '').trim().slice(0, 200), category_name: s(p.category_name), unit: s(p.unit),
      purchase_price: toNum(p.purchase_price), selling_price: toNum(p.selling_price), stock_quantity: toNum(p.stock_quantity), min_stock_level: toNum(p.min_stock_level),
    })).filter((p) => p.product_name);
  }

  /* ---------- routes ---------- */
  const router = express.Router();
  router.use(express.json({ limit: '12mb' }));   // photos are sent as base64, so this must be larger than the default
  if (auth) router.use(auth);

  router.get('/status', (req, res) => { const c = load(); res.json({ ready: isReady(c), provider: c.provider, admin: isAdmin(req) }); });

  router.get('/config', (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Admins only' });
    const c = load(); const k = keyOf(c);
    res.json({ provider: c.provider, groq_model: c.groq_model, vision_model: c.vision_model, local_url: c.local_url, local_model: c.local_model, has_key: !!k, key_hint: k ? '••••••••' + k.slice(-4) : '', key_from_env: !!process.env.GROQ_API_KEY, ready: isReady(c) });
  });

  router.put('/config', (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Admins only' });
    const b = req.body || {}; const c = load();
    if (['groq', 'local'].includes(b.provider)) c.provider = b.provider;
    if (typeof b.groq_api_key === 'string' && b.groq_api_key.trim()) c.groq_api_key = b.groq_api_key.trim();   // blank = keep the saved key
    for (const k of ['groq_model', 'vision_model', 'local_url', 'local_model']) if (typeof b[k] === 'string' && b[k].trim()) c[k] = b[k].trim();
    save(c);
    res.json({ ok: true, ready: isReady(c) });
  });

  router.post('/test', async (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Admins only' });
    const c = load(); const t0 = Date.now();
    const out = await complete(c, { messages: [{ role: 'user', content: 'Reply with the single word OK.' }], max_tokens: 60, temperature: 0 }, 60000);
    if (out.error) return res.status(502).json({ error: out.error });
    res.json({ ok: true, model: out.model, ms: Date.now() - t0, reply: out.choices?.[0]?.message?.content || '' });
  });

  router.post('/chat', async (req, res) => {
    const c = load();
    if (!isReady(c)) return res.status(503).json({ error: 'The AI is not set up yet. Ask the admin to open Settings → AI Assistant.' });
    const { messages, tools } = req.body || {};
    if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'messages required' });
    const clean = cleanMessages(messages); const t = cleanTools(tools);
    const payload = { messages: clean, temperature: 0.3, max_tokens: c.provider === 'local' ? 1200 : 2000 };
    if (t.length) { payload.tools = t; payload.tool_choice = 'auto'; }
    const out = await complete(c, payload);
    if (out.error) return res.status(502).json({ error: out.error });       // 502 on purpose: a 401 here would log the user out
    const message = out.choices?.[0]?.message;
    if (!message) return res.status(502).json({ error: 'Empty response from the AI' });
    res.json({ message: { role: 'assistant', content: message.content ?? null, tool_calls: message.tool_calls || undefined }, usage: out.usage });
  });

  router.post('/extract', async (req, res) => {
    const c = load();
    if (!isReady(c)) return res.status(503).json({ error: 'The AI is not set up yet.' });
    const { kind, data, content } = req.body || {};
    const rows = []; const errors = [];
    if (kind === 'image') {
      if (typeof data !== 'string' || !data.startsWith('data:image/') || data.length > 8e6) return res.status(400).json({ error: 'Not a valid image, or too large' });
      const model = c.provider === 'local' ? c.local_model : c.vision_model;
      const noThink = c.provider !== 'local' && model.startsWith('qwen/') ? { reasoning_effort: 'none' } : {};   // keep reasoning text out of the JSON
      const out = await complete(c, { model, ...noThink, temperature: 0, max_tokens: 4000, messages: [{ role: 'user', content: [{ type: 'text', text: EXTRACT_PROMPT }, { type: 'image_url', image_url: { url: data } }] }] }, 150000);
      if (out.error) errors.push(out.error); else rows.push(...parseProducts(out.choices?.[0]?.message?.content));
    } else {
      const text = String(content || '').slice(0, 60000).trim();
      if (!text) return res.status(400).json({ error: 'File is empty' });
      const chunks = []; let cur = '';
      for (const line of text.split(/\r?\n/)) { if (cur.length + line.length > 10000 && cur) { chunks.push(cur); cur = ''; } cur += line + '\n'; }
      if (cur.trim()) chunks.push(cur);
      for (const ch of chunks.slice(0, 6)) {
        const out = await complete(c, { temperature: 0, max_tokens: 4000, messages: [{ role: 'user', content: `${EXTRACT_PROMPT}\n\nFILE CONTENT:\n${ch}` }] }, 150000);
        if (out.error) { errors.push(out.error); break; }
        rows.push(...parseProducts(out.choices?.[0]?.message?.content));
      }
    }
    const seen = new Set();
    const unique = rows.filter((r) => { const k = r.product_name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 200);
    res.json({ rows: unique, errors });
  });

  return router;
}