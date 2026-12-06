import { useEffect, useState } from 'react';
import { api } from './api.js';
import { useApp, Modal, inp, btnPrimary, Empty, Icon } from './ui.jsx';

const TABS = [
  { key: 'categories', label: 'Categories', icon: 'tag', one: 'category' },
  { key: 'units', label: 'Units', icon: 'ruler', one: 'unit' },
  { key: 'suppliers', label: 'Suppliers', icon: 'truck', one: 'supplier' },
];

export default function ManageLists({ onClose, onChange }) {
  const { toast } = useApp();
  const [tab, setTab] = useState('categories');
  const [rows, setRows] = useState([]);
  const [f, setF] = useState({ name: '', phone: '' });
  const t = TABS.find((x) => x.key === tab);

  const load = () => api.get('/' + tab).then(setRows);
  useEffect(() => { setF({ name: '', phone: '' }); load(); }, [tab]);

  const add = async () => {
    if (!f.name.trim()) return;
    try { await api.post('/' + tab, f); setF({ name: '', phone: '' }); await load(); onChange(); } catch (e) { toast(e.message, 'err'); }
  };
  const del = async (r) => {
    const note = tab === 'units' ? '' : ' Products using it will just have it cleared.';
    if (!confirm(`Delete "${r.name}"?${note}`)) return;
    await api.del(`/${tab}/${r.id}`); await load(); onChange();
  };

  return (
    <Modal title="Manage lists" onClose={onClose}>
      <div className="grid grid-cols-3 border border-slate-300 rounded overflow-hidden mb-4">
        {TABS.map((x) => (
          <button key={x.key} onClick={() => setTab(x.key)} className={`py-2 text-sm font-medium inline-flex items-center justify-center ${tab === x.key ? 'bg-blue-700 text-white' : 'text-slate-600 bg-white'}`}>
            <Icon name={x.icon} className="mr-1.5" />{x.label}
          </button>
        ))}
      </div>

      <div className="flex gap-2 mb-4" onKeyDown={(e) => e.key === 'Enter' && add()}>
        <input className={inp} placeholder={tab === 'units' ? 'e.g. pcs, kg, box' : `New ${t.one} name`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        {tab === 'suppliers' && <input className={`${inp} !w-40`} placeholder="Phone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}
        <button onClick={add} className={btnPrimary}><Icon name="plus" /></button>
      </div>

      {rows.length ? (
        <div className="divide-y divide-slate-200 border border-slate-300 px-3 max-h-72 overflow-y-auto">
          {rows.map((r) => (
            <div key={r.id} className="py-2.5 flex items-center justify-between text-sm">
              <div className="min-w-0"><p className="font-medium text-slate-800 truncate">{r.name}</p>{r.phone && <p className="text-xs text-slate-400">{r.phone}</p>}</div>
              <button onClick={() => del(r)} className="text-slate-400 hover:text-red-500 px-2"><Icon name="trash" /></button>
            </div>
          ))}
        </div>
      ) : <Empty icon={t.icon} text={`No ${t.label.toLowerCase()} yet. Add your first one above.`} />}
    </Modal>
  );
}
