import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, PageHeader, Table, Badge, Modal, Field, SearchBox, inp, btnPrimary, btnGhost, card, fmtDate, Icon } from '../ui.jsx';
import Receipt from '../Receipt.jsx';

export default function Bills() {
  const { money, toast } = useApp();
  const nav = useNavigate();
  const [f, setF] = useState({ q: '', status: '', from: '', to: '' });
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(null);

  const load = () => api.get('/sales?' + new URLSearchParams(f)).then(setRows);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [f]);

  return (
    <>
      <div className={card}>
      <div className="flex flex-wrap items-center gap-2 p-2.5 border-b border-slate-300">
        <h2 className="text-base font-semibold text-slate-800 mr-auto">Bill History</h2>
        <SearchBox value={f.q} onChange={(q) => setF({ ...f, q })} placeholder="Invoice, customer or phone" />
        <select className={`${inp} !w-auto`} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="">All status</option><option value="paid">Paid</option><option value="partial">Partial</option><option value="pending">Pending</option>
        </select>
        <input type="date" className={`${inp} !w-auto`} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <input type="date" className={`${inp} !w-auto`} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
      </div>
        <Table rows={rows} minRows={12} empty="No bills found" onRow={(r) => api.get(`/sales/${r.id}`).then(setOpen)} cols={[
          { h: 'Invoice', r: (r) => r.invoice_no },
          { h: 'Date', r: (r) => fmtDate(r.created_at, true), cls: 'hidden md:table-cell' },
          { h: 'Customer', r: (r) => r.customer_name, cls: 'hidden sm:table-cell' },
          { h: 'Phone', r: (r) => r.customer_phone, cls: 'hidden lg:table-cell' },
          { h: 'Total', r: (r) => money(r.grand_total), right: true },
          { h: 'Due', r: (r) => (r.due_amount > 0 ? <span className="text-red-600 font-semibold">{money(r.due_amount)}</span> : '—'), right: true, cls: 'hidden md:table-cell' },
          { h: 'Status', r: (r) => <Badge kind={r.payment_status} /> },
        ]} />
      </div>

      {open && (
        <Modal title={open.invoice_no} onClose={() => setOpen(null)}>
          <Receipt sale={open} />
          {open.due_amount > 0 && <CollectDue sale={open} onDone={(s) => { setOpen(s); load(); toast('Payment recorded'); }} />}
          <button onClick={() => nav(`/returns?sale=${open.id}`)} className={`${btnGhost} w-full mt-3 no-print`}><Icon name="undo" /> Return items from this bill</button>
        </Modal>
      )}
    </>
  );
}

function CollectDue({ sale, onDone }) {
  const { money, toast } = useApp();
  const [amount, setAmount] = useState(sale.due_amount);
  const [method, setMethod] = useState('cash');
  const save = async () => {
    try { onDone(await api.post(`/sales/${sale.id}/pay`, { amount, method })); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <div className="no-print mt-4 p-4 rounded bg-orange-50 border border-orange-200">
      <p className="text-sm font-semibold text-orange-800 mb-3">Collect payment · due {money(sale.due_amount)}</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Amount"><input type="number" className={inp} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Method"><select className={inp} value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Cash</option><option value="card">Card</option><option value="online">Online / UPI</option></select></Field>
      </div>
      <button onClick={save} className={`${btnPrimary} w-full mt-3`}><Icon name="rupee" /> Record payment</button>
    </div>
  );
}
