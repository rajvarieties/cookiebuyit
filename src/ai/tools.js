// AI tools: every tool talks to your EXISTING /api endpoints through api.js,
// so permissions, validation and stock rules stay exactly the same as the normal screens.
//
//   read tools   -> run immediately
//   write tools  -> prepare() builds a summary, then run() executes at once.
//                   Only the tools in ALWAYS_ASK wait for the user to tap Confirm.
//   needPrices   -> prepare() can ask for missing prices; the chat shows input boxes
import { api } from '../api.js';

/* Actions that are hard to undo still ask first. Add or remove tool names here. */
export const ALWAYS_ASK = new Set(['delete_product', 'delete_customer', 'delete_expense', 'bulk_price_update']);

/* ------------------------------------------------------------------ helpers */
const lc = (s) => String(s ?? '').trim().toLowerCase();
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const has = (v) => v !== undefined && v !== null && v !== '';
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const digits = (s) => String(s ?? '').replace(/\D/g, '');
const tail10 = (s) => digits(s).slice(-10);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const today = () => new Date().toLocaleDateString('en-CA');
const monthStart = () => today().slice(0, 8) + '01';
const tokens = (s) => lc(s).split(/\s+/).filter(Boolean);
const hits = (hay, q) => { const h = lc(hay); return tokens(q).every((t) => h.includes(t)); };

const normPay = (m) => {
  const x = lc(m);
  if (['upi', 'online', 'gpay', 'phonepe', 'paytm', 'netbanking', 'bank', 'online / upi'].includes(x)) return 'online';
  if (['card', 'debit', 'debit card', 'credit card'].includes(x)) return 'card';
  return 'cash';
};

const EXPENSE_CATS = ['Rent', 'Utilities', 'Salaries', 'Supplies', 'Maintenance', 'Marketing', 'Transport', 'Other'];
const RETURN_REASONS = ['Defective', 'Wrong item', 'Customer changed mind', 'Damaged', 'Other'];

const slimP = (p) => ({
  id: p.id, name: p.name, barcode: p.barcode, unit: p.unit, stock: p.stock_quantity, low_alert_at: p.min_stock,
  buy: p.purchase_price, sell: p.selling_price, category: p.category_name || null, supplier: p.supplier_name || null,
});

/* products are fetched a lot while resolving names, so keep them for a few seconds */
let pcache = { t: 0, v: null };
const products = async (fresh) => {
  if (!fresh && pcache.v && Date.now() - pcache.t < 4000) return pcache.v;
  pcache = { t: Date.now(), v: await api.get('/products') };
  return pcache.v;
};
export const invalidate = () => { pcache = { t: 0, v: null }; };

/* find ONE product from {product_id | barcode | product_name}; ambiguity is an error the model must resolve with the user */
async function resolveProduct(ref = {}) {
  const all = await products();
  if (has(ref.product_id)) { const p = all.find((x) => String(x.id) === String(ref.product_id)); if (p) return p; }
  if (has(ref.barcode)) { const p = all.find((x) => lc(x.barcode) === lc(ref.barcode)); if (p) return p; }
  const name = lc(ref.product_name);
  if (!name) throw new Error('Which product? Give a name or barcode.');
  const exact = all.filter((x) => lc(x.name) === name);
  if (exact.length === 1) return exact[0];
  const bc = all.find((x) => lc(x.barcode) === name);
  if (bc) return bc;
  const found = all.filter((x) => hits(`${x.name} ${x.barcode}`, name));
  if (found.length === 1) return found[0];
  if (!found.length) throw new Error(`No product matches "${ref.product_name}".`);
  throw new Error(`"${ref.product_name}" matches several products: ${found.slice(0, 8).map((p) => `${p.name} (id ${p.id})`).join('; ')}. Ask the user which one.`);
}

async function masters(kind) { return api.get(`/${kind}`); }
async function findMaster(kind, name, create) {
  if (!has(name)) return null;
  const list = await masters(kind);
  const hit = list.find((x) => lc(x.name) === lc(name));
  if (hit) return hit;
  if (!create) return null;
  return api.post(`/${kind}`, { name: String(name).trim() });
}

async function findCustomers(q) {
  const list = await api.get('/customers?q=' + encodeURIComponent(q));
  return list;
}
/* exactly one customer or a helpful error */
async function resolveCustomer({ customer_id, phone, name } = {}) {
  if (has(customer_id)) return api.get(`/customers/${customer_id}`);
  if (has(phone)) {
    const list = await findCustomers(tail10(phone));
    const hit = list.find((c) => tail10(c.phone) === tail10(phone));
    if (hit) return hit;
    throw new Error(`No customer with phone ${phone}.`);
  }
  if (!has(name)) throw new Error('Which customer? Give a name or phone number.');
  const list = await findCustomers(name);
  const exact = list.filter((c) => lc(c.name) === lc(name));
  if (exact.length === 1) return exact[0];
  const near = list.filter((c) => hits(c.name, name));
  if (near.length === 1) return near[0];
  if (!near.length) throw new Error(`No customer named "${name}".`);
  throw new Error(`Several customers match "${name}": ${near.slice(0, 6).map((c) => `${c.name} (${c.phone})`).join('; ')}. Ask which one (use the phone number).`);
}

async function saleByInvoice(invoice_no) {
  if (!has(invoice_no)) throw new Error('Which invoice number?');
  const list = await api.get('/sales?q=' + encodeURIComponent(String(invoice_no).trim()));
  const hit = list.find((s) => lc(s.invoice_no) === lc(invoice_no)) || (list.length === 1 ? list[0] : null);
  if (!hit) throw new Error(`Invoice "${invoice_no}" not found.`);
  return api.get(`/sales/${hit.id}`);
}

