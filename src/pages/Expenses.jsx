import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, PageHeader, Table, Modal, Field, inp, btnPrimary, card, fmtDate, todayStr, monthStartStr, Icon } from '../ui.jsx';

const CATS = ['Rent', 'Utilities', 'Salaries', 'Supplies', 'Maintenance', 'Marketing', 'Transport', 'Other'];

export default function Expenses() {
  const { money, toast } = useApp();
  const [range, setRange] = useState({ from: monthStartStr(), to: todayStr() });
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(null);

  const load = () => api.get('/expenses?' + new URLSearchParams(range)).then(setRows);
  useEffect(() => { load(); }, [range]);

  const total = rows.reduce((s, r) => s + r.amount, 0);
  const save = async () => { try { await api.post('/expenses', form); setForm(null); load(); toast('Expense added'); } catch (e) { toast(e.message, 'err'); } };
  const del = async (r) => { if (confirm('Delete this expense?')) { await api.del(`/expenses/${r.id}`); load(); } };

  return (
    <>
      <div className={card}>
      <div className="flex flex-wrap items-center gap-2 p-2.5 border-b border-slate-300">
        <h2 className="text-base font-semibold text-slate-800 mr-auto">Expenses</h2>
        <input type="date" className={`${inp} !w-auto`} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
        <input type="date" className={`${inp} !w-auto`} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        <span className="font-semibold text-slate-800 text-sm">Total {money(total)}</span>
        <button onClick={() => setForm({ amount: '', category: 'Rent', description: '', expense_date: todayStr(), payment_method: 'cash' })} className={btnPrimary}><Icon name="plus" /> Add Expense</button>
      </div>
        <Table minRows={12} rows={rows} empty="No expenses in this period" cols={[
          { h: 'Date', r: (r) => fmtDate(r.expense_date) },
          { h: 'Category', r: (r) => r.category },
          { h: 'Note', r: (r) => <span className="text-slate-500">{r.description}</span>, cls: 'hidden sm:table-cell' },
          { h: 'Method', r: (r) => <span className="capitalize">{r.payment_method}</span>, cls: 'hidden md:table-cell' },
          { h: 'Amount', r: (r) => money(r.amount), right: true },
          { h: '', r: (r) => <button onClick={() => del(r)} className="text-slate-400 hover:text-red-500"><Icon name="trash" /></button>, right: true },
        ]} />
      </div>
      {form && (
        <Modal title="Add expense" onClose={() => setForm(null)}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount *"><input type="number" min="0" className={inp} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} autoFocus /></Field>
            <Field label="Date"><input type="date" className={inp} value={form.expense_date} onChange={(e) => setForm({ ...form, expense_date: e.target.value })} /></Field>
            <Field label="Category"><select className={inp} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Paid by"><select className={inp} value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value })}><option value="cash">Cash</option><option value="card">Card</option><option value="online">Online / UPI</option></select></Field>
            <Field label="Note" className="col-span-2"><input className={inp} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          </div>
          <button onClick={save} className={`${btnPrimary} w-full mt-5`}><Icon name="save" /> Save expense</button>
        </Modal>
      )}
    </>
  );
}
