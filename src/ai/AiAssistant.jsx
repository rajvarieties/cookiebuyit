import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, Modal, Icon, btnPrimary, btnGhost } from '../ui.jsx';
import Receipt from '../Receipt.jsx';
import { getTool, toolSchemas, invalidate, ALWAYS_ASK } from './tools.js';

/* ---------------------------------------------------------------- tiny inline icons (no dependency on your Icon set) */
const PATHS = {
  sparkle: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z',
  send: 'M22 2L11 13 M22 2l-7 20-4-9-9-4 20-7z',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z M19 10v2a7 7 0 0 1-14 0v-2 M12 19v3',
  clip: 'M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48',
  x: 'M18 6L6 18 M6 6l12 12',
  stop: 'M7 7h10v10H7z',
  copy: 'M9 9h11v11H9z M5 15H4V4h11v1',
  edit: 'M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  speaker: 'M11 5L6 9H2v6h4l5 4z M15.5 8.5a5 5 0 0 1 0 7 M19 5a10 10 0 0 1 0 14',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5 M12 7v5l4 2',
  trash: 'M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6',
  check: 'M20 6L9 17l-5-5',
};
const Svg = ({ name, size = 20, className = '' }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill={name === 'stop' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

export function AiButton({ onClick, className = '' }) {
  return (
    <button onClick={onClick} title="Ask AI (Ctrl+J)" aria-label="Ask AI" className={`w-9 h-9 rounded flex items-center justify-center text-blue-700 hover:bg-blue-50 ${className}`}>
      <Svg name="sparkle" size={21} />
    </button>
  );
}

/* ---------------------------------------------------------------- small helpers */
const uid = () => Math.random().toString(36).slice(2, 10);
const LANGS = [['en-IN', 'EN'], ['hi-IN', 'HI'], ['bn-IN', 'BN']];
const EXAMPLES = [
  "Show today's sales",
  'Which items are low on stock?',
  'Who owes me the most money?',
  'Add expense 500 for rent, paid by cash',
  'Bill 2 Parle-G and 1 Maggi for Rahul 9876543210, UPI',
];

const buildSystem = ({ shop, user, currency, taxRate }) => `You are "Shop AI", the assistant built into the retail-management app of ${shop}. You are talking to ${user.full_name} (role: ${user.role}). Today is ${new Date().toLocaleDateString('en-CA')}. Currency symbol: ${currency}. Tax rate on bills: ${taxRate}%.

You get things done by calling tools: billing, products and stock, customers, dues, returns, expenses and reports.

How to work
- Use tools for every fact and every action. Never invent products, prices, stock, ids, invoice numbers or totals. The system calculates them.
- To change data, just call the tool. It runs immediately, so NEVER ask for permission or "are you sure?". The app itself asks the user before deletes and mass price changes.
- Finish the whole task in one go: do every item the user asked for, then report once in a short summary. If the result says the user cancelled, say that part was not done.
- To add 2 or more products, use ONE bulk_create_products call with all of them.
- For missing product prices, do not ask in text: call the tool without them and the app shows price input boxes. Do not ask for optional details.
- If a product or customer is ambiguous, ask which one. Never guess. If another needed detail is missing (quantity, amount, phone for a new customer...), ask ONE short question.
- Several steps are fine (e.g. look something up, then bill it).
- If a tool returns an error, explain it simply and suggest the fix.
- UPI, GPay, PhonePe, Paytm all mean payment method "online".
- Reply in the user's language (English, Hindi, Bengali or Hinglish). Keep answers short. Use ${currency} for money. Use a small table only when comparing many rows.
- You cannot change Settings, staff accounts or backups. Offer to open the page instead.
- Photos/files the user attaches are read by the system and appear as [ATTACHMENT RESULT]. Call bulk_create_products straight away, unless the user only asked to look at the file.`;

const readImage = (file) => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onerror = () => reject(new Error(`Could not read ${file.name}`));
  fr.onload = () => {
    const img = new Image();
    img.onerror = () => reject(new Error(`${file.name} is not a readable image`));
    img.onload = () => {
      const s = Math.min(1, 1600 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      resolve(cv.toDataURL('image/jpeg', 0.85));
    };
    img.src = fr.result;
  };
  fr.readAsDataURL(file);
});

/* ---------------------------------------------------------------- minimal, safe markdown (bold, code, links, lists, tables) */
function inline(s, onLink) {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g).map((p, i) => {
    if (!p) return null;
    if (p.length > 4 && p.startsWith('**') && p.endsWith('**')) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.length > 2 && p.startsWith('`') && p.endsWith('`')) return <code key={i} className="px-1 rounded bg-slate-200 text-[12px]">{p.slice(1, -1)}</code>;
    const m = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p);
    if (m) {
      if (/^https?:\/\//.test(m[2])) return <a key={i} href={m[2]} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline">{m[1]}</a>;
      if (m[2].startsWith('/')) return <a key={i} href={m[2]} onClick={(e) => { e.preventDefault(); onLink(m[2]); }} className="text-blue-700 underline">{m[1]}</a>;
      return m[1];
    }
    return p;
  });
}