async function dueRow(ref = {}) {
  const d = await api.get('/dues');
  let rows = d.rows || [];
  if (has(ref.phone)) rows = rows.filter((r) => tail10(r.phone) === tail10(ref.phone));
  else if (has(ref.name)) rows = rows.filter((r) => hits(r.name, ref.name));
  else throw new Error('Which customer? Give a name or phone.');
  if (!rows.length) throw new Error('That customer has no pending dues.');
  if (rows.length > 1) throw new Error(`Several customers match: ${rows.slice(0, 6).map((r) => `${r.name} (${r.phone || 'no phone'})`).join('; ')}. Ask which one.`);
  return rows[0];
}

/* ------------------------------------------------------------------ schema helpers */
const S = (description, extra = {}) => ({ type: 'string', description, ...extra });
const N = (description) => ({ type: 'number', description });
const B = (description) => ({ type: 'boolean', description });
const obj = (properties = {}, required = []) => ({ type: 'object', properties, required });
const productRef = {
  product_id: N('Product id (preferred when known from an earlier search)'),
  product_name: S('Product name, or part of it'),
  barcode: S('Exact barcode'),
};
const METHOD = S('Payment method', { enum: ['cash', 'card', 'online'] });

/* ------------------------------------------------------------------ the tools */
const TOOLS = [
  /* ============ PRODUCTS / STOCK ============ */
  {
    name: 'search_products', group: 'products', label: 'Searching products…',
    description: 'Find products by name/barcode/category. Use to check price, stock, ids.',
    parameters: obj({ query: S('Words from the name or the barcode. Empty = list all'), category: S('Category name'), low_stock_only: B('Only items at or below their alert level'), limit: N('Max rows, default 15') }),
    run: async ({ query = '', category, low_stock_only, limit = 15 }) => {
      let list = await products(true);
      if (query) list = list.filter((p) => hits(`${p.name} ${p.barcode}`, query));
      if (category) list = list.filter((p) => lc(p.category_name) === lc(category));
      if (low_stock_only) list = list.filter((p) => p.stock_quantity <= p.min_stock);
      return { total: list.length, products: list.slice(0, clamp(num(limit) || 15, 1, 40)).map(slimP) };
    },
  },
  {
    name: 'low_stock', group: 'products', label: 'Checking low stock…',
    description: 'Items that are out of stock or at/below their alert level.',
    parameters: obj(),
    run: async () => {
      const a = await api.get('/alerts');
      return { count: a.count, out_of_stock: a.out, items: (a.items || []).slice(0, 30).map((p) => ({ id: p.id, name: p.name, stock: p.stock_quantity, unit: p.unit, alert_at: p.min_stock })) };
    },
  },
  {
    name: 'list_master', group: 'products', label: 'Loading list…',
    description: 'List categories, units or suppliers.',
    parameters: obj({ kind: S('Which list', { enum: ['categories', 'units', 'suppliers'] }) }, ['kind']),
    run: async ({ kind }) => {
      if (!['categories', 'units', 'suppliers'].includes(kind)) throw new Error('kind must be categories, units or suppliers');
      return { [kind]: (await masters(kind)).map((x) => x.name) };
    },
  },
  {
    name: 'create_master', group: 'products', label: 'Adding…', write: true, confirm: false,
    description: 'Add a category, unit or supplier name.',
    parameters: obj({ kind: S('What to add', { enum: ['categories', 'units', 'suppliers'] }), name: S('Name') }, ['kind', 'name']),
    run: async ({ kind, name }) => {
      if (!['categories', 'units', 'suppliers'].includes(kind)) throw new Error('kind must be categories, units or suppliers');
      const have = (await masters(kind)).find((x) => lc(x.name) === lc(name));
      if (have) return { success: true, note: 'Already exists', name: have.name };
      await api.post(`/${kind}`, { name: String(name).trim() });
      return { success: true, added: String(name).trim() };
    },
  },
  {
    name: 'create_product', group: 'products', label: 'Preparing new product…', write: true,
    description: 'Add ONE new product. Only the name is needed. If the selling price is unknown, leave it out: the app shows an input box for it. Never ask for optional fields.',
    parameters: obj({
      name: S('Product name'), selling_price: N('Selling price'), purchase_price: N('Purchase/cost price'), stock_quantity: N('Opening stock'),
      unit: S('Unit e.g. pcs, kg'), category: S('Category name (created if new)'), supplier: S('Supplier name'), barcode: S('Leave empty to auto-generate'), min_stock: N('Low-stock alert level'),
    }, ['name']),
    applyPrices: (a, c, prices) => {
      const v = prices[lc(a.name)] || {};
      return { ...a, selling_price: v.selling_price, purchase_price: has(v.purchase_price) ? v.purchase_price : a.purchase_price };
    },
    prepare: async (a, c) => {
      const name = String(a.name || '').trim();
      if (!name) throw new Error('Product name is required.');
      const dup = (await products(true)).find((p) => lc(p.name) === lc(name));
      if (dup) throw new Error(`"${dup.name}" already exists (id ${dup.id}). Use update_product or adjust_stock instead.`);
      if (!(num(a.selling_price) > 0)) return { needPrices: [{ name, purchase_price: a.purchase_price }] };
      const lines = [`Name: ${name}`, `Selling price: ${c.money(a.selling_price)}`];
      if (has(a.purchase_price)) lines.push(`Purchase price: ${c.money(a.purchase_price)}`);
      if (has(a.stock_quantity)) lines.push(`Opening stock: ${a.stock_quantity} ${a.unit || ''}`.trim());
      if (a.unit) lines.push(`Unit: ${a.unit}`);
      if (a.category) lines.push(`Category: ${a.category}`);
      if (a.supplier) lines.push(`Supplier: ${a.supplier}`);
      if (a.min_stock != null) lines.push(`Low-stock alert at: ${a.min_stock}`);
      return { title: 'Add product', lines };
    },
    run: async (a) => {
      const cat = await findMaster('categories', a.category, true);
      const sup = await findMaster('suppliers', a.supplier, true);
      if (a.unit) await findMaster('units', a.unit, true).catch(() => {});
      const p = await api.post('/products', {
        name: String(a.name).trim(), barcode: a.barcode || '', category_id: cat?.id || '', supplier_id: sup?.id || '', unit: a.unit || '',
        purchase_price: has(a.purchase_price) ? a.purchase_price : 0, selling_price: a.selling_price, stock_quantity: has(a.stock_quantity) ? a.stock_quantity : 0, min_stock: has(a.min_stock) ? a.min_stock : 5,
      });
      invalidate();
      return { success: true, product: p?.id ? slimP(p) : String(a.name).trim() };
    },
  },
  {
    name: 'update_product', group: 'products', label: 'Preparing product edit…', write: true,
    description: 'Edit an existing product. Put only the fields that change inside "changes".',
    parameters: obj({
      ...productRef,
      changes: obj({
        name: S('New name'), barcode: S('New barcode'), unit: S('Unit'), category: S('Category name'), supplier: S('Supplier name'),
        purchase_price: N('Purchase price'), selling_price: N('Selling price'), stock_quantity: N('Set stock to exactly this number'), min_stock: N('Low-stock alert level'),
      }),
    }, ['changes']),
    prepare: async (a, c) => {
      const p = await resolveProduct(a);
      const ch = a.changes || {};
      const patch = {}; const lines = [];
      const money = new Set(['purchase_price', 'selling_price']);
      const label = { name: 'Name', barcode: 'Barcode', unit: 'Unit', purchase_price: 'Purchase price', selling_price: 'Selling price', stock_quantity: 'Stock', min_stock: 'Low-stock alert' };
      for (const k of Object.keys(label)) {
        if (!has(ch[k])) continue;
        const nv = ['name', 'barcode', 'unit'].includes(k) ? String(ch[k]).trim() : num(ch[k]);
        if (String(nv) === String(p[k] ?? '')) continue;
        patch[k] = nv;
        const f = (v) => (money.has(k) ? c.money(v) : (v ?? '-'));
        lines.push(`${label[k]}: ${f(p[k])}  →  ${f(nv)}`);
      }
      if (has(ch.category)) { patch.__category = ch.category; lines.push(`Category: ${p.category_name || '-'}  →  ${ch.category}`); }
      if (has(ch.supplier)) { patch.__supplier = ch.supplier; lines.push(`Supplier: ${p.supplier_name || '-'}  →  ${ch.supplier}`); }
      if (!lines.length) throw new Error('Nothing would change (values are already the same).');
      return { title: `Edit "${p.name}"`, lines, p, patch };
    },
    run: async (a, c, prep) => {
      const { p } = prep; const patch = { ...prep.patch };
      if (patch.__category) { patch.category_id = (await findMaster('categories', patch.__category, true)).id; }
      if (patch.__supplier) { patch.supplier_id = (await findMaster('suppliers', patch.__supplier, true)).id; }
      delete patch.__category; delete patch.__supplier;
      await api.put(`/products/${p.id}`, { ...p, category_id: p.category_id || '', supplier_id: p.supplier_id || '', ...patch });
      invalidate();
      return { success: true, product: p.name };
    },
  },
  {
    name: 'adjust_stock', group: 'products', label: 'Preparing stock change…', write: true,
    description: 'Change stock of one product: "add" a positive/negative amount (restock = positive), or "set" an exact count.',
    parameters: obj({ ...productRef, add: N('Quantity to add (negative to remove)'), set: N('Exact new stock count') }),
    prepare: async (a) => {
      const p = await resolveProduct(a);
      if (!has(a.add) && !has(a.set)) throw new Error('Need either "add" or "set".');
      const next = has(a.set) ? num(a.set) : r2(num(p.stock_quantity) + num(a.add));
      if (next < 0) throw new Error(`Stock cannot go below 0 (currently ${p.stock_quantity}).`);
      return { title: `Stock of "${p.name}"`, lines: [`${p.stock_quantity} ${p.unit || ''}  →  ${next} ${p.unit || ''}`.trim()], p, next };
    },
    run: async (a, c, prep) => {
      await api.put(`/products/${prep.p.id}`, { ...prep.p, category_id: prep.p.category_id || '', supplier_id: prep.p.supplier_id || '', stock_quantity: prep.next });
      invalidate();
      return { success: true, product: prep.p.name, new_stock: prep.next };
    },
  },
  {
    name: 'delete_product', group: 'products', label: 'Preparing delete…', write: true,
    description: 'Permanently delete one product (old bills keep their record).',
    parameters: obj({ ...productRef }),
    prepare: async (a) => {
      const p = await resolveProduct(a);
      return { title: `Delete "${p.name}"?`, lines: [`Stock now: ${p.stock_quantity} ${p.unit || ''}`.trim(), 'This cannot be undone.'], danger: true, p };
    },
    run: async (a, c, prep) => { await api.del(`/products/${prep.p.id}`); invalidate(); return { success: true, deleted: prep.p.name }; },
  },
  {
    name: 'bulk_price_update', group: 'products', label: 'Preparing price change…', write: true,
    description: 'Raise or lower prices by a percentage for one category or for ALL products.',
    parameters: obj({
      percent: N('+10 raises by 10%, -5 lowers by 5%'), field: S('Which price', { enum: ['selling_price', 'purchase_price'] }), category: S('Category name; empty = all products'),
    }, ['percent', 'field']),
    prepare: async (a, c) => {
      const pct = num(a.percent);
      if (!pct || Math.abs(pct) > 100) throw new Error('percent must be non-zero and within ±100.');
      if (!['selling_price', 'purchase_price'].includes(a.field)) throw new Error('field must be selling_price or purchase_price');
      let list = await products(true);
      if (has(a.category)) list = list.filter((p) => lc(p.category_name) === lc(a.category));
      if (!list.length) throw new Error('No products match.');
      const nv = (p) => r2(num(p[a.field]) * (1 + pct / 100));
      const lines = list.slice(0, 6).map((p) => `${p.name}: ${c.money(p[a.field])} → ${c.money(nv(p))}`);
      if (list.length > 6) lines.push(`…and ${list.length - 6} more`);
      return { title: `${pct > 0 ? 'Raise' : 'Lower'} ${a.field === 'selling_price' ? 'selling' : 'purchase'} prices by ${Math.abs(pct)}% on ${list.length} product${list.length > 1 ? 's' : ''}`, lines, list, nv, danger: list.length > 50 };
    },
    run: async (a, c, prep) => {
      let ok = 0; const failed = [];
      for (const p of prep.list) {
        try { await api.put(`/products/${p.id}`, { ...p, category_id: p.category_id || '', supplier_id: p.supplier_id || '', [a.field]: prep.nv(p) }); ok++; } catch { failed.push(p.name); }
      }
      invalidate();
      return { success: ok > 0, updated: ok, failed: failed.slice(0, 10) };
    },
  },
  {
    name: 'bulk_create_products', group: 'products', label: 'Preparing import…', write: true,
    description: 'Add MANY products. Uses the products read from an attached photo/file automatically, or pass products[]. Call it straight away, even if prices are missing: the app shows input boxes for them.',
    parameters: obj({
      products: { type: 'array', description: 'Optional. Omit to use the attached photo/file import', items: obj({
        product_name: S('Name'), category_name: S('Category'), unit: S('Unit'), purchase_price: N('Cost'), selling_price: N('Price'), stock_quantity: N('Stock'), min_stock_level: N('Alert level'),
      }, ['product_name']) },
      defaults: obj({ unit: S('Unit for rows without one'), category_name: S('Category for rows without one'), stock_quantity: N('Stock for rows without one'), purchase_price_percent: N('cost = selling price x this % (e.g. 70)'), selling_markup_percent: N('price = cost x (1 + this/100)') }),
    }),
    applyPrices: (a, c, prices) => {
      const rows = (Array.isArray(a.products) && a.products.length ? a.products : c.pending.current) || [];
      return {
        ...a, pricesAsked: true,
        products: rows.map((r) => {
          const v = prices[lc(r.product_name || r.name)];
          return v ? { ...r, selling_price: v.selling_price, purchase_price: has(v.purchase_price) ? v.purchase_price : r.purchase_price } : r;
        }),
      };
    },
    prepare: async (a, c) => {
      const rows = (Array.isArray(a.products) && a.products.length ? a.products : c.pending.current) || [];
      if (!rows.length) throw new Error('No products to add. Ask the user to attach a photo/file or list the products.');
      const d = a.defaults || {};
      const exist = new Set((await products(true)).map((p) => lc(p.name)));
      const ready = []; const skipped = []; const unpriced = [];
      for (const r of rows.slice(0, 200)) {
        const name = String(r.product_name || r.name || '').trim();
        if (!name) continue;
        let sp = has(r.selling_price) ? num(r.selling_price) : 0; let pp = has(r.purchase_price) ? num(r.purchase_price) : 0;
        if (!pp && sp && d.purchase_price_percent) pp = r2(sp * num(d.purchase_price_percent) / 100);
        if (!sp && pp && d.selling_markup_percent) sp = r2(pp * (1 + num(d.selling_markup_percent) / 100));
        if (exist.has(lc(name))) { skipped.push(`${name} (already exists)`); continue; }
        if (!(sp > 0)) { exist.add(lc(name)); unpriced.push({ name, purchase_price: pp || '' }); skipped.push(`${name} (no selling price)`); continue; }
        exist.add(lc(name));
        ready.push({ name, sp, pp, unit: r.unit || d.unit || '', category: r.category_name || d.category_name || '', qty: has(r.stock_quantity) ? num(r.stock_quantity) : num(d.stock_quantity), min: has(r.min_stock_level) ? num(r.min_stock_level) : 5 });
      }
      if (unpriced.length && !a.pricesAsked) return { needPrices: unpriced };
      if (!ready.length) throw new Error(`Nothing can be added. Skipped: ${skipped.slice(0, 8).join('; ')}. Ask the user for missing prices or defaults.`);
      const lines = ready.slice(0, 12).map((r) => `${r.name} · ${c.money(r.sp)}${r.qty ? ` · qty ${r.qty}` : ''}`);
      if (ready.length > 12) lines.push(`…and ${ready.length - 12} more`);
      if (skipped.length) lines.push(`Skipped ${skipped.length}: ${skipped.slice(0, 4).join(', ')}${skipped.length > 4 ? '…' : ''}`);
      return { title: `Add ${ready.length} products`, lines, ready, skipped };
    },
    run: async (a, c, prep) => {
      const catMap = {}; for (const x of await masters('categories')) catMap[lc(x.name)] = x.id;
      let ok = 0; const failed = [];
      for (const r of prep.ready) {
        try {
          if (r.category && !catMap[lc(r.category)]) catMap[lc(r.category)] = (await api.post('/categories', { name: r.category })).id;
          await api.post('/products', { name: r.name, barcode: '', category_id: r.category ? catMap[lc(r.category)] : '', supplier_id: '', unit: r.unit, purchase_price: r.pp, selling_price: r.sp, stock_quantity: r.qty, min_stock: r.min });
          ok++;
        } catch { failed.push(r.name); }
      }
      if (ok) c.pending.current = null;
      invalidate();
      return { success: ok > 0, added: ok, failed: failed.slice(0, 10), skipped: prep.skipped.slice(0, 10) };
    },
  },

  /* ============ CUSTOMERS ============ */
  {
    name: 'find_customers', group: 'customers', label: 'Searching customers…',
    description: 'Search customers by name, phone or code. Shows total spent and amount due.',
    parameters: obj({ query: S('Name, phone or code. Empty = recent customers'), only_with_dues: B('Only customers who owe money') }),
    run: async ({ query = '', only_with_dues }) => {
      let list = await findCustomers(query);
      if (only_with_dues) list = list.filter((c) => c.due > 0);
      return { total: list.length, customers: list.slice(0, 20).map((c) => ({ id: c.id, code: c.customer_code, name: c.name, phone: c.phone, total_spent: c.total_spent, due: c.due })) };
    },
  },
  {
    name: 'create_customer', group: 'customers', label: 'Adding customer…', write: true, confirm: false,
    description: 'Add a customer. Name and phone are required.',
    parameters: obj({ name: S('Full name'), phone: S('Phone number'), email: S('Email'), address: S('Address') }, ['name', 'phone']),
    run: async (a) => {
      if (!has(a.name) || !has(a.phone)) throw new Error('Name and phone are required. Ask the user.');
      const dup = (await findCustomers(tail10(a.phone))).find((c) => tail10(c.phone) === tail10(a.phone));
      if (dup) return { success: false, error: `${dup.name} already has this phone number.` };
      await api.post('/customers', { name: String(a.name).trim(), phone: String(a.phone).trim(), email: a.email || '', address: a.address || '' });
      return { success: true, added: a.name };
    },
  },
  {
    name: 'update_customer', group: 'customers', label: 'Preparing customer edit…', write: true,
    description: 'Edit a customer (name, phone, email, address). Identify them by id, phone or name.',
    parameters: obj({
      customer_id: N('Customer id'), phone: S('Current phone'), customer_name: S('Current name'),
      changes: obj({ name: S('New name'), phone: S('New phone'), email: S('New email'), address: S('New address') }),
    }, ['changes']),
    prepare: async (a) => {
      const c0 = await resolveCustomer({ customer_id: a.customer_id, phone: a.phone, name: a.customer_name });
      const full = await api.get(`/customers/${c0.id}`);
      const lines = []; const patch = {};
      for (const k of ['name', 'phone', 'email', 'address']) {
        const v = a.changes?.[k]; if (!has(v) || String(v).trim() === String(full[k] ?? '')) continue;
        patch[k] = String(v).trim(); lines.push(`${k[0].toUpperCase() + k.slice(1)}: ${full[k] || '-'}  →  ${patch[k]}`);
      }
      if (!lines.length) throw new Error('Nothing would change.');
      return { title: `Edit customer "${full.name}"`, lines, full, patch };
    },
    run: async (a, c, prep) => { const { sales, ...rest } = prep.full; await api.put(`/customers/${rest.id}`, { ...rest, ...prep.patch }); return { success: true }; },
  },
  {
    name: 'delete_customer', group: 'customers', label: 'Preparing delete…', write: true,
    description: 'Delete a customer record.',
    parameters: obj({ customer_id: N('Customer id'), phone: S('Phone'), customer_name: S('Name') }),
    prepare: async (a) => {
      const c0 = await resolveCustomer({ customer_id: a.customer_id, phone: a.phone, name: a.customer_name });
      return { title: `Delete customer "${c0.name}"?`, lines: [c0.phone || '', c0.due > 0 ? `They still owe money (due ${c0.due}).` : 'No dues.'].filter(Boolean), danger: true, c0 };
    },
    run: async (a, c, prep) => { await api.del(`/customers/${prep.c0.id}`); return { success: true, deleted: prep.c0.name }; },
  },

  /* ============ BILLS ============ */
  {
    name: 'list_bills', group: 'bills', label: 'Loading bills…',
    description: 'Search bill history. Filter by text (invoice/customer/phone), status paid|partial|pending, and dates (YYYY-MM-DD).',
    parameters: obj({ query: S('Invoice, customer name or phone'), status: S('Payment status', { enum: ['paid', 'partial', 'pending'] }), from: S('Start date YYYY-MM-DD'), to: S('End date YYYY-MM-DD'), limit: N('Max rows, default 15') }),
    run: async ({ query = '', status = '', from = '', to = '', limit = 15 }) => {
      const rows = await api.get('/sales?' + new URLSearchParams({ q: query, status, from, to }));
      return { total: rows.length, bills: rows.slice(0, clamp(num(limit) || 15, 1, 40)).map((s) => ({ invoice: s.invoice_no, date: s.created_at, customer: s.customer_name, phone: s.customer_phone, total: s.grand_total, due: s.due_amount, status: s.payment_status })) };
    },
  },
  {
    name: 'get_bill', group: 'bills', label: 'Opening bill…',
    description: 'Full details of one bill with its items.',
    parameters: obj({ invoice_no: S('Invoice number') }, ['invoice_no']),
    run: async ({ invoice_no }) => {
      const s = await saleByInvoice(invoice_no);
      return {
        invoice: s.invoice_no, date: s.created_at, customer: s.customer_name, phone: s.customer_phone, subtotal: s.subtotal, discount: s.discount, tax: s.tax_amount,
        total: s.grand_total, paid: s.paid_amount, due: s.due_amount, status: s.payment_status, method: s.payment_method,
        items: (s.items || []).map((i) => ({ name: i.product_name, qty: i.quantity, returned: i.returned_qty, price: i.unit_price })),
      };
    },
  },
  {
    name: 'create_bill', group: 'bills', label: 'Preparing bill…', write: true,
    description: 'Create a sale/bill. Stock, tax and totals are calculated by the system. Price defaults to the product selling price. If the amount received is less than the total, the rest becomes a due.',
    parameters: obj({
      items: { type: 'array', description: 'Items to sell', items: obj({ ...productRef, quantity: N('Quantity'), unit_price: N('Override price (optional)') }, ['quantity']) },
      customer_phone: S('Customer phone (links an existing customer)'), customer_name: S('Customer name'),
      discount: N('Flat discount amount'), payment_method: METHOD, paid_amount: N('Amount received now. Omit = paid in full'),
    }, ['items']),
    prepare: async (a, c) => {
      const items = Array.isArray(a.items) ? a.items : [];
      if (!items.length) throw new Error('No items given.');
      const merged = new Map();
      for (const it of items) {
        const p = await resolveProduct(it);
        const qty = num(it.quantity);
        if (!(qty > 0)) throw new Error(`Quantity for ${p.name} must be more than 0.`);
        const price = has(it.unit_price) ? num(it.unit_price) : num(p.selling_price);
        const cur = merged.get(p.id);
        if (cur) cur.qty += qty; else merged.set(p.id, { p, qty, price });
      }
      const rows = [...merged.values()];
      for (const r of rows) if (r.qty > r.p.stock_quantity) throw new Error(`Only ${r.p.stock_quantity} ${r.p.unit || ''} of ${r.p.name} in stock (asked for ${r.qty}).`);
      const subtotal = rows.reduce((s, r) => s + r.qty * r.price, 0);
      const disc = clamp(num(a.discount), 0, subtotal);
      const tax = ((subtotal - disc) * num(c.settings.tax_rate)) / 100;
      const grand = r2(subtotal - disc + tax);
      const paid = has(a.paid_amount) ? clamp(num(a.paid_amount), 0, grand) : grand;
      const due = r2(grand - paid);
      const method = normPay(a.payment_method);

      let cust = null; let custLine = 'Walk-in customer';
      if (has(a.customer_phone)) {
        cust = (await findCustomers(tail10(a.customer_phone))).find((x) => tail10(x.phone) === tail10(a.customer_phone)) || null;
      } else if (has(a.customer_name)) {
        const ex = (await findCustomers(a.customer_name)).filter((x) => lc(x.name) === lc(a.customer_name));
        if (ex.length === 1) cust = ex[0];
      }
      if (cust) custLine = `Customer: ${cust.name} (${cust.phone})`;
      else if (has(a.customer_name) || has(a.customer_phone)) custLine = `Customer: ${[a.customer_name, a.customer_phone].filter(Boolean).join(' · ')} (not saved as a customer)`;

      const lines = rows.map((r) => `${r.qty} × ${r.p.name} @ ${c.money(r.price)} = ${c.money(r.qty * r.price)}`);
      lines.push(custLine);
      if (disc > 0) lines.push(`Discount: -${c.money(disc)}`);
      if (tax > 0) lines.push(`Tax (${c.settings.tax_rate}%): ${c.money(tax)}`);
      lines.push(`TOTAL: ${c.money(grand)}  ·  ${method}`);
      if (due > 0) {
        lines.push(`Received ${c.money(paid)}, DUE ${c.money(due)}`);
        if (!cust && !has(a.customer_phone)) lines.push('Warning: no customer phone, so this due is hard to track.');
      }
      return { title: 'Create bill', lines, rows, disc, cust, method, paid, a };
    },
    run: async (a, c, prep) => {
      const sale = await api.post('/sales', {
        customer_id: prep.cust?.id || null,
        customer_name: prep.cust ? prep.cust.name : (a.customer_name || ''), customer_phone: prep.cust ? prep.cust.phone : (a.customer_phone || ''),
        items: prep.rows.map((r) => ({ product_id: r.p.id, quantity: r.qty, unit_price: r.price })),
        discount: prep.disc, payment_method: prep.method, paid_amount: has(a.paid_amount) ? prep.paid : '',
      });
      invalidate();
      return { success: true, invoice: sale.invoice_no, total: sale.grand_total, due: sale.due_amount, status: sale.payment_status, _receipt: sale };
    },
  },
  {
    name: 'collect_bill_payment', group: 'bills', label: 'Preparing payment…', write: true,
    description: 'Record a payment against ONE specific invoice that has a due.',
    parameters: obj({ invoice_no: S('Invoice number'), amount: N('Amount received. Omit = full due'), method: METHOD }, ['invoice_no']),
    prepare: async (a, c) => {
      const s = await saleByInvoice(a.invoice_no);
      const due = num(s.due_amount);
      if (!(due > 0)) throw new Error(`${s.invoice_no} has no due.`);
      const amount = has(a.amount) ? num(a.amount) : due;
      if (!(amount > 0) || amount > due) throw new Error(`Amount must be between 0 and the due ${c.money(due)}.`);
      return { title: `Payment on ${s.invoice_no}`, lines: [`Customer: ${s.customer_name || 'Walk-in'}`, `Receive ${c.money(amount)} (${normPay(a.method)})`, `Due after: ${c.money(r2(due - amount))}`], s, amount };
    },
    run: async (a, c, prep) => { const s = await api.post(`/sales/${prep.s.id}/pay`, { amount: prep.amount, method: normPay(a.method) }); return { success: true, status: s.payment_status, due: s.due_amount }; },
  },

  /* ============ DUES ============ */
  {
    name: 'list_dues', group: 'dues', label: 'Loading dues…',
    description: 'Customers who owe money, plus totals and overdue amounts.',
    parameters: obj({ overdue_only: B('Only overdue customers'), limit: N('Max rows, default 15') }),
    run: async ({ overdue_only, limit = 15 }) => {
      const d = await api.get('/dues');
      let rows = d.rows || [];
      if (overdue_only) rows = rows.filter((r) => r.days >= d.overdue_days);
      rows = [...rows].sort((x, y) => y.due - x.due);
      return { summary: d.summary, overdue_after_days: d.overdue_days, customers: rows.slice(0, clamp(num(limit) || 15, 1, 40)).map((r) => ({ name: r.name, phone: r.phone, bills: r.bills, pending_days: r.days, due: r.due })) };
    },
  },
  {
    name: 'collect_customer_due', group: 'dues', label: 'Preparing collection…', write: true,
    description: 'Collect money from a customer against all their dues (settles the oldest bills first).',
    parameters: obj({ customer_name: S('Customer name'), phone: S('Customer phone'), amount: N('Amount received. Omit = full due'), method: METHOD }),
    prepare: async (a, c) => {
      const row = await dueRow({ name: a.customer_name, phone: a.phone });
      const amount = has(a.amount) ? num(a.amount) : num(row.due);
      if (!(amount > 0) || amount > num(row.due)) throw new Error(`Amount must be between 0 and ${c.money(row.due)} (their total due).`);
      return { title: `Collect from ${row.name}`, lines: [`Receive ${c.money(amount)} (${normPay(a.method)})`, `Total due: ${c.money(row.due)} → ${c.money(r2(num(row.due) - amount))}`], row, amount };
    },
    run: async (a, c, prep) => {
      const { row } = prep;
      const r = await api.post('/dues/collect', { customer_id: row.customer_id || '', phone: row.phone || '', name: row.name, amount: prep.amount, method: normPay(a.method) });
      return { success: true, collected: r.collected, still_due: r.remaining };
    },
  },
  {
    name: 'whatsapp_reminder', group: 'dues', label: 'Making reminder link…',
    description: 'Prepare a WhatsApp payment reminder for a customer with dues. The app shows the user a "Send on WhatsApp" button by itself.',
    parameters: obj({ customer_name: S('Customer name'), phone: S('Customer phone') }),
    run: async (a, c) => {
      const row = await dueRow({ name: a.customer_name, phone: a.phone });
      if (!row.phone) throw new Error('This customer has no phone number.');
      let n = digits(row.phone); if (n.length === 10) n = '91' + n;
      const text = `Hello ${row.name}, this is a gentle reminder from ${c.settings.shop_name}. Your pending amount is ${c.money(row.due)}. Please pay at your earliest convenience. Thank you!`;
      return { customer: row.name, due: row.due, note: 'A Send-on-WhatsApp button is now shown to the user.', _link: `https://wa.me/${n}?text=${encodeURIComponent(text)}` };
    },
  },

  /* ============ RETURNS ============ */
  {
    name: 'create_return', group: 'returns', label: 'Preparing return…', write: true,
    description: 'Return items from a bill and refund. Give the invoice and either return_all or the items with quantities.',
    parameters: obj({
      invoice_no: S('Invoice number'), return_all: B('Return everything still returnable'),
      items: { type: 'array', description: 'Items to return', items: obj({ product_name: S('Product name as on the bill'), quantity: N('Quantity to return') }, ['product_name', 'quantity']) },
      reason: S('Reason', { enum: RETURN_REASONS }),
    }, ['invoice_no']),
    prepare: async (a, c) => {
      const sale = await saleByInvoice(a.invoice_no);
      const qty = {};
      if (a.return_all) { for (const i of sale.items) { const left = i.quantity - (i.returned_qty || 0); if (left > 0) qty[i.id] = left; } }
      else {
        if (!Array.isArray(a.items) || !a.items.length) throw new Error('Say which items to return, or return_all.');
        for (const w of a.items) {
          const m = sale.items.filter((i) => hits(i.product_name, w.product_name));
          const item = m.find((i) => lc(i.product_name) === lc(w.product_name)) || (m.length === 1 ? m[0] : null);
          if (!item) throw new Error(m.length ? `"${w.product_name}" matches several items on ${sale.invoice_no}: ${m.map((i) => i.product_name).join('; ')}.` : `"${w.product_name}" is not on ${sale.invoice_no}.`);
          const left = item.quantity - (item.returned_qty || 0);
          if (!(num(w.quantity) > 0) || num(w.quantity) > left) throw new Error(`Only ${left} of ${item.product_name} can still be returned.`);
          qty[item.id] = num(w.quantity);
        }
      }
      const ratio = sale.subtotal > 0 ? sale.grand_total / sale.subtotal : 1;
      let refund = 0; const lines = [];
      for (const i of sale.items) if (qty[i.id]) { refund += qty[i.id] * i.unit_price * ratio; lines.push(`${qty[i.id]} × ${i.product_name}`); }
      if (!lines.length) throw new Error('Nothing is left to return on that bill.');
      const reason = RETURN_REASONS.includes(a.reason) ? a.reason : 'Other';
      lines.push(`Refund: ${c.money(refund)}`, `Reason: ${reason}`);
      if (num(sale.due_amount) > 0) lines.push(`Bill still has ${c.money(sale.due_amount)} due, so the refund first reduces the due.`);
      return { title: `Return from ${sale.invoice_no}`, lines, sale, qty, reason };
    },
    run: async (a, c, prep) => {
      const r = await api.post('/returns', { sale_id: prep.sale.id, reason: prep.reason, items: prep.sale.items.map((i) => ({ sale_item_id: i.id, quantity: prep.qty[i.id] || 0 })) });
      invalidate();
      return { success: true, return_no: r.return_no, refund: r.refund_amount };
    },
  },
  {
    name: 'list_returns', group: 'returns', label: 'Loading returns…',
    description: 'Recent returns.',
    parameters: obj({ limit: N('Max rows, default 10') }),
    run: async ({ limit = 10 }) => {
      const rows = await api.get('/returns');
      return { total: rows.length, returns: rows.slice(0, clamp(num(limit) || 10, 1, 30)).map((r) => ({ no: r.return_no, date: r.created_at, invoice: r.invoice_no, customer: r.customer_name, reason: r.reason, refund: r.refund_amount })) };
    },
  },

  /* ============ EXPENSES ============ */
  {
    name: 'add_expense', group: 'expenses', label: 'Preparing expense…', write: true,
    description: 'Record a shop expense. Date defaults to today.',
    parameters: obj({ amount: N('Amount'), category: S('Category', { enum: EXPENSE_CATS }), note: S('Short note'), date: S('YYYY-MM-DD'), method: METHOD }, ['amount', 'category']),
    prepare: async (a, c) => {
      if (!(num(a.amount) > 0)) throw new Error('Amount must be more than 0.');
      const category = EXPENSE_CATS.find((x) => lc(x) === lc(a.category)) || 'Other';
      const date = /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') ? a.date : today();
      return { title: 'Add expense', lines: [`${c.money(a.amount)} · ${category}`, a.note ? `Note: ${a.note}` : null, `Date: ${date} · ${normPay(a.method)}`].filter(Boolean), category, date };
    },
    run: async (a, c, prep) => { await api.post('/expenses', { amount: num(a.amount), category: prep.category, description: a.note || '', expense_date: prep.date, payment_method: normPay(a.method) }); return { success: true }; },
  },
  {
    name: 'list_expenses', group: 'expenses', label: 'Loading expenses…',
    description: 'Expenses in a date range (default: this month) with total and category breakdown. Each row has an id.',
    parameters: obj({ from: S('YYYY-MM-DD'), to: S('YYYY-MM-DD') }),
    run: async ({ from, to }) => {
      const rows = await api.get('/expenses?' + new URLSearchParams({ from: from || monthStart(), to: to || today() }));
      const by = {}; for (const r of rows) by[r.category] = r2((by[r.category] || 0) + num(r.amount));
      return { from: from || monthStart(), to: to || today(), total: r2(rows.reduce((s, r) => s + num(r.amount), 0)), by_category: by, rows: rows.slice(0, 25).map((r) => ({ id: r.id, date: r.expense_date, category: r.category, note: r.description, amount: r.amount })) };
    },
  },
  {
    name: 'delete_expense', group: 'expenses', label: 'Preparing delete…', write: true,
    description: 'Delete one expense by id (get the id from list_expenses).',
    parameters: obj({ expense_id: N('Expense id') }, ['expense_id']),
    prepare: async (a, c) => {
      const rows = await api.get('/expenses?' + new URLSearchParams({ from: '2000-01-01', to: '2100-01-01' }));
      const r = rows.find((x) => String(x.id) === String(a.expense_id));
      if (!r) throw new Error('Expense not found.');
      return { title: 'Delete expense?', lines: [`${c.money(r.amount)} · ${r.category}`, r.description || '', `Date: ${r.expense_date}`].filter(Boolean), danger: true, r };
    },
    run: async (a, c, prep) => { await api.del(`/expenses/${prep.r.id}`); return { success: true }; },
  },

  /* ============ REPORTS ============ */
  {
    name: 'get_dashboard', group: 'reports', label: 'Loading dashboard…',
    description: "Shop overview: today's and this month's sales, expenses, estimated profit, stock value, dues, top sellers, payment methods, last 7 days.",
    parameters: obj(),
    run: async () => {
      const d = await api.get('/dashboard');
      return {
        today: d.today, this_month: d.month, estimated_net_profit: r2(num(d.month?.gross_profit) - num(d.month?.expenses)), stock_value: d.stock_value,
        outstanding_dues: d.dues, customers: d.customers, payment_methods: d.methods, top_products: d.top_products, last_7_days: (d.last30 || []).slice(-7),
      };
    },
  },
  {
    name: 'sales_report', group: 'reports', label: 'Building report…',
    description: 'Totals for any date range: bills, sales, collected, due and status counts.',
    parameters: obj({ from: S('YYYY-MM-DD (default: first of this month)'), to: S('YYYY-MM-DD (default: today)') }),
    run: async ({ from, to }) => {
      const f = from || monthStart(); const t = to || today();
      const rows = await api.get('/sales?' + new URLSearchParams({ q: '', status: '', from: f, to: t }));
      const total = rows.reduce((s, r) => s + num(r.grand_total), 0); const due = rows.reduce((s, r) => s + num(r.due_amount), 0);
      const status = {}; for (const r of rows) status[r.payment_status] = (status[r.payment_status] || 0) + 1;
      return { from: f, to: t, bills: rows.length, sales_total: r2(total), collected: r2(total - due), due: r2(due), by_status: status };
    },
  },

  /* ============ NAVIGATION ============ */
  {
    name: 'open_page', group: 'nav', label: 'Opening page…',
    description: 'Take the user to a screen of the app.',
    parameters: obj({ page: S('Page', { enum: ['dashboard', 'billing', 'bill_history', 'inventory', 'low_stock', 'customers', 'dues', 'returns', 'expenses', 'settings'] }) }, ['page']),
    run: async ({ page }, c) => {
      const map = { dashboard: '/', billing: '/billing', bill_history: '/bills', inventory: '/products', low_stock: '/products?low=1', customers: '/customers', dues: '/dues', returns: '/returns', expenses: '/expenses', settings: '/settings' };
      if (!map[page]) throw new Error('Unknown page');
      if (page === 'settings' && c.user.role !== 'admin') throw new Error('Only admins can open Settings.');
      c.navigate(map[page]);
      return { success: true, opened: page };
    },
  },
];

