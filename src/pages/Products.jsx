import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import ManageLists from '../ManageLists.jsx';
import Scanner from '../Scanner.jsx';
import { useApp, Stat, Table, Badge, stockKind, Modal, Field, SearchBox, Icon, IconBtn, inp, btnPrimary, btnDanger, card, downloadCSV, parseCSV } from '../ui.jsx';

const blank = { name: '', barcode: '', category_id: '', supplier_id: '', unit: '', purchase_price: '', selling_price: '', stock_quantity: '', min_stock: 5 };

export default function Products() {
  const { money, toast, reloadAlerts } = useApp();
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [cats, setCats] = useState([]);
  const [units, setUnits] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [manage, setManage] = useState(false);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [low, setLow] = useState(params.get('low') === '1');
  const [edit, setEdit] = useState(null);
  const [scan, setScan] = useState(false);
  const fileRef = useRef(null);

  const load = () => api.get('/products?q=' + encodeURIComponent(q)).then(setRows);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [q]);
  const loadLists = () => { api.get('/categories').then(setCats); api.get('/units').then(setUnits); api.get('/suppliers').then(setSuppliers); };
  useEffect(loadLists, []);
  useEffect(() => { setLow(params.get('low') === '1'); }, [params]);

  const toggleLow = () => { const next = !low; setLow(next); setParams(next ? { low: '1' } : {}); };
  const shown = rows.filter((p) => (!cat || String(p.category_id) === cat) && (!low || p.stock_quantity <= p.min_stock));
  const lowCount = rows.filter((p) => p.stock_quantity <= p.min_stock).length;
  const stockValue = rows.reduce((s, p) => s + p.stock_quantity * p.purchase_price, 0);
  const retailValue = rows.reduce((s, p) => s + p.stock_quantity * p.selling_price, 0);
  const openItem = (p) => setEdit({ ...p, category_id: p.category_id || '', supplier_id: p.supplier_id || '' });

  // scanning on the Inventory page: open the item if it exists, otherwise start a new one with that barcode
  const onScan = async (code) => {
    const list = await api.get('/products?q=' + encodeURIComponent(code));
    const hit = list.find((p) => p.barcode.toLowerCase() === code.toLowerCase());
    if (hit) { openItem(hit); toast(`Found: ${hit.name}`); }
    else { setEdit({ ...blank, barcode: code }); toast('New barcode, add the item details'); }
  };

  const doExport = () => downloadCSV('inventory.csv',
    ['Product Name', 'Barcode', 'Category', 'Supplier', 'Unit', 'Stock Qty', 'Purchase Rate', 'Selling Rate', 'Low Stock Alert'],
    shown.map((p) => [p.name, p.barcode, p.category_name || '', p.supplier_name || '', p.unit, p.stock_quantity, p.purchase_price, p.selling_price, p.min_stock]));

  // Import a CSV with the same columns as Export (only "Product Name" is required)
  const doImport = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    const [head, ...lines] = parseCSV(await file.text());
    const idx = (n) => head.findIndex((h) => h.trim().toLowerCase() === n.toLowerCase());
    const col = { name: idx('Product Name'), barcode: idx('Barcode'), cat: idx('Category'), unit: idx('Unit'), qty: idx('Stock Qty'), pr: idx('Purchase Rate'), sr: idx('Selling Rate'), min: idx('Low Stock Alert') };
    if (col.name < 0) return toast('CSV needs a "Product Name" column (use Export to get the format)', 'err');
    const catMap = Object.fromEntries(cats.map((c) => [c.name.toLowerCase(), c.id]));
    let ok = 0, fail = 0;
    for (const r of lines) {
      const g = (i) => (i >= 0 ? (r[i] || '').trim() : '');
      if (!g(col.name)) continue;
      try {
        const cname = g(col.cat);
        if (cname && !catMap[cname.toLowerCase()]) { const c = await api.post('/categories', { name: cname }); catMap[cname.toLowerCase()] = c.id; }
        await api.post('/products', {
          name: g(col.name), barcode: g(col.barcode), category_id: cname ? catMap[cname.toLowerCase()] : '', supplier_id: '', unit: g(col.unit),
          purchase_price: g(col.pr) || 0, selling_price: g(col.sr) || 0, stock_quantity: g(col.qty) || 0, min_stock: g(col.min) || 5,
        });
        ok++;
      } catch { fail++; }
    }
    toast(`Imported ${ok} product${ok === 1 ? '' : 's'}${fail ? `, ${fail} skipped` : ''}`, fail && !ok ? 'err' : 'ok');
    load(); loadLists(); reloadAlerts();
  };

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3 mb-3">
        <Stat label="Total Stock Value" value={money(stockValue)} />
        <Stat label="Stock Value (at selling rate)" value={money(retailValue)} />
        <Stat label="Total Items" value={rows.length} />
        <Stat label="Low / Out of Stock" value={lowCount} valueClass={lowCount ? 'text-orange-600' : 'text-slate-800'} />
      </div>

      <div className={card}>
        {/* Toolbar: row 1 title + add, row 2 search, row 3 filters and tools. Same square buttons on every screen. */}
        <div className="p-2.5 border-b border-slate-300 space-y-2 md:space-y-0 md:flex md:flex-wrap md:items-center md:gap-2">
          <div className="flex items-center justify-between gap-2 md:mr-auto">
            <h2 className="text-base font-semibold text-slate-800">Inventory Items</h2>
            <button onClick={() => setEdit({ ...blank })} className={`${btnPrimary} md:hidden`}><Icon name="plus" /> Add Item</button>
          </div>
          <SearchBox value={q} onChange={setQ} placeholder="Search name or barcode…" onScan={() => setScan(true)} />
          <div className="flex items-center gap-2">
            <select className={`${inp} !w-auto min-w-0 flex-1 md:flex-none`} value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">All categories</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <IconBtn icon="warn" title={`Low stock only (${lowCount})`} active={low} onClick={toggleLow} />
            <IconBtn icon="upload" title="Import CSV" onClick={() => fileRef.current.click()} />
            <IconBtn icon="download" title="Export CSV" onClick={doExport} />
            <IconBtn icon="list" title="Categories, units & suppliers" onClick={() => setManage(true)} />
            <button onClick={() => setEdit({ ...blank })} className={`${btnPrimary} hidden md:inline-flex`}><Icon name="plus" /> Add Item</button>
          </div>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={doImport} />
        </div>

        <Table rows={shown} minRows={12} empty="No products yet. Click Add Item." onRow={openItem} cols={[
          { h: 'Product Name', r: (p) => p.name },
          { h: 'Barcode', r: (p) => <span className="text-slate-500">{p.barcode}</span>, cls: 'hidden xl:table-cell' },
          { h: 'Category', r: (p) => p.category_name || '', cls: 'hidden md:table-cell' },
          { h: 'Unit', r: (p) => p.unit, cls: 'hidden md:table-cell' },
          { h: 'Stock Qty', r: (p) => p.stock_quantity, right: true },
          { h: 'Purchase Rate', r: (p) => money(p.purchase_price), right: true, cls: 'hidden md:table-cell' },
          { h: 'Selling Rate', r: (p) => money(p.selling_price), right: true, cls: 'hidden md:table-cell' },
          { h: 'Stock Value', r: (p) => money(p.stock_quantity * p.purchase_price), right: true, cls: 'hidden lg:table-cell' },
          { h: 'Status', r: (p) => <Badge kind={stockKind(p)} /> },
        ]} />
        <div className="px-3 py-1.5 text-xs text-slate-500 border-t border-slate-300 bg-slate-50">Total Items: {shown.length}</div>
      </div>

      {edit && <ProductForm item={edit} all={rows} cats={cats} units={units} suppliers={suppliers} onManage={() => setManage(true)} onClose={() => setEdit(null)}
        onSaved={() => { setEdit(null); load(); reloadAlerts(); toast('Product saved'); }} />}
      {manage && <ManageLists onClose={() => setManage(false)} onChange={loadLists} />}
      {scan && <Scanner title="Scan barcode" onDetect={onScan} onClose={() => setScan(false)} />}
    </>
  );
}

