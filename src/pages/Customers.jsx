import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, PageHeader, Table, Badge, Modal, Field, SearchBox, inp, btnPrimary, btnDanger, card, fmtDate, Icon } from '../ui.jsx';

export default function Customers() {
  const { money, toast } = useApp();
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);

  const load = () => api.get('/customers?q=' + encodeURIComponent(q)).then(setRows);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [q]);

  const open = async (c) => setEdit(await api.get(`/customers/${c.id}`));
  const totalDue = rows.reduce((s, c) => s + c.due, 0);

  return (
    <>
      <div className={card}>
        <div className="flex flex-wrap items-center gap-2 p-2.5 border-b border-slate-300">
          <h2 className="text-base font-semibold text-slate-800 mr-auto">Customers</h2>
          {totalDue > 0 && <span className="text-sm text-red-600 font-semibold">Total due {money(totalDue)}</span>}
          <SearchBox value={q} onChange={setQ} placeholder="Search name, phone or code" />
          <button onClick={() => setEdit({ name: '', phone: '', email: '', address: '' })} className={btnPrimary}><Icon name="plus" /> Add Customer</button>
        </div>
        <Table minRows={12} rows={rows} empty="No customers yet" onRow={open} cols={[
          { h: 'Code', r: (c) => c.customer_code, cls: 'hidden sm:table-cell' },
          { h: 'Customer', r: (c) => c.name },
          { h: 'Phone', r: (c) => c.phone },
          { h: 'Total Spent', r: (c) => money(c.total_spent), right: true, cls: 'hidden md:table-cell' },
          { h: 'Due', r: (c) => (c.due > 0 ? <span className="text-red-600 font-semibold">{money(c.due)}</span> : '—'), right: true },
        ]} />
      </div>
      {edit && <CustomerForm item={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); toast('Customer saved'); }} />}
    </>
  );
}

function CustomerForm({ item, onClose, onSaved }) {
  const { money, toast } = useApp();
  const [f, setF] = useState(item);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => { try { f.id ? await api.put(`/customers/${f.id}`, f) : await api.post('/customers', f); onSaved(); } catch (e) { toast(e.message, 'err'); } };
  const del = async () => {
    if (!confirm(`Delete ${f.name}?`)) return;
    try { await api.del(`/customers/${f.id}`); onSaved(); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <Modal title={f.id ? f.customer_code : 'Add customer'} onClose={onClose}>
      <div className="space-y-3">
        <Field label="Name *"><input className={inp} value={f.name} onChange={set('name')} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone *"><input className={inp} value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input className={inp} value={f.email || ''} onChange={set('email')} /></Field>
        </div>
        <Field label="Address"><textarea rows="2" className={inp} value={f.address || ''} onChange={set('address')} /></Field>
      </div>
      <div className="flex gap-2 mt-5">
        {f.id && <button onClick={del} className={btnDanger}><Icon name="trash" /></button>}
        <button onClick={save} className={`${btnPrimary} flex-1`}><Icon name="save" /> Save customer</button>
      </div>
      {f.sales?.length > 0 && (
        <div className="mt-6">
          <h4 className="font-bold text-sm text-slate-800 mb-2">Bills ({f.sales.length})</h4>
          <div className="divide-y divide-slate-200 border border-slate-300 max-h-60 overflow-y-auto">
            {f.sales.map((s) => (
              <div key={s.id} className="py-2.5 flex justify-between text-sm">
                <div><p className="font-semibold">{s.invoice_no}</p><p className="text-xs text-slate-400">{fmtDate(s.created_at)}</p></div>
                <div className="text-right"><p className="font-semibold">{money(s.grand_total)}</p><Badge kind={s.payment_status} /></div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
