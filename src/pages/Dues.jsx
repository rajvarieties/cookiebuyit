import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, Stat, Table, Modal, Field, Icon, Loading, SearchBox, inp, btnPrimary, btnGhost, card, fmtDate } from '../ui.jsx';

// WhatsApp wants digits only with the country code; assume India for 10-digit numbers
const waLink = (phone, text) => {
  let n = String(phone || '').replace(/\D/g, '');
  if (n.length === 10) n = '91' + n;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
};

export default function Dues() {
  const { money, settings, toast } = useApp();
  const [d, setD] = useState(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [pay, setPay] = useState(null);

  const load = () => api.get('/dues').then(setD);
  useEffect(() => { load(); }, []);
  if (!d) return <Loading />;

  const rows = d.rows.filter((r) =>
    (filter === 'all' || r.days >= d.overdue_days) &&
    (!q || r.name.toLowerCase().includes(q.toLowerCase()) || (r.phone || '').includes(q)));

  const remind = (r) => {
    if (!r.phone) return toast('This customer has no phone number', 'err');
    const text = `Hello ${r.name}, this is a gentle reminder from ${settings.shop_name}. Your pending amount is ${money(r.due)}. Please pay at your earliest convenience. Thank you!`;
    window.open(waLink(r.phone, text), '_blank', 'noopener');
  };

  const rowBtn = 'w-9 h-9 rounded border flex items-center justify-center text-lg';

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3 mb-3">
        <Stat label="Customers Owe You" value={money(d.summary.total)} valueClass={d.summary.total > 0 ? 'text-red-600' : 'text-slate-800'} />
        <Stat label="Customers" value={d.summary.customers} />
        <Stat label={`Overdue (${d.overdue_days}+ days)`} value={money(d.summary.overdue_amount)} sub={`${d.summary.overdue_count} customer${d.summary.overdue_count === 1 ? '' : 's'}`} valueClass={d.summary.overdue_amount > 0 ? 'text-orange-600' : 'text-slate-800'} />
        <Stat label="Collected (This Month)" value={money(d.summary.collected_month)} valueClass="text-green-700" />
      </div>

      <div className={card}>
        <div className="flex flex-wrap items-center gap-2 p-2.5 border-b border-slate-300">
          <h2 className="text-base font-semibold text-slate-800 mr-auto">Customer Dues</h2>
          <SearchBox value={q} onChange={setQ} placeholder="Search name or phone…" />
          <select className={`${inp} !w-auto`} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">Open dues</option><option value="overdue">Overdue only</option>
          </select>
        </div>
        <Table rows={rows.map((r) => ({ ...r, id: r.gkey }))} minRows={8} empty="No pending dues. Nice!" cols={[
          { h: 'Customer', r: (r) => <><span>{r.name}</span><span className="block text-xs text-slate-400 sm:hidden">{r.phone}</span></> },
          { h: 'Phone', r: (r) => r.phone, cls: 'hidden sm:table-cell' },
          { h: 'Bills', r: (r) => r.bills, right: true, cls: 'hidden md:table-cell' },
          { h: 'Pending Since', r: (r) => `${r.days} day${r.days === 1 ? '' : 's'}`, cls: 'hidden md:table-cell' },
          { h: 'Due', r: (r) => <span className={`font-semibold ${r.days >= d.overdue_days ? 'text-orange-600' : 'text-red-600'}`}>{money(r.due)}</span>, right: true },
          { h: '', r: (r) => (
            <div className="flex justify-end gap-1.5">
              <button onClick={() => setPay(r)} title="Collect payment" aria-label="Collect payment" className={`${rowBtn} bg-blue-700 border-blue-700 text-white`}><Icon name="rupee" /></button>
              <button onClick={() => remind(r)} title="Remind on WhatsApp" aria-label="Remind on WhatsApp" className={`${rowBtn} bg-white border-slate-300 text-slate-700`}><Icon name="message" /></button>
            </div>) },
        ]} />
      </div>

      <div className={`${card} mt-3`}>
        <div className="px-3 py-2 border-b border-slate-300 bg-slate-50 font-semibold text-slate-800">Recent Collections</div>
        <Table rowNo={false} rows={d.recent} empty="No collections yet" cols={[
          { h: 'Customer', r: (p) => p.customer_name },
          { h: 'Invoice', r: (p) => p.invoice_no, cls: 'hidden sm:table-cell' },
          { h: 'Method', r: (p) => <span className="capitalize">{p.method}</span>, cls: 'hidden sm:table-cell' },
          { h: 'Date', r: (p) => fmtDate(p.created_at, true), cls: 'hidden md:table-cell' },
          { h: 'Amount', r: (p) => <span className="text-green-700 font-semibold">+{money(p.amount)}</span>, right: true },
        ]} />
      </div>

      {pay && <CollectModal row={pay} onClose={() => setPay(null)} onDone={(r) => { setPay(null); load(); toast(`Collected ${money(r.collected)}${r.remaining > 0 ? ` · ${money(r.remaining)} still due` : ''}`); }} />}
    </>
  );
}

function CollectModal({ row, onClose, onDone }) {
  const { money, toast } = useApp();
  const [bills, setBills] = useState([]);
  const [amount, setAmount] = useState(row.due);
  const [method, setMethod] = useState('cash');
  const [busy, setBusy] = useState(false);
  const who = { customer_id: row.customer_id || '', phone: row.phone || '', name: row.name };

  useEffect(() => { api.get('/dues/bills?' + new URLSearchParams(who)).then(setBills); }, []);

  const save = async () => {
    setBusy(true);
    try { onDone(await api.post('/dues/collect', { ...who, amount, method })); } catch (e) { toast(e.message, 'err'); setBusy(false); }
  };

  return (
    <Modal title={`Collect from ${row.name}`} onClose={onClose}>
      <p className="text-sm text-slate-600 mb-3">Total due <b className="text-red-600">{money(row.due)}</b>. Payment settles the oldest bills first.</p>
      <div className="border border-slate-300 rounded overflow-hidden mb-4 max-h-44 overflow-y-auto">
        <Table rowNo={false} rows={bills} cols={[
          { h: 'Invoice', r: (b) => b.invoice_no },
          { h: 'Date', r: (b) => fmtDate(b.created_at), cls: 'hidden sm:table-cell' },
          { h: 'Due', r: (b) => money(b.due_amount), right: true },
        ]} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount"><input type="number" min="0" className={inp} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
        <Field label="Method">
          <select className={inp} value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Cash</option><option value="card">Card</option><option value="online">Online / UPI</option></select>
        </Field>
      </div>
      <div className="flex gap-2 mt-4">
        <button onClick={() => setAmount(row.due)} className={btnGhost}>Full amount</button>
        <button disabled={busy} onClick={save} className={`${btnPrimary} flex-1`}><Icon name={busy ? 'spinner' : 'rupee'} /> Record payment</button>
      </div>
    </Modal>
  );
}