function ProductForm({ item, all, cats, units, suppliers, onManage, onClose, onSaved }) {
  const { toast } = useApp();
  const [f, setF] = useState(item);
  const [scan, setScan] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    try { f.id ? await api.put(`/products/${f.id}`, f) : await api.post('/products', f); onSaved(); } catch (e) { toast(e.message, 'err'); }
  };
  const del = async () => {
    if (!confirm(`Delete ${f.name}? Old bills will keep their record.`)) return;
    await api.del(`/products/${f.id}`); onSaved();
  };
  const onBarcode = (code) => {
    const dup = all.find((p) => p.barcode.toLowerCase() === code.toLowerCase() && p.id !== f.id);
    if (dup) toast(`That barcode is already used by "${dup.name}"`, 'err');
    else { setF((cur) => ({ ...cur, barcode: code })); toast('Barcode added'); }
  };

  return (
    <Modal title={f.id ? 'Edit product' : 'Add product'} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Product name *" className="col-span-2"><input className={inp} value={f.name} onChange={set('name')} autoFocus /></Field>
        <Field label="Barcode (auto if blank)" className="col-span-2">
          <div className="flex gap-2">
            <input className={inp} value={f.barcode} onChange={set('barcode')} />
            <IconBtn icon="scan" title="Scan barcode" onClick={() => setScan(true)} className="!w-11 !border-blue-700 !text-blue-700" />
          </div>
        </Field>
        <Field label="Unit">
          <select className={inp} value={f.unit} onChange={set('unit')}>
            <option value="">{units.length ? 'None' : 'No units added yet'}</option>
            {f.unit && !units.some((u) => u.name === f.unit) && <option>{f.unit}</option>}
            {units.map((u) => <option key={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="Category">
          <select className={inp} value={f.category_id} onChange={set('category_id')}>
            <option value="">{cats.length ? 'None' : 'No categories added yet'}</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Supplier" className="col-span-2">
          <select className={inp} value={f.supplier_id} onChange={set('supplier_id')}>
            <option value="">{suppliers.length ? 'None' : 'No suppliers added yet'}</option>
            {suppliers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <button type="button" onClick={onManage} className="col-span-2 text-left text-xs font-semibold text-blue-700 inline-flex items-center gap-1.5"><Icon name="plus" />Add or remove categories, units &amp; suppliers</button>
        <Field label="Purchase price"><input type="number" min="0" className={inp} value={f.purchase_price} onChange={set('purchase_price')} /></Field>
        <Field label="Selling price"><input type="number" min="0" className={inp} value={f.selling_price} onChange={set('selling_price')} /></Field>
        <Field label="Stock quantity"><input type="number" min="0" step="any" className={inp} value={f.stock_quantity} onChange={set('stock_quantity')} /></Field>
        <Field label="Low-stock alert at"><input type="number" min="0" className={inp} value={f.min_stock} onChange={set('min_stock')} /></Field>
      </div>
      <div className="flex gap-2 mt-5">
        {f.id && <button onClick={del} className={btnDanger} title="Delete product"><Icon name="trash" /></button>}
        <button onClick={save} className={`${btnPrimary} flex-1`}><Icon name="save" /> Save product</button>
      </div>
      {scan && <Scanner title="Scan product barcode" onDetect={onBarcode} onClose={() => setScan(false)} />}
    </Modal>
  );
}
