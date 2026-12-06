import { createContext, useContext, useEffect, useRef, useState } from 'react';

export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);


/* ---------- icons: one consistent inline-SVG set (24px grid, 2px round strokes) ---------- */
const P = {
  table: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h8.1a2 2 0 0 0 2-1.5L21.5 8H6"/>',
  chart: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-8"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.4c2.2.7 3.5 2.6 3.5 5.6"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v3"/><path d="M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-1z"/><circle cx="16.5" cy="14.5" r="1"/>',
  undo: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  file: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h8"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  save: '<path d="M5 3h11l4 4v14H5z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
  spinner: '<path d="M21 12a9 9 0 1 1-6.2-8.55"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16h.01"/>',
  warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v4.5M12 17.5h.01"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>',
  upload: '<path d="M12 16V5M7 9l5-5 5 5M4 20h16"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1"/>',
  ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M8 12l2 2M11 9l2 2M14 6l2 2"/>',
  truck: '<path d="M2 6h12v10H2zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  print: '<path d="M7 9V3h10v6"/><path d="M7 17H4v-7h16v7h-3"/><path d="M7 14h10v7H7z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  'user-plus': '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6.5 7-6.5s7 2.5 7 6.5M19 8v6M16 11h6"/>',
  logout: '<path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/>',
  login: '<path d="M15 4h4v16h-4M10 8l4 4-4 4M14 12H3"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1 3h6l1-3h5"/>',
  rupee: '<circle cx="12" cy="12" r="9"/><path d="M9 8h6M9 11.5h6M9.5 8c3.5 0 3.5 5 0 5H9l5.5 4"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 9v6M11 9v6M14 9v6M17 9v6"/>',
  message: '<path d="M4 5h16v11H9l-5 4z"/>',
  home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',
  box: '<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  store: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9M5 11v9h14v-9M10 20v-5h4v5"/>',
  cloud: '<path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5 4 4 0 0 1 17.5 18z"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>',
};
export function Icon({ name, className = '' }) {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className={`inline-block shrink-0 ${name === 'spinner' ? 'animate-spin' : ''} ${className}`} aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: P[name] || '' }} />
  );
}

/* ---------- class helpers (simple, flat, Excel-like) ---------- */
export const inp = 'w-full px-2.5 py-2 rounded border border-slate-300 bg-white text-sm focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600';
const btn = 'px-3.5 py-2 rounded border text-sm font-medium transition disabled:opacity-50 inline-flex items-center justify-center gap-2 whitespace-nowrap';
export const btnPrimary = `${btn} bg-blue-700 hover:bg-blue-800 border-blue-700 text-white`;
export const btnGhost = `${btn} bg-white hover:bg-slate-50 border-slate-300 text-slate-700`;
export const btnDanger = `${btn} bg-white hover:bg-red-50 border-red-300 text-red-600`;
export const card = 'bg-white rounded border border-slate-300';