const BY_NAME = Object.fromEntries(TOOLS.map((t) => [t.name, t]));
export const getTool = (name) => BY_NAME[name];

const toSchema = (t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } });

/* Small local models get a trimmed tool list (fewer tokens, fewer wrong picks); cloud models get everything. */
const GROUP_WORDS = {
  products: /product|stock|item|price|barcode|inventory|categor|unit|supplier|restock|rate|maal|saman/,
  customers: /customer|client|phone|grahak/,
  bills: /bill|invoice|sale|sell|sold|receipt|payment|paid|cash|upi|card|discount/,
  dues: /due|udhar|owe|pending|reminder|whatsapp|collect/,
  returns: /return|refund|exchange|damag/,
  expenses: /expense|kharcha|rent|salary|spent|spend/,
  reports: /report|profit|revenue|today|month|week|total|summary|top|dashboard/,
};
export function toolSchemas(text = '', trim = false) {
  if (!trim) return TOOLS.map(toSchema);
  const t = lc(text);
  const want = new Set(['nav']);
  for (const [g, re] of Object.entries(GROUP_WORDS)) if (re.test(t)) want.add(g);
  if (want.has('bills')) { want.add('products'); want.add('customers'); }
  if (want.has('returns')) want.add('bills');
  if (want.size === 1) ['products', 'bills', 'reports'].forEach((g) => want.add(g));
  return TOOLS.filter((x) => want.has(x.group)).map(toSchema);
}