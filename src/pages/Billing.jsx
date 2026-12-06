import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useApp, Modal, Field, SearchBox, Icon, inp, btnPrimary, btnGhost, card } from '../ui.jsx';
import Receipt from '../Receipt.jsx';
import Scanner from '../Scanner.jsx';
import UpiQr from '../UpiQr.jsx';

// compare phone numbers by their 10 digits only (ignores +91, spaces, dashes)
const norm = (v) => { let d = String(v || '').replace(/\D/g, ''); if (d.length > 10 && d.startsWith('91')) d = d.slice(-10); else if (d.length === 11 && d[0] === '0') d = d.slice(1); return d; };

export default function Billing() {
  const { money, settings, toast, reloadAlerts } = useApp();
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [q, setQ] = useState('');
  const [cart, setCart] = useState([]);
  const [phone, setPhone] = useState('');
  const [cname, setCname] = useState('');
  const [discount, setDiscount] = useState('');
  const [method, setMethod] = useState('cash');
  const [paid, setPaid] = useState('');
  const [tab, setTab] = useState('items');
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState(false);
  const cartRef = useRef([]); cartRef.current = cart;           // lets rapid scans see the latest cart
  const productsRef = useRef([]); productsRef.current = products;

  const loadProducts = () => api.get('/products').then(setProducts);
  const loadCustomers = () => api.get('/customers').then(setCustomers);
  useEffect(() => { loadProducts(); loadCustomers(); }, []);

  const add = (p) => {
    const cur = cartRef.current;
    const ex = cur.find((i) => i.id === p.id);
    const next = (+ex?.quantity || 0) + 1;
    if (next > p.stock_quantity) return toast(`Only ${p.stock_quantity} ${p.name} in stock`, 'err');
    const updated = ex ? cur.map((i) => (i.id === p.id ? { ...i, quantity: next } : i))
                       : [...cur, { id: p.id, name: p.name, unit: p.unit, stock: p.stock_quantity, quantity: 1, price: p.selling_price }];
    cartRef.current = updated; setCart(updated);
  };
  // camera / hardware scanner: match the barcode exactly and add the item to the cart
  const onScanned = (code) => {
    const hit = productsRef.current.find((p) => p.barcode.toLowerCase() === code.toLowerCase());
    if (hit) { add(hit); toast(`Added: ${hit.name}`); } else toast(`No product with barcode ${code}`, 'err');
  };
  const upd = (id, patch) => setCart(cart.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const remove = (id) => setCart(cart.filter((i) => i.id !== id));

  const onSearchEnter = (e) => {
    if (e.key !== 'Enter') return;
    const hit = products.find((p) => p.barcode.toLowerCase() === q.trim().toLowerCase());
    if (hit) { add(hit); setQ(''); }
  };

  const subtotal = cart.reduce((s, i) => s + (+i.quantity || 0) * (+i.price || 0), 0);
  const disc = Math.min(Math.max(+discount || 0, 0), subtotal);
  const tax = ((subtotal - disc) * (+settings.tax_rate || 0)) / 100;
  const grand = Math.round((subtotal - disc + tax) * 100) / 100;
  const paidNum = paid === '' ? grand : Math.min(Math.max(+paid, 0), grand);
  const due = Math.round((grand - paidNum) * 100) / 100;
  const qtyTotal = cart.reduce((s, i) => s + (+i.quantity || 0), 0);

  // customer = identified by phone number (required). Known number -> existing customer, new number -> saved automatically
  const pn = norm(phone);
  const matched = pn ? customers.find((c) => norm(c.phone) === pn) : null;
  const suggestions = !matched && pn.length >= 3 ? customers.filter((c) => norm(c.phone).includes(pn)).slice(0, 5) : [];
  const phoneOk = !!matched || pn.length === 10;

  const shown = products.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()) || p.barcode.toLowerCase().includes(q.toLowerCase())).slice(0, 60);

  const submit = async () => {
    setBusy(true);
    try {
      const sale = await api.post('/sales', {
        customer_id: matched?.id || null, customer_name: cname, customer_phone: phone,
        items: cart.map((i) => ({ product_id: i.id, quantity: i.quantity, unit_price: i.price })),
        discount: disc, payment_method: method, paid_amount: paid,
      });
      setReceipt(sale); setCart([]); setDiscount(''); setPaid(''); setPhone(''); setCname(''); setTab('items');
      loadProducts(); loadCustomers(); reloadAlerts();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  const cellInp = 'w-full px-1.5 py-1 border border-slate-300 rounded text-sm text-right focus:outline-none focus:border-blue-600';

  return (
    <>
      <div className="lg:hidden grid grid-cols-2 border border-slate-300 rounded mb-3 overflow-hidden bg-white">
        {[['items', 'Items'], ['cart', `Cart (${cart.length})`]].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`py-2 text-sm font-medium ${tab === k ? 'bg-blue-700 text-white' : 'text-slate-600'}`}>{l}</button>
        ))}
      </div>

      <div className="grid lg:grid-cols-5 gap-3">
        {/* ---------- product picker (click a row to add) ---------- */}
        <div className={`lg:col-span-3 ${tab === 'items' ? '' : 'hidden lg:block'}`}>
          <div className={card}>
            <div className="p-2.5 border-b border-slate-300 flex items-center gap-2" onKeyDown={onSearchEnter}>
              <h2 className="text-base font-semibold text-slate-800 hidden sm:block mr-2">Billing</h2>
              <SearchBox value={q} onChange={setQ} placeholder="Search product or scan barcode…" onScan={() => setScan(true)} />
            </div>
            <div className="max-h-[70vh] overflow-auto">
              <table className="grid-table">
                <thead><tr><th className="rn">#</th><th>Product Name</th><th className="num">Stock</th><th className="num">Rate</th></tr></thead>
                <tbody>
                  {shown.map((p, n) => {
                    const out = p.stock_quantity <= 0;
                    return (
                      <tr key={p.id} onClick={() => !out && add(p)} className={out ? 'opacity-50' : 'cursor-pointer'}>
                        <td className="rn">{n + 1}</td>
                        <td>{p.name}</td>
                        <td className={`num ${out ? 'text-red-600' : p.stock_quantity <= p.min_stock ? 'text-orange-600' : ''}`}>{out ? 'Out' : `${p.stock_quantity} ${p.unit || ''}`}</td>
                        <td className="num">{money(p.selling_price)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!shown.length && <p className="text-center text-sm text-slate-400 py-6">{products.length ? 'No product matches your search' : 'Add products first from the Inventory page'}</p>}
            </div>
          </div>
        </div>

        {/* ---------- cart ---------- */}
        <div className={`lg:col-span-2 ${tab === 'cart' ? '' : 'hidden lg:block'}`}>
          <div className={`${card} lg:sticky lg:top-14`}>
            <div className="px-3 py-2 border-b border-slate-300 bg-slate-50 font-semibold text-slate-800">Cart</div>

            <div className="max-h-64 overflow-auto">
              <table className="grid-table">
                <thead><tr><th>Item</th><th className="num w-20">Qty</th><th className="num w-24">Rate</th><th className="num">Amount</th><th /></tr></thead>
                <tbody>
                  {cart.map((i) => (
                    <tr key={i.id}>
                      <td className="!whitespace-normal">{i.name}</td>
                      <td><input type="number" min="0" step="any" value={i.quantity} onChange={(e) => upd(i.id, { quantity: e.target.value })} className={cellInp} /></td>
                      <td><input type="number" min="0" step="any" value={i.price} onChange={(e) => upd(i.id, { price: e.target.value })} className={cellInp} /></td>
                      <td className="num">{money((+i.quantity || 0) * (+i.price || 0))}</td>
                      <td><button onClick={() => remove(i.id)} className="text-slate-400 hover:text-red-500"><Icon name="trash" className="text-base" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!cart.length && <p className="text-center text-sm text-slate-400 py-6">Click a product to add it</p>}
            </div>

            <div className="space-y-3 border-t border-slate-300 p-3">
              <Field label="Customer phone *">
                <div className="relative">
                  <input className={`${inp} ${pn && !phoneOk ? '!border-red-400' : ''}`} type="tel" inputMode="numeric" placeholder="10-digit mobile number"
                    value={phone} onChange={(e) => setPhone(e.target.value)} />
                  {suggestions.length > 0 && (
                    <div className="absolute z-20 left-0 right-0 top-full mt-1 bg-white border border-slate-300 rounded shadow-lg divide-y divide-slate-100">
                      {suggestions.map((c) => (
                        <button key={c.id} type="button" onMouseDown={() => setPhone(c.phone)} className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 flex justify-between gap-2">
                          <span className="truncate">{c.name}</span><span className="text-slate-500 shrink-0">{c.phone}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </Field>
              {matched ? (
                <div className="flex items-center justify-between gap-2 rounded border border-green-200 bg-green-50 px-3 py-2 text-sm">
                  <div className="min-w-0"><p className="font-semibold text-green-900 truncate">{matched.name}</p><p className="text-xs text-green-800">{matched.customer_code} · spent {money(matched.total_spent)}</p></div>
                  {matched.due > 0 && <span className="shrink-0 text-red-600 font-semibold text-xs">Old due {money(matched.due)}</span>}
                </div>
              ) : pn ? (
                phoneOk ? (
                  <div className="space-y-1">
                    <input className={inp} placeholder="Customer name (optional)" value={cname} onChange={(e) => setCname(e.target.value)} />
                    <p className="text-xs text-slate-500">New customer. They will be saved to the Customers list when you complete the sale.</p>
                  </div>
                ) : <p className="text-xs text-red-600">Enter the full 10-digit mobile number ({pn.length}/10)</p>
              ) : <p className="text-xs text-slate-500">Type the phone number to find or add the customer.</p>}
              <div className="grid grid-cols-2 gap-2">
                <Field label="Discount"><input type="number" min="0" className={inp} value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" /></Field>
                <Field label="Payment method">
                  <select className={inp} value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Cash</option><option value="card">Card</option><option value="online">Online / UPI</option></select>
                </Field>
              </div>
              {method === 'online' && settings.upi_id && cart.length > 0 && paidNum > 0 && (
                <div className="flex justify-center rounded border border-slate-200 bg-white py-3"><UpiQr amount={paidNum} size={150} /></div>
              )}
              {method === 'online' && !settings.upi_id && <p className="text-xs text-slate-500">Add your UPI ID in Settings → Billing &amp; Tax to show a payment QR here.</p>}
              <Field label={`Amount received (blank = full ${money(grand)})`}><input type="number" min="0" className={inp} value={paid} onChange={(e) => setPaid(e.target.value)} placeholder={String(grand)} /></Field>
            </div>

            <div className="border-t border-slate-300 p-3 text-sm space-y-1 bg-slate-50">
              <div className="flex justify-between text-slate-600"><span>Subtotal ({qtyTotal} qty)</span><span>{money(subtotal)}</span></div>
              {disc > 0 && <div className="flex justify-between text-slate-600"><span>Discount</span><span>- {money(disc)}</span></div>}
              {tax > 0 && <div className="flex justify-between text-slate-600"><span>Tax ({settings.tax_rate}%)</span><span>{money(tax)}</span></div>}
              <div className="flex justify-between text-lg font-bold text-slate-800"><span>Total</span><span>{money(grand)}</span></div>
              {due > 0 && <div className="flex justify-between text-red-600 font-semibold"><span>Due</span><span>{money(due)}</span></div>}
              <button disabled={!cart.length || busy || !phoneOk} onClick={submit} className={`${btnPrimary} w-full mt-3`}>
                <Icon name={busy ? 'spinner' : 'check'} /> Complete Sale
              </button>
              {!!cart.length && !phoneOk && <p className="text-xs text-red-600 text-center">Enter the customer's phone number to complete the sale</p>}
              {!!cart.length && <button onClick={() => setCart([])} className={`${btnGhost} w-full`}>Clear Cart</button>}
            </div>
          </div>
        </div>
      </div>

      {/* floating cart bar on mobile */}
      {tab === 'items' && cart.length > 0 && (
        <button onClick={() => setTab('cart')} className="lg:hidden fixed left-3 right-3 bottom-20 z-40 bg-blue-700 text-white rounded shadow-lg px-4 py-3 flex items-center justify-between font-medium">
          <span className="inline-flex items-center gap-2"><Icon name="cart" className="text-lg" />{cart.length} item{cart.length > 1 ? 's' : ''}</span><span>{money(grand)} · View cart</span>
        </button>
      )}

      {scan && <Scanner title="Scan items to bill" continuous onDetect={onScanned} onClose={() => setScan(false)} hint="Point the camera at each barcode. Items are added to the cart one by one." />}
      {receipt && <Modal title="Sale complete" onClose={() => setReceipt(null)}>
        <Receipt sale={receipt} />
        {settings.upi_id && <div className="flex justify-center mt-3 pt-3 border-t border-dashed border-slate-300"><UpiQr amount={receipt.due_amount > 0 ? receipt.due_amount : 0} note={receipt.invoice_no} size={130} /></div>}
      </Modal>}
    </>
  );
}