/* ---------- formatting ---------- */
export const fmtDate = (s, time = false) => {
  if (!s) return '';
  const d = new Date(s.length > 10 ? s.replace(' ', 'T') : s + 'T00:00:00');
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) +
    (time ? ' ' + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');
};
export const todayStr = () => new Date().toLocaleDateString('en-CA');
export const monthStartStr = () => todayStr().slice(0, 8) + '01';
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/* ---------- small components ---------- */
export function PageHeader({ title, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
      <h1 className="text-lg md:text-xl font-semibold text-slate-800">{title}</h1>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

/** Summary card like the mockup: small label, big value */
export function Stat({ label, value, sub, valueClass = 'text-slate-800' }) {
  return (
    <div className={`${card} px-4 py-3`}>
      <p className="text-slate-600 text-xs md:text-sm">{label}</p>
      <p className={`text-xl md:text-2xl font-bold truncate ${valueClass}`}>{value}</p>
      {sub && <p className="text-xs text-slate-400 mt-0.5 truncate">{sub}</p>}
    </div>
  );
}

const BADGES = {
  paid: ['bg-green-100 text-green-800', 'Paid'], partial: ['bg-orange-100 text-orange-800', 'Partial'], pending: ['bg-red-100 text-red-700', 'Pending'],
  low: ['bg-orange-100 text-orange-800', 'Low Stock'], ok: ['bg-green-100 text-green-800', 'In Stock'], out: ['bg-red-100 text-red-700', 'Out of Stock'],
};
export const Badge = ({ kind, children }) => (
  <span className={`px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${BADGES[kind][0]}`}>{children ?? BADGES[kind][1]}</span>
);
export const stockKind = (p) => (p.stock_quantity <= 0 ? 'out' : p.stock_quantity <= p.min_stock ? 'low' : 'ok');

export function Modal({ title, onClose, children, wide }) {
  return (
    <div className="modal-root fixed inset-0 z-[70] bg-black/40 flex items-end md:items-center justify-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal-panel bg-white w-full ${wide ? 'md:max-w-2xl' : 'md:max-w-lg'} max-h-[92vh] overflow-y-auto rounded-t-lg md:rounded border border-slate-300 shadow-xl safe-bottom`}>
        <div className="no-print sticky top-0 bg-slate-100 flex items-center justify-between px-4 py-2.5 border-b border-slate-300 z-10">
          <h3 className="font-semibold text-slate-800">{title}</h3>
          <button onClick={onClose} className="w-8 h-8 rounded hover:bg-slate-200 text-slate-500 flex items-center justify-center"><Icon name="x" className="text-lg" /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export const Field = ({ label, children, className = '' }) => (
  <label className={`block ${className}`}>
    <span className="block text-xs font-semibold text-slate-600 mb-1">{label}</span>
    {children}
  </label>
);

export const Empty = ({ icon = 'inbox', text }) => (
  <div className="py-8 text-center text-slate-400 flex flex-col items-center gap-2"><Icon name={icon} className="text-3xl" /><p className="text-sm">{text}</p></div>
);

export const Loading = () => <div className="py-20 text-center text-slate-400 text-2xl"><Icon name="spinner" /></div>;

/**
 * Excel-style grid. cols: [{ h, r: row => node, cls: 'hidden md:table-cell', right: true }]
 * Shows a "#" column and blank filler rows (desktop only) so it looks like a sheet.
 */
export function Table({ cols, rows, onRow, empty = 'Nothing here yet', minRows = 0, rowNo = true }) {
  const blanks = Math.max(minRows - rows.length, 0);
  return (
    <div className="overflow-auto">
      <table className="grid-table">
        <thead>
          <tr>
            {rowNo && <th className="rn">#</th>}
            {cols.map((c, i) => <th key={i} className={`${c.right ? 'num' : ''} ${c.cls || ''}`}>{c.h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, n) => (
            <tr key={row.id ?? n} onClick={() => onRow?.(row)} className={onRow ? 'cursor-pointer' : ''}>
              {rowNo && <td className="rn">{n + 1}</td>}
              {cols.map((c, i) => <td key={i} className={`${c.right ? 'num' : ''} ${c.cls || ''}`}>{c.r(row)}</td>)}
            </tr>
          ))}
          {Array.from({ length: blanks }).map((_, i) => (
            <tr key={'b' + i} className="blank hidden md:table-row">
              {rowNo && <td className="rn" />}
              {cols.map((c, j) => <td key={j} className={c.cls || ''} />)}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="text-center text-sm text-slate-400 py-4 border-t border-slate-200">{empty}</p>}
    </div>
  );
}

export const SearchBox = ({ value, onChange, placeholder = 'Search…', onScan }) => (
  <div className="relative flex-1 min-w-[160px]">
    <Icon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
    <input className={`${inp} pl-9 ${onScan ? 'pr-11' : ''}`} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    {onScan && (
      <button type="button" onClick={onScan} title="Scan barcode" className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded text-blue-700 hover:bg-blue-50 flex items-center justify-center text-lg"><Icon name="scan" /></button>
    )}
  </div>
);

/** Square icon-only button used in toolbars (same size everywhere, so mobile stays tidy) */
export const IconBtn = ({ icon, title, onClick, active, className = '' }) => (
  <button type="button" onClick={onClick} title={title} aria-label={title}
    className={`w-10 h-10 shrink-0 rounded border flex items-center justify-center text-lg transition ${active ? 'bg-orange-100 border-orange-300 text-orange-800' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'} ${className}`}>
    <Icon name={icon} />
  </button>
);

/** Simple SVG bar chart that fills its container (re-measures on resize, so it is large on PC and compact on phones). */
export function BarChart({ data, format = (v) => v, color = '#1d4ed8' }) {
  const wrap = useRef(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const measure = () => setW(Math.max(el.clientWidth, 260));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const H = W >= 700 ? 320 : W >= 480 ? 260 : 210;
  const n = data.length || 1;
  const fs = W >= 700 ? 13 : 11;
  const L = 52, R = 10, T = 16, B = 30;
  const rawMax = Math.max(...data.map((d) => d.value), 1);
  const mag = 10 ** Math.floor(Math.log10(rawMax));
  const max = Math.ceil(rawMax / mag) * mag;
  const step = (W - L - R) / n, bw = Math.min(step * 0.62, 64);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const short = (v) => (v >= 1e7 ? +(v / 1e7).toFixed(1) + 'Cr' : v >= 1e5 ? +(v / 1e5).toFixed(1) + 'L' : v >= 1e3 ? +(v / 1e3).toFixed(1) + 'k' : String(v));
  const every = Math.ceil(n / Math.max(Math.floor((W - L) / 46), 1));
  return (
    <div ref={wrap} className="w-full">
      <svg width={W} height={H} role="img" className="block">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(max * t)} y2={y(max * t)} stroke="#e5e7eb" />
            <text x={L - 8} y={y(max * t) + 4} textAnchor="end" fontSize={fs} fill="#6b7280">{short(Math.round(max * t))}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = L + step * i + (step - bw) / 2, top = y(d.value);
          return (
            <g key={i}>
              <title>{`${d.label}: ${format(d.value)}`}</title>
              {d.value > 0 && <rect x={x} y={top} width={bw} height={y(0) - top} fill={color} rx="2" />}
              {n <= 10 && d.value > 0 && W >= 480 && <text x={x + bw / 2} y={top - 5} textAnchor="middle" fontSize={fs - 1} fill="#374151">{short(Math.round(d.value))}</text>}
              {i % every === 0 && <text x={x + bw / 2} y={H - 9} textAnchor="middle" fontSize={fs} fill="#6b7280">{d.label}</text>}
            </g>
          );
        })}
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="#9ca3af" />
      </svg>
    </div>
  );
}

/* ---------- CSV helpers (Export / Import) ---------- */
export function downloadCSV(filename, header, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const text = [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: filename }).click();
  URL.revokeObjectURL(url);
}
export function parseCSV(text) {
  const out = []; let row = [], cur = '', q = false;
  text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x.trim())) out.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x.trim())) out.push(row);
  return out;
}