function Md({ text, onLink }) {
  const lines = String(text || '').split('\n'); const out = []; let i = 0;
  while (i < lines.length) {
    const ln = lines[i];
    if (/^\s*\|/.test(ln)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) { rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())); i++; }
      const body = rows.filter((r) => !r.every((c) => /^:?-{2,}:?$/.test(c)));
      const [head, ...rest] = body;
      if (head) out.push(
        <div key={out.length} className="overflow-x-auto"><table className="text-xs border-collapse w-full">
          <thead><tr>{head.map((c, k) => <th key={k} className="border border-slate-300 bg-slate-100 px-2 py-1 text-left font-semibold">{inline(c, onLink)}</th>)}</tr></thead>
          <tbody>{rest.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} className="border border-slate-300 px-2 py-1">{inline(c, onLink)}</td>)}</tr>)}</tbody>
        </table></div>
      );
    } else if (/^\s*([-*•]|\d+\.)\s+/.test(ln)) {
      const ordered = /^\s*\d+\./.test(ln); const items = [];
      while (i < lines.length && /^\s*([-*•]|\d+\.)\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*([-*•]|\d+\.)\s+/, '')); i++; }
      const L = ordered ? 'ol' : 'ul';
      out.push(<L key={out.length} className={`${ordered ? 'list-decimal' : 'list-disc'} pl-5 space-y-0.5`}>{items.map((t, k) => <li key={k}>{inline(t, onLink)}</li>)}</L>);
    } else if (!ln.trim()) { i++; } else {
      const h = /^#{1,6}\s+(.*)$/.exec(ln);
      out.push(<p key={out.length} className={h ? 'font-semibold' : ''}>{inline(h ? h[1] : ln, onLink)}</p>); i++;
    }
  }
  return <div className="space-y-1.5 break-words">{out}</div>;
}

