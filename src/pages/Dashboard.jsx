import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, Stat, Badge, Table, Loading, BarChart, Icon, card, fmtDate, plural } from '../ui.jsx';

const Panel = ({ title, link, to, right, children, className = '' }) => (
  <div className={`${card} ${className}`}>
    <div className="flex items-center justify-between px-3 py-2 border-b border-slate-300 bg-slate-50">
      <h3 className="font-semibold text-slate-800">{title}</h3>
      {right || (link && <Link to={to} className="text-xs text-blue-700 font-medium">{link}</Link>)}
    </div>
    {children}
  </div>
);

const COLORS = ['#1d4ed8', '#0d9488', '#d97706', '#7c3aed', '#dc2626', '#64748b'];
const METHOD_NAMES = { cash: 'Cash', card: 'Card', online: 'Online / UPI' };

/* Donut chart: slices are drawn as stroke segments of one circle (circumference = 100) */
function Donut({ data, format, centerLabel }) {
  const total = data.reduce((s, x) => s + x.value, 0);
  if (!total) return <p className="text-center text-sm text-slate-400 py-10">No sales recorded this month</p>;
  let acc = 0;
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row lg:flex-col xl:flex-row">
      <svg viewBox="0 0 42 42" className="w-36 h-36 shrink-0" role="img" aria-label="Sales breakdown">
        <g transform="rotate(-90 21 21)">
        <circle cx="21" cy="21" r="15.915" fill="none" stroke="#e2e8f0" strokeWidth="6" />
        {data.map((x, i) => {
          const pct = (x.value / total) * 100, off = -acc; acc += pct;
          return <circle key={x.name} cx="21" cy="21" r="15.915" fill="none" stroke={COLORS[i % COLORS.length]} strokeWidth="6"
            strokeDasharray={`${pct} ${100 - pct}`} strokeDashoffset={off} />;
        })}
        </g>
        <text x="21" y="20.5" textAnchor="middle" fontSize="3" fill="#64748b">{centerLabel}</text>
        <text x="21" y="25" textAnchor="middle" fontSize="3.4" fontWeight="700" fill="#1e293b">{format(total)}</text>
      </svg>
      <ul className="w-full text-sm space-y-1.5 min-w-0">
        {data.map((x, i) => (
          <li key={x.name} className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: COLORS[i % COLORS.length] }} />
            <span className="truncate text-slate-700">{x.name}</span>
            <span className="ml-auto font-semibold text-slate-800 shrink-0">{format(x.value)}</span>
            <span className="w-10 text-right text-xs text-slate-500 shrink-0">{Math.round((x.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Dashboard() {
  const { money, alerts } = useApp();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [days, setDays] = useState(7);
  const [split, setSplit] = useState('methods');
  useEffect(() => { api.get('/dashboard').then(setD); }, []);
  if (!d) return <Loading />;

  const net = d.month.gross_profit - d.month.expenses;
  const chart = d.last30.slice(-days).map((x) => {
    const dt = new Date(x.day + 'T00:00:00');
    return { label: days === 7 ? dt.toLocaleDateString('en-IN', { weekday: 'short' }) : String(dt.getDate()), value: x.total };
  });
  const rangeTotal = d.last30.slice(-days).reduce((s, x) => s + x.total, 0);
  const pie = split === 'methods'
    ? d.methods.map((m) => ({ name: METHOD_NAMES[m.method] || m.method, value: m.total }))
    : d.categories.map((c) => ({ name: c.name, value: c.total }));
  const preview = alerts.items.slice(0, 3).map((p) => p.name).join(', ');

  return (
    <>
      {alerts.count > 0 && (
        <div className="mb-3 flex items-center gap-3 rounded border border-orange-300 bg-orange-50 px-3 py-2.5">
          <Icon name="warn" className="text-orange-600 text-xl" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-orange-900">{plural(alerts.count, 'item')} running low{alerts.out ? ` · ${alerts.out} out of stock` : ''}</p>
            <p className="text-xs text-orange-800 truncate">{preview}{alerts.count > 3 ? ` +${alerts.count - 3} more` : ''}</p>
          </div>
          <button onClick={() => nav('/products?low=1')} className="shrink-0 px-3 py-1.5 rounded bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium">Restock</button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3 mb-2 md:mb-3">
        <Stat label="Total Stock Value" value={money(d.stock_value)} />
        <Stat label="Total Sales (This Month)" value={money(d.month.total)} sub={`${plural(d.month.count, 'bill')} · ${money(d.month.returns)} returned`} />
        <Stat label="Today's Sales" value={money(d.today.total)} sub={plural(d.today.count, 'bill')} />
        <Stat label="Net Profit (Est.)" value={money(net)} valueClass={net < 0 ? 'text-red-600' : 'text-slate-800'} sub={`Gross ${money(d.month.gross_profit)} − Expenses ${money(d.month.expenses)}`} />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3 mb-3">
        <Link to="/dues" className="block"><Stat label="Outstanding Dues" value={money(d.dues.amount)} sub={plural(d.dues.count, 'bill')} valueClass={d.dues.amount > 0 ? 'text-red-600' : 'text-slate-800'} /></Link>
        <Stat label="Expenses (This Month)" value={money(d.month.expenses)} />
        <Stat label="Customers" value={d.customers} />
        <Link to="/products?low=1" className="block"><Stat label="Low Stock Items" value={alerts.count} valueClass={alerts.count ? 'text-orange-600' : 'text-slate-800'} /></Link>
      </div>

      <div className="grid lg:grid-cols-3 gap-3 mb-3">
        <div className="lg:col-span-2">
          <Panel className="h-full" title="Sales Graph" right={
            <div className="flex border border-slate-300 rounded overflow-hidden text-xs font-medium">
              {[7, 30].map((n) => <button key={n} onClick={() => setDays(n)} className={`px-3 py-1 ${days === n ? 'bg-blue-700 text-white' : 'bg-white text-slate-600'}`}>{n} days</button>)}
            </div>}>
            <div className="p-3">
              <p className="text-xs text-slate-500 mb-1">Last {days} days · <span className="font-semibold text-slate-800">{money(rangeTotal)}</span></p>
              <BarChart data={chart} format={money} />
            </div>
          </Panel>
        </div>
        <Panel className="h-full" title="Sales Breakdown" right={
          <div className="flex border border-slate-300 rounded overflow-hidden text-xs font-medium">
            {[['methods', 'Payment'], ['categories', 'Category']].map(([k, l]) => <button key={k} onClick={() => setSplit(k)} className={`px-3 py-1 ${split === k ? 'bg-blue-700 text-white' : 'bg-white text-slate-600'}`}>{l}</button>)}
          </div>}>
          <div className="p-3">
            <p className="text-xs text-slate-500 mb-3">This month · {split === 'methods' ? 'money received by payment method' : 'sales by product category'}</p>
            <Donut data={pie} format={money} centerLabel={split === 'methods' ? 'Received' : 'Sold'} />
          </div>
        </Panel>
      </div>

      <div className="grid lg:grid-cols-2 gap-3 mb-3">
        <Panel title="Recent Sales" link="View all" to="/bills">
          <Table rows={d.recent} empty="No sales yet. Create your first bill." cols={[
            { h: 'Invoice', r: (s) => s.invoice_no },
            { h: 'Customer', r: (s) => s.customer_name, cls: 'hidden sm:table-cell' },
            { h: 'Date', r: (s) => fmtDate(s.created_at, true), cls: 'hidden md:table-cell' },
            { h: 'Total', r: (s) => money(s.grand_total), right: true },
            { h: 'Status', r: (s) => <Badge kind={s.payment_status} /> },
          ]} />
        </Panel>
        <Panel title="Low Stock" link="View all" to="/products?low=1">
          <Table rows={alerts.items.slice(0, 8)} empty="All items well-stocked" cols={[
            { h: 'Product Name', r: (p) => p.name },
            { h: 'Stock Qty', r: (p) => `${p.stock_quantity} ${p.unit || ''}`, right: true },
            { h: 'Alert At', r: (p) => p.min_stock, right: true, cls: 'hidden sm:table-cell' },
            { h: 'Status', r: (p) => <Badge kind={p.stock_quantity <= 0 ? 'out' : 'low'} /> },
          ]} />
        </Panel>
      </div>

      <div className="grid lg:grid-cols-2 gap-3">
        <Panel title="Payments (This Month)">
          <Table rowNo={false} rows={d.methods.map((m) => ({ ...m, id: m.method }))} empty="No payments yet" cols={[
            { h: 'Method', r: (m) => <span className="capitalize">{m.method}</span> },
            { h: 'Amount', r: (m) => money(m.total), right: true },
          ]} />
        </Panel>
        <Panel title="Top Sellers (This Month)">
          <Table rowNo={false} rows={d.top_products.map((p) => ({ ...p, id: p.name }))} empty="No sales data" cols={[
            { h: 'Product', r: (p) => p.name },
            { h: 'Qty', r: (p) => p.qty, right: true },
            { h: 'Sales', r: (p) => money(p.total), right: true },
          ]} />
        </Panel>
      </div>
    </>
  );
}