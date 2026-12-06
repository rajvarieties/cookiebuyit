import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, PageHeader, Table, Modal, Field, inp, btnPrimary, card, fmtDate, Icon } from '../ui.jsx';

export default function Returns() {
  const { money, toast } = useApp();
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [show, setShow] = useState(!!params.get('sale'));

  const load = () => api.get('/returns').then(setRows);
  useEffect(() => { load(); }, []);
  const close = () => { setShow(false); setParams({}); };

  return (
    <>
      <div className={card}>
        <div className="flex flex-wrap items-center gap-2 p-2.5 border-b border-slate-300">
          <h2 className="text-base font-semibold text-slate-800 mr-auto">Returns</h2>
          <button onClick={() => setShow(true)} className={btnPrimary}><Icon name="plus" /> New Return</button>
        </div>
        <Table minRows={12} rows={rows} empty="No returns recorded" cols={[
          { h: 'Return No', r: (r) => r.return_no },
          { h: 'Date', r: (r) => fmtDate(r.created_at, true), cls: 'hidden md:table-cell' },
          { h: 'Invoice', r: (r) => r.invoice_no },
          { h: 'Customer', r: (r) => r.customer_name, cls: 'hidden sm:table-cell' },
          { h: 'Reason', r: (r) => r.reason || '—', cls: 'hidden md:table-cell' },
          { h: 'Refund', r: (r) => money(r.refund_amount), right: true },
        ]} />
      </div>
      {show && <ReturnForm saleId={params.get('sale')} onClose={close} onSaved={(r) => { close(); load(); toast(`${r.return_no} saved · refund ${money(r.refund_amount)}`); }} />}
    </>
  );
}

function ReturnForm({ saleId, onClose, onSaved }) {
  const { money, toast } = useApp();
  const [inv, setInv] = useState('');
  const [sale, setSale] = useState(null);
  const [qty, setQty] = useState({});
  const [reason, setReason] = useState('Defective');

  const pick = (s) => { setSale(s); setQty({}); };
  useEffect(() => { if (saleId) api.get(`/sales/${saleId}`).then(pick).catch((e) => toast(e.message, 'err')); }, []);

  const find = async () => {
    const list = await api.get('/sales?q=' + encodeURIComponent(inv.trim()));
    const hit = list.find((s) => s.invoice_no.toLowerCase() === inv.trim().toLowerCase()) || list[0];
    if (!hit) return toast('No bill found', 'err');
    pick(await api.get(`/sales/${hit.id}`));
  };

  const ratio = sale && sale.subtotal > 0 ? sale.grand_total / sale.subtotal : 1;
  const refund = sale ? sale.items.reduce((s, i) => s + (+qty[i.id] || 0) * i.unit_price * ratio, 0) : 0;

  const save = async () => {
    try {
      onSaved(await api.post('/returns', {
        sale_id: sale.id, reason,
        items: sale.items.map((i) => ({ sale_item_id: i.id, quantity: +qty[i.id] || 0 })),
      }));
    } catch (e) { toast(e.message, 'err'); }
  };

  return (
    <Modal title="New return" onClose={onClose}>
      {!sale ? (
        <div className="flex gap-2">
          <input className={inp} placeholder="Invoice number e.g. INV26120001" value={inv} onChange={(e) => setInv(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && find()} autoFocus />
          <button onClick={find} className={btnPrimary}>Find</button>
        </div>
      ) : (
        <>
          <div className="p-3 rounded bg-slate-50 text-sm mb-4 flex justify-between">
            <div><p className="font-semibold">{sale.invoice_no}</p><p className="text-xs text-slate-500">{sale.customer_name}</p></div>
            <button onClick={() => setSale(null)} className="text-xs text-blue-600 font-semibold">Change</button>
          </div>
          <div className="space-y-2">
            {sale.items.map((i) => {
              const left = i.quantity - i.returned_qty;
              return (
                <div key={i.id} className="flex items-center gap-3 p-2.5 rounded border border-slate-200">
                  <div className="flex-1 min-w-0"><p className="text-sm font-semibold truncate">{i.product_name}</p><p className="text-xs text-slate-400">{money(i.unit_price)} · can return {left}</p></div>
                  <input type="number" min="0" max={left} step="any" disabled={left <= 0} placeholder="0" className="w-20 py-2 px-2 rounded-lg border border-slate-300 text-sm text-center"
                    value={qty[i.id] || ''} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} />
                </div>
              );
            })}
          </div>
          <Field label="Reason" className="mt-4">
            <select className={inp} value={reason} onChange={(e) => setReason(e.target.value)}>
              {['Defective', 'Wrong item', 'Customer changed mind', 'Damaged', 'Other'].map((r) => <option key={r}>{r}</option>)}
            </select>
          </Field>
          <div className="mt-4 p-3 rounded bg-green-50 flex justify-between font-bold text-green-800"><span>Refund</span><span>{money(refund)}</span></div>
          {sale.due_amount > 0 && <p className="text-xs text-slate-500 mt-2">This bill still has {money(sale.due_amount)} due, so the refund first reduces the due amount.</p>}
          <button disabled={refund <= 0} onClick={save} className={`${btnPrimary} w-full mt-4`}><Icon name="undo" /> Confirm return</button>
        </>
      )}
    </Modal>
  );
}