/* ---------------------------------------------------------------- copy, read aloud, chat storage */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* e.g. opened over plain http on a phone */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  const ok = document.execCommand('copy'); ta.remove();
  return ok;
}
const plain = (s) => String(s || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^\s*\|?[\s:|-]+\|\s*$/gm, '').replace(/[*`#]/g, '').replace(/\|/g, ', ');
const speechLang = (s) => (/[ঀ-৿]/.test(s) ? 'bn-IN' : /[ऀ-ॿ]/.test(s) ? 'hi-IN' : 'en-IN');

const MAX_CHATS = 50;
const cleanMsgs = (list) => (list || []).filter((m) => m.role !== 'receipt').map((m) => (m.status === 'pending' || m.status === 'working' ? { ...m, status: m.status === 'working' ? 'unknown' : 'declined' } : m));
const titleOf = (msgs) => (msgs.find((m) => m.role === 'user')?.text || 'Chat').slice(0, 60);
function loadChats(userId) {
  try {
    const saved = JSON.parse(localStorage.getItem(`rm_ai_chats_${userId}`) || 'null');
    if (saved) return saved.map((c) => ({ ...c, msgs: cleanMsgs(c.msgs) }));
    const old = cleanMsgs(JSON.parse(localStorage.getItem(`rm_ai_chat_${userId}`) || '[]')); // the single chat from before
    return old.length ? [{ id: uid(), title: titleOf(old), updated: Date.now(), msgs: old }] : [];
  } catch { return []; }
}

function MsgButton({ icon, label, onClick, active }) {
  return (
    <button onClick={onClick} title={label} aria-label={label} className={`w-7 h-7 rounded flex items-center justify-center hover:bg-slate-200 ${active ? 'text-blue-700' : 'text-slate-500'}`}>
      <Svg name={icon} size={14} />
    </button>
  );
}

/* ---------------------------------------------------------------- input boxes for missing prices */
function PriceCard({ m, onDecide, money }) {
  const [vals, setVals] = useState({});
  const set = (name, k) => (e) => setVals({ ...vals, [name]: { ...vals[name], [k]: e.target.value } });
  const filled = {};
  for (const it of m.items) {
    const v = vals[it.name.toLowerCase()];
    if (Number(v?.selling_price) > 0) filled[it.name.toLowerCase()] = v;
  }
  const count = Object.keys(filled).length;
  const box = 'w-full px-2 py-1 rounded border border-slate-300 text-sm bg-white';
  if (m.status !== 'pending') return <p className="text-[11px] pl-1 text-slate-500">{m.status === 'done' ? `✓ Prices entered (${m.count} of ${m.items.length})` : 'Price entry cancelled'}</p>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (count) onDecide(m.id, filled); }} className="rounded border-2 border-blue-300 bg-blue-50 p-3 text-sm">
      <p className="font-semibold text-slate-800">Enter the price{m.items.length > 1 ? 's' : ''}</p>
      {m.items.length > 1 && <p className="text-xs text-slate-500">Items left blank are not added.</p>}
      <div className="mt-2 space-y-2 max-h-64 overflow-y-auto">
        {m.items.map((it) => {
          const key = it.name.toLowerCase();
          return (
            <div key={key}>
              <p className="text-slate-700">{it.name}</p>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min="0" step="any" inputMode="decimal" aria-label={`Selling price of ${it.name}`} placeholder={`Selling price ${money}`} value={vals[key]?.selling_price || ''} onChange={set(key, 'selling_price')} className={box} />
                <input type="number" min="0" step="any" inputMode="decimal" aria-label={`Purchase price of ${it.name}`} placeholder={it.purchase_price ? `Cost ${it.purchase_price}` : 'Cost (optional)'} value={vals[key]?.purchase_price || ''} onChange={set(key, 'purchase_price')} className={box} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex gap-2 mt-3">
        <button type="submit" disabled={!count} className={`${btnPrimary} flex-1`}><Icon name="check" /> Add</button>
        <button type="button" onClick={() => onDecide(m.id, null)} className={btnGhost}>Cancel</button>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------- summary of each data change (with Confirm for the risky ones) */
function ConfirmCard({ m, onDecide }) {
  const pending = m.status === 'pending';
  const tone = m.danger ? 'border-red-300 bg-red-50' : 'border-blue-300 bg-blue-50';
  return (
    <div className={`rounded border-2 ${pending ? tone : 'border-slate-200 bg-white'} p-3 text-sm`}>
      <p className={`font-semibold ${m.danger && pending ? 'text-red-800' : 'text-slate-800'}`}>{m.title}</p>
      <ul className="mt-1.5 space-y-0.5 text-slate-700">{m.lines.map((l, k) => <li key={k} className={/^(TOTAL|Warning)/.test(l) ? 'font-semibold' : ''}>{l}</li>)}</ul>
      {pending ? (
        <div className="flex gap-2 mt-3">
          <button onClick={() => onDecide(m.id, true)} className={`${btnPrimary} flex-1 ${m.danger ? '!bg-red-600 !border-red-600' : ''}`}><Icon name="check" /> Confirm</button>
          <button onClick={() => onDecide(m.id, false)} className={btnGhost}>Cancel</button>
        </div>
      ) : (
        <p className={`mt-2 text-xs font-medium ${m.status === 'done' ? 'text-green-700' : m.status === 'failed' ? 'text-red-600' : 'text-slate-500'}`}>
          {m.status === 'done' ? '✓ Done' : m.status === 'working' ? 'Working…' : m.status === 'unknown' ? 'Interrupted, check whether it was saved' : m.status === 'failed' ? `✕ Failed${m.error ? ': ' + m.error : ''}` : 'Cancelled, nothing changed'}
        </p>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- the assistant */
export default function AiAssistant({ open, onClose, onChanged }) {
  const { user, settings, money, toast, reloadAlerts } = useApp();
  const navigate = useNavigate();
  const storeKey = `rm_ai_chats_${user.id}`;

  const [chats, setChats] = useState(() => loadChats(user.id));
  const [chatId, setChatId] = useState(() => chats[0]?.id || uid());
  const [msgs, setMsgs] = useState(() => chats[0]?.msgs || []);
  const [showHistory, setShowHistory] = useState(false);
  const [copied, setCopied] = useState(null);
  const [speaking, setSpeaking] = useState(null);
  const [input, setInput] = useState('');
  const [atts, setAtts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState('');
  const [status, setStatus] = useState(null);
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState(() => localStorage.getItem('rm_ai_lang') || 'en-IN');
  const [viewSale, setViewSale] = useState(null);

  const msgsRef = useRef(msgs); msgsRef.current = msgs;
  const resolvers = useRef({});
  const stopRef = useRef(false);
  const pendingRef = useRef(null);          // products read from an attached photo/file, waiting for bulk_create_products
  const recRef = useRef(null);
  const endRef = useRef(null);
  const taRef = useRef(null);
  const fileRef = useRef(null);

  const add = (m) => { const x = { id: uid(), ...m }; msgsRef.current = [...msgsRef.current, x]; setMsgs(msgsRef.current); return x.id; };
  const patch = (id, p) => { msgsRef.current = msgsRef.current.map((m) => (m.id === id ? { ...m, ...p } : m)); setMsgs(msgsRef.current); };

  useEffect(() => { // save the open chat into the history (receipts are not stored)
    if (!msgs.length) return;
    const keep = msgs.filter((m) => m.role !== 'receipt').slice(-60);
    setChats((list) => {
      const old = list.find((c) => c.id === chatId);
      if (old && JSON.stringify(old.msgs) === JSON.stringify(keep)) return list; // only opened, not changed
      return [{ id: chatId, title: titleOf(keep), updated: Date.now(), msgs: keep }, ...list.filter((c) => c.id !== chatId)].slice(0, MAX_CHATS);
    });
  }, [msgs, chatId]);

  useEffect(() => {
    try { localStorage.setItem(storeKey, JSON.stringify(chats)); localStorage.removeItem(`rm_ai_chat_${user.id}`); } catch { /* storage full or blocked */ }
  }, [chats, storeKey, user.id]);

  const stopSpeaking = () => { window.speechSynthesis?.cancel(); setSpeaking(null); };
  useEffect(() => { if (!open) stopSpeaking(); }, [open]);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  useEffect(() => {
    if (!open) return;
    api.get('/ai/status').then(setStatus).catch(() => setStatus({ ready: false }));
    setTimeout(() => taRef.current?.focus(), 60);
  }, [open]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [msgs, busy, activity, open]);

  const tctx = {
    money, settings, user, pending: pendingRef,
    navigate: (p) => { navigate(p); if (window.innerWidth < 768) onClose(); },
  };
  const afterWrite = () => { invalidate(); reloadAlerts(); onChanged?.(); };

  /* wait until the user answers a card */
  const waitFor = async (id) => {
    const answer = await new Promise((res) => { resolvers.current[id] = res; });
    delete resolvers.current[id];
    return answer;
  };

  /* ----- run one tool call the model asked for ----- */
  const execTool = async (tc) => {
    const name = tc.function?.name; const tool = getTool(name);
    if (!tool) return { error: `Unknown tool ${name}` };
    let args = {};
    try { args = JSON.parse(tc.function?.arguments || '{}') || {}; } catch { return { error: 'The tool arguments were not valid JSON. Call the tool again.' }; }
    setActivity(tool.label);
    try {
      if (!tool.write) return await tool.run(args, tctx);

      let prep = tool.prepare ? await tool.prepare(args, tctx) : null;
      if (tool.confirm === false) { const out = await tool.run(args, tctx, prep); afterWrite(); return out; }

      if (prep?.needPrices) { // ask for the missing prices with input boxes, then carry on
        const pid = add({ role: 'prices', items: prep.needPrices, status: 'pending' });
        setActivity('Waiting for the price…');
        const prices = await waitFor(pid);
        if (!prices) { patch(pid, { status: 'declined' }); return { cancelled: true, message: 'The user did not enter the price. Nothing was added.' }; }
        patch(pid, { status: 'done', count: Object.keys(prices).length });
        args = tool.applyPrices(args, tctx, prices);
        setActivity(tool.label);
        prep = await tool.prepare(args, tctx);
      }
      if (!prep) throw new Error('This action has no preview.');
      if (stopRef.current) return { cancelled: true, message: 'Stopped by the user.' };

      const ask = ALWAYS_ASK.has(name);
      const id = add({ role: 'confirm', title: prep.title, lines: prep.lines, danger: !!prep.danger, status: ask ? 'pending' : 'working' });
      if (ask) {
        setActivity('Waiting for your confirmation…');
        if (!(await waitFor(id))) { patch(id, { status: 'declined' }); return { cancelled: true, message: 'The user declined. Nothing was changed.' }; }
        patch(id, { status: 'working' }); setActivity(tool.label);
      }
      try {
        const out = await tool.run(args, tctx, prep);
        patch(id, { status: out?.success === false ? 'failed' : 'done', error: out?.error });
        afterWrite();
        return out;
      } catch (e) { patch(id, { status: 'failed', error: e.message }); throw e; }
    } catch (e) { return { error: e.message || 'Tool failed' }; }
  };

  const decide = (id, yes) => resolvers.current[id]?.(yes);
  const stop = () => { stopRef.current = true; Object.values(resolvers.current).forEach((r) => r(false)); };

  /* ----- photo / csv / text -> product rows ----- */
  const readAttachments = async (files) => {
    const rows = []; const errors = [];
    for (const f of files) {
      try {
        const r = await api.post('/ai/extract', f.kind === 'image' ? { kind: 'image', data: f.data } : { kind: 'text', content: f.content });
        rows.push(...(r.rows || [])); (r.errors || []).forEach((e) => errors.push(`${f.name}: ${e}`));
      } catch (e) { errors.push(`${f.name}: ${e.message}`); }
    }
    const names = files.map((f) => f.name).join(', ');
    if (!rows.length) return `\n\n[ATTACHMENT RESULT] Files: ${names}. No products could be read.${errors.length ? ' Problems: ' + errors.join('; ') : ''} Tell the user and ask for a clearer photo or file.`;
    pendingRef.current = rows;
    const f = (v) => (v === null || v === undefined || v === '' ? '-' : v);
    const preview = rows.slice(0, 40).map((r, i) => `${i + 1}. ${r.product_name} | cat:${f(r.category_name)} | unit:${f(r.unit)} | cost:${f(r.purchase_price)} | price:${f(r.selling_price)} | qty:${f(r.stock_quantity)}`).join('\n');
    const miss = (k) => rows.filter((r) => !r[k]).length;
    return `\n\n[ATTACHMENT RESULT] Files: ${names}. Extracted ${rows.length} product(s), held as a pending import (bulk_create_products uses it automatically when called without products[]).\nPreview${rows.length > 40 ? ' (first 40)' : ''}:\n${preview}\nRows missing -> unit: ${miss('unit')}, purchase price: ${miss('purchase_price')}, selling price: ${miss('selling_price')}.${errors.length ? '\nProblems: ' + errors.join('; ') : ''}`;
  };

  /* ----- the agent loop: ask the model, run its tools, repeat ----- */
  const loop = async (prior, content) => {
    const local = status?.provider === 'local';
    const apiMsgs = [
      { role: 'system', content: buildSystem({ shop: settings.shop_name, user, currency: settings.currency || '₹', taxRate: settings.tax_rate || 0 }) },
      ...prior.map((m) => ({ role: m.role, content: m.text.slice(0, 1500) })),
      { role: 'user', content },
    ];
    const hint = content + ' ' + prior.slice(-3).map((m) => m.text).join(' ');
    const tools = toolSchemas(hint, local);

    const done = new Set(); // changes already made for this request, so a confused model cannot repeat one
    for (let step = 0; step < 20; step++) {
      if (stopRef.current) return;
      setActivity('Thinking…');
      const r = await api.post('/ai/chat', { messages: apiMsgs, tools });
      if (stopRef.current) return;
      const m = r.message || {};
      const calls = (Array.isArray(m.tool_calls) ? m.tool_calls : []).map((tc) => ({ ...tc, id: tc.id || 'call_' + uid() }));
      apiMsgs.push({ role: 'assistant', content: m.content || null, tool_calls: calls.length ? calls : undefined });

      if (!calls.length) { add({ role: 'assistant', text: (m.content || '').trim() || 'Done.' }); return; }

      for (const tc of calls) {
        if (stopRef.current) return;
        const tool = getTool(tc.function?.name);
        const sig = `${tc.function?.name}:${tc.function?.arguments}`;
        const out = tool?.write && done.has(sig) ? { error: 'This exact change was already made for this request. Do not repeat it.' } : await execTool(tc);
        if (tool?.write && !out?.error && !out?.cancelled) done.add(sig);
        const { _receipt, _link, ...forModel } = out || {};
        if (!(tool?.write && tool.confirm !== false)) add({ role: 'step', text: (tool?.label || 'Working…').replace('…', ''), error: !!out?.error });
        if (_receipt) add({ role: 'receipt', sale: _receipt });
        if (_link) add({ role: 'action', label: 'Send on WhatsApp', href: _link });
        let s = JSON.stringify(forModel); if (s.length > 3500) s = s.slice(0, 3500) + '…[truncated]';
        apiMsgs.push({ role: 'tool', tool_call_id: tc.id, name: tc.function?.name, content: s });
      }
    }
    add({ role: 'assistant', text: 'I stopped after too many steps. Please try a simpler request.' });
  };

  const send = async (override) => {
    const raw = String(override ?? input).trim();
    if (busy || atts.some((a) => a.loading) || (!raw && !atts.length)) return;
    const files = atts; setInput(''); setAtts([]);
    if (taRef.current) taRef.current.style.height = 'auto';
    const prior = msgsRef.current.filter((m) => (m.role === 'user' || m.role === 'assistant') && m.text && !m.error).slice(-12);
    const shown = raw || 'Add the products from the attached file.';
    add({ role: 'user', text: shown, files: files.map((f) => f.name) });
    setBusy(true); stopRef.current = false;
    try {
      let content = shown;
      if (files.length) { setActivity('Reading attachment…'); content += await readAttachments(files); }
      await loop(prior, content);
    } catch (e) { add({ role: 'assistant', text: e.message || 'Something went wrong.', error: true }); }
    finally { setBusy(false); setActivity(''); }
  };

  const showChat = (id, list) => {
    stopSpeaking();
    msgsRef.current = list; setMsgs(list); setChatId(id); pendingRef.current = null; setAtts([]); setInput(''); setShowHistory(false);
  };
  const newChat = () => showChat(uid(), []);
  const deleteChat = (c) => {
    if (!window.confirm(`Delete the chat "${c.title}"?`)) return;
    setChats((list) => list.filter((x) => x.id !== c.id));
    if (c.id === chatId) { msgsRef.current = []; setMsgs([]); setChatId(uid()); pendingRef.current = null; }
  };
  const deleteAll = () => {
    if (!window.confirm('Delete all chat history?')) return;
    setChats([]); newChat();
  };

  /* ----- copy / edit / read aloud ----- */
  const copy = async (m) => {
    if (!(await copyText(m.text))) return toast('Could not copy', 'err');
    setCopied(m.id); setTimeout(() => setCopied(null), 1500);
  };
  const edit = (m) => { // puts the message back in the box; sending it is a new message
    setInput(m.text);
    setTimeout(() => {
      const ta = taRef.current; if (!ta) return;
      ta.focus(); ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
    }, 0);
  };
  const readAloud = (m) => {
    if (!window.speechSynthesis) return toast('Read aloud is not supported in this browser', 'err');
    const same = speaking === m.id;
    stopSpeaking();
    if (same) return;
    const u = new SpeechSynthesisUtterance(plain(m.text));
    u.lang = speechLang(m.text);
    u.onend = u.onerror = () => setSpeaking((cur) => (cur === m.id ? null : cur));
    setSpeaking(m.id); window.speechSynthesis.speak(u);
  };

  /* ----- attachments ----- */
  const onFiles = async (e) => {
    const list = Array.from(e.target.files || []); e.target.value = '';
    for (const f of list.slice(0, 5 - atts.length)) {
      const tmp = uid(); const isImg = f.type.startsWith('image/');
      setAtts((a) => [...a, { id: tmp, name: f.name, loading: true }]);
      try {
        if (!isImg && f.size > 1_000_000) throw new Error(`${f.name} is too large (max 1 MB)`);
        const item = isImg ? { kind: 'image', data: await readImage(f) } : { kind: 'text', content: (await f.text()).slice(0, 60000) };
        setAtts((a) => a.map((x) => (x.id === tmp ? { id: tmp, name: f.name, ...item } : x)));
      } catch (err) { setAtts((a) => a.filter((x) => x.id !== tmp)); toast(err.message, 'err'); }
    }
  };

  /* ----- voice ----- */
  const toggleMic = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return toast('Voice input is not supported in this browser (try Chrome)', 'err');
    if (listening) { recRef.current?.stop(); return; }
    const rec = new SR(); rec.lang = lang; rec.interimResults = true; rec.continuous = false;
    const base = input ? input + ' ' : '';
    rec.onresult = (e) => setInput(base + Array.from(e.results).map((r) => r[0].transcript).join(''));
    rec.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') toast('Microphone problem: ' + e.error, 'err'); };
    rec.onend = () => setListening(false);
    recRef.current = rec; setListening(true); rec.start();
  };
  const cycleLang = () => { const next = LANGS[(LANGS.findIndex(([c]) => c === lang) + 1) % LANGS.length][0]; setLang(next); localStorage.setItem('rm_ai_lang', next); };

  const onLink = (href) => { navigate(href); if (window.innerWidth < 768) onClose(); };
  const ready = status?.ready;
  const canSend = !busy && !atts.some((a) => a.loading) && (input.trim() || atts.length);

  return (
    <>
      <div role="dialog" aria-label="Shop AI assistant" onKeyDown={(e) => e.key === 'Escape' && onClose()}
        className={`fixed z-[60] inset-0 md:inset-auto md:top-11 md:bottom-7 md:right-0 md:w-[26rem] bg-white md:border-l md:border-slate-300 md:shadow-2xl flex-col h-[100dvh] md:h-auto ${open && !viewSale ? 'flex' : 'hidden'}`}>

        {/* header */}
        <div className="h-12 shrink-0 px-3 flex items-center gap-2 border-b border-slate-300 bg-slate-50">
          <Svg name="sparkle" size={20} className="text-blue-700" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="font-semibold text-slate-800 text-sm">Shop AI</p>
            <p className="text-[11px] text-slate-500">{status?.provider === 'local' ? 'Local model' : 'Cloud model'} · asks before deleting</p>
          </div>
          <button onClick={() => setShowHistory((v) => !v)} disabled={busy} title="Chat history" aria-label="Chat history" className={`w-8 h-8 rounded hover:bg-slate-200 flex items-center justify-center disabled:opacity-40 ${showHistory ? 'bg-slate-200 text-blue-700' : 'text-slate-600'}`}><Svg name="history" size={18} /></button>
          {(!!msgs.length || showHistory) && <button onClick={newChat} disabled={busy} className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium disabled:opacity-40">New chat</button>}
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded hover:bg-slate-200 flex items-center justify-center text-slate-600"><Svg name="x" size={18} /></button>
        </div>

        {showHistory && (
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1.5 bg-slate-50 text-sm">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-slate-800">Chat history</p>
              {!!chats.length && <button onClick={deleteAll} className="text-xs font-medium text-red-600">Delete all</button>}
            </div>
            {!chats.length && <p className="text-xs text-slate-500">No saved chats yet.</p>}
            {chats.map((c) => (
              <div key={c.id} className={`flex items-center gap-1 rounded border bg-white ${c.id === chatId ? 'border-blue-500' : 'border-slate-300'}`}>
                <button onClick={() => showChat(c.id, c.msgs)} className="flex-1 min-w-0 text-left px-3 py-2">
                  <span className="block truncate text-slate-800">{c.title}</span>
                  <span className="block text-[11px] text-slate-500">{new Date(c.updated).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                </button>
                <button onClick={() => deleteChat(c)} title="Delete chat" aria-label={`Delete chat ${c.title}`} className="w-9 h-9 shrink-0 flex items-center justify-center text-slate-500 hover:text-red-600"><Svg name="trash" size={16} /></button>
              </div>
            ))}
          </div>
        )}

        {/* messages */}
        <div className={`flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 bg-slate-50 text-sm ${showHistory ? 'hidden' : ''}`}>
          {status && !ready && (
            <div className="rounded border border-orange-300 bg-orange-50 p-3 text-orange-900">
              <p className="font-semibold">The AI is not set up yet</p>
              <p className="text-xs mt-1">{user.role === 'admin' ? 'Add a Groq API key (or a local model) in Settings → AI Assistant. If you just installed the AI files, restart the server.' : 'Ask the admin to set it up in Settings → AI Assistant.'}</p>
              {user.role === 'admin' && <button onClick={() => { navigate('/settings?tab=ai'); onClose(); }} className={`${btnPrimary} mt-2`}>Open AI settings</button>}
            </div>
          )}

          {!msgs.length && (
            <div className="pt-2">
              <p className="text-slate-700 font-medium">What should I do?</p>
              <p className="text-xs text-slate-500 mt-0.5">Type or speak a command: billing, stock, dues, expenses, returns, reports. You can also attach a photo or CSV of products.</p>
              <div className="mt-3 flex flex-col gap-1.5">
                {EXAMPLES.map((e) => <button key={e} disabled={!ready} onClick={() => send(e)} className="text-left px-3 py-2 rounded border border-slate-300 bg-white hover:bg-blue-50 text-slate-700 disabled:opacity-50">{e}</button>)}
              </div>
            </div>
          )}

          {msgs.map((m) => {
            if (m.role === 'user') return (
              <div key={m.id} className="flex flex-col items-end">
                <div className="max-w-[88%] rounded-lg bg-blue-700 text-white px-3 py-2 whitespace-pre-wrap break-words">
                  {m.text}{!!m.files?.length && <p className="text-[11px] opacity-80 mt-1">📎 {m.files.join(', ')}</p>}
                </div>
                <div className="flex gap-0.5 mt-0.5">
                  <MsgButton icon={copied === m.id ? 'check' : 'copy'} label="Copy" onClick={() => copy(m)} />
                  <MsgButton icon="edit" label="Edit" onClick={() => edit(m)} />
                </div>
              </div>
            );
            if (m.role === 'assistant') return (
              <div key={m.id} className="flex flex-col items-start">
                <div className={`max-w-[94%] rounded-lg border px-3 py-2 ${m.error ? 'bg-red-50 border-red-200 text-red-700' : 'bg-white border-slate-300 text-slate-800'}`}><Md text={m.text} onLink={onLink} /></div>
                <div className="flex gap-0.5 mt-0.5">
                  <MsgButton icon={copied === m.id ? 'check' : 'copy'} label="Copy" onClick={() => copy(m)} />
                  <MsgButton icon={speaking === m.id ? 'stop' : 'speaker'} label={speaking === m.id ? 'Stop reading' : 'Read aloud'} active={speaking === m.id} onClick={() => readAloud(m)} />
                </div>
              </div>
            );
            if (m.role === 'step') return <p key={m.id} className={`text-[11px] pl-1 ${m.error ? 'text-red-500' : 'text-slate-500'}`}>{m.error ? '✕' : '✓'} {m.text}</p>;
            if (m.role === 'prices') return <PriceCard key={m.id} m={m} onDecide={decide} money={settings.currency || '₹'} />;
            if (m.role === 'confirm') return <ConfirmCard key={m.id} m={m} onDecide={decide} />;
            if (m.role === 'receipt') return <button key={m.id} onClick={() => setViewSale(m.sale)} className={`${btnGhost} w-full`}>View / print receipt · {m.sale.invoice_no}</button>;
            if (m.role === 'action') return <a key={m.id} href={m.href} target="_blank" rel="noopener noreferrer" className={`${btnPrimary} w-full no-underline`}>{m.label}</a>;
            return null;
          })}

          {busy && (
            <div className="flex items-center gap-2 text-xs text-slate-500 pl-1"><Icon name="spinner" className="text-base" />{activity || 'Working…'}</div>
          )}
          <div ref={endRef} />
        </div>

        {/* composer */}
        <div hidden={showHistory} className="shrink-0 border-t border-slate-300 bg-white p-2.5 safe-bottom">
          {!!atts.length && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {atts.map((a) => (
                <span key={a.id} className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full border border-slate-300 bg-slate-50 text-xs text-slate-700">
                  {a.loading ? 'Reading…' : a.name.length > 22 ? a.name.slice(0, 20) + '…' : a.name}
                  <button onClick={() => setAtts((x) => x.filter((y) => y.id !== a.id))} aria-label="Remove" className="w-4 h-4 flex items-center justify-center text-slate-500 hover:text-red-600"><Svg name="x" size={12} /></button>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-end gap-1.5">
            <input ref={fileRef} type="file" multiple accept="image/*,.csv,.tsv,.txt,.json" className="hidden" onChange={onFiles} />
            <button onClick={() => fileRef.current.click()} disabled={busy || !ready || atts.length >= 5} title="Attach a photo or CSV of products" aria-label="Attach" className="w-10 h-10 shrink-0 rounded border border-slate-300 text-slate-600 hover:bg-slate-50 disabled:opacity-40 flex items-center justify-center"><Svg name="clip" /></button>
            <textarea ref={taRef} rows={1} value={input} disabled={!ready}
              onChange={(e) => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px'; }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              placeholder={ready ? (listening ? 'Listening…' : 'Type a command…') : 'AI is not set up'}
              className="flex-1 min-w-0 px-2.5 py-2 rounded border border-slate-300 text-sm resize-none focus:outline-none focus:border-blue-600 disabled:bg-slate-100" />
            <button onClick={cycleLang} title="Voice language" className="h-10 w-8 shrink-0 text-[11px] font-semibold text-slate-500 hover:text-slate-800">{LANGS.find(([c]) => c === lang)?.[1]}</button>
            <button onClick={toggleMic} disabled={!ready} title="Speak" aria-label="Speak" className={`w-10 h-10 shrink-0 rounded border flex items-center justify-center disabled:opacity-40 ${listening ? 'bg-red-600 border-red-600 text-white animate-pulse' : 'border-slate-300 text-slate-600 hover:bg-slate-50'}`}><Svg name="mic" /></button>
            {busy
              ? <button onClick={stop} title="Stop" aria-label="Stop" className="w-10 h-10 shrink-0 rounded bg-slate-700 text-white flex items-center justify-center"><Svg name="stop" /></button>
              : <button onClick={() => send()} disabled={!canSend} title="Send" aria-label="Send" className="w-10 h-10 shrink-0 rounded bg-blue-700 text-white disabled:opacity-40 flex items-center justify-center"><Svg name="send" /></button>}
          </div>
        </div>
      </div>

      {viewSale && (
        <div className="relative z-[90]">
          <Modal title={viewSale.invoice_no} onClose={() => setViewSale(null)}><Receipt sale={viewSale} /></Modal>
        </div>
      )}
    </>
  );
}