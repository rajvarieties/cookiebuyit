import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, download } from '../api.js';
import AiSettingsPanel from '../ai/AiSettingsPanel.jsx';
import UpiQr from '../UpiQr.jsx';
import { useApp, Field, Modal, Icon, inp, btnPrimary, btnGhost, btnDanger, card } from '../ui.jsx';

const SECTIONS = [
  { key: 'shop',    label: 'Shop',          icon: 'store', desc: 'Name, address, GST number' },
  { key: 'billing', label: 'Billing & Tax', icon: 'file',  desc: 'Tax, receipt, UPI payment QR' },
  { key: 'staff',   label: 'Staff',         icon: 'users', desc: 'Logins and roles' },
  { key: 'ai',      label: 'AI Assistant',  icon: 'message', desc: 'Assistant connection' },
  { key: 'data',    label: 'Data & Backup', icon: 'cloud', desc: 'Database and backups' },
];

/* small shared pieces */
const SectionCard = ({ title, hint, children, className = '' }) => (
  <div className={`${card} ${className}`}>
    <div className="px-4 py-3 border-b border-slate-300 bg-slate-50">
      <h3 className="font-semibold text-slate-800">{title}</h3>
      {hint && <p className="text-xs text-slate-500 mt-0.5">{hint}</p>}
    </div>
    <div className="p-4">{children}</div>
  </div>
);
const Tile = ({ label, value, sub, tone = '' }) => (
  <div className={`${card} px-4 py-3`}>
    <p className="text-xs text-slate-500">{label}</p>
    <p className={`text-xl font-semibold ${tone || 'text-slate-800'}`}>{value}</p>
    {sub && <p className="text-xs text-slate-500 mt-0.5 truncate">{sub}</p>}
  </div>
);
const newPassword = () => { const a = new Uint32Array(2); crypto.getRandomValues(a); return Array.from(a, (n) => n.toString(36)).join('').slice(0, 8); };

export default function Settings() {
  const [params] = useSearchParams();
  const wanted = params.get('tab');
  const [tab, setTab] = useState(SECTIONS.some((s) => s.key === wanted) ? wanted : 'shop');
  useEffect(() => { if (SECTIONS.some((s) => s.key === wanted)) setTab(wanted); }, [wanted]); // e.g. /settings?tab=ai
  const current = SECTIONS.find((s) => s.key === tab);

  return (
    <>
      <div className="mb-4">
        {/* <h1 className="text-lg md:text-xl font-semibold text-slate-800">Settings</h1> */}
        {/* <p className="text-sm text-slate-500">{current.label} · {current.desc}</p> */}
      </div>

      <div className="grid lg:grid-cols-[230px_1fr] gap-4 items-start">
        {/* navigation: vertical list on desktop, scrolling chips on mobile */}
        <nav role="tablist" className="flex lg:flex-col gap-2 lg:gap-1 overflow-x-auto scrollbar-hide pb-1 lg:pb-0 lg:sticky lg:top-14">
          {SECTIONS.map((s) => {
            const on = tab === s.key;
            return (
              <button key={s.key} role="tab" aria-selected={on} onClick={() => setTab(s.key)}
                className={`shrink-0 flex items-center gap-3 px-3.5 py-2.5 rounded border text-left transition ${on ? 'bg-blue-700 border-blue-700 text-white' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'}`}>
                <Icon name={s.icon} className="text-lg shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{s.label}</span>
                  <span className={`hidden lg:block text-xs truncate ${on ? 'text-blue-100' : 'text-slate-500'}`}>{s.desc}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="min-w-0">
          {(tab === 'shop' || tab === 'billing') && <ShopForm section={tab} />}
          {tab === 'staff' && <StaffTab />}
          {tab === 'ai' && <AiSettingsPanel />}
          {tab === 'data' && <DataPanel />}
        </div>
      </div>
    </>
  );
}

/* ---------- Shop details / Billing & tax: form + live receipt preview ---------- */
function ReceiptPreview({ f }) {
  const { money } = useApp();
  const rate = +f.tax_rate || 0, item = 100, tax = Math.round(item * rate) / 100, total = item + tax;
  const sym = f.currency || '₹';
  const m = (n) => `${sym}${n.toFixed(2)}`;
  const narrow = f.paper_width === '58';
  const Row = ({ a, b, bold }) => <div className={`flex justify-between gap-2 ${bold ? 'font-bold' : ''}`}><span>{a}</span><span>{b}</span></div>;
  return (
    <div className={`${card} p-4 lg:sticky lg:top-14`}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-slate-800">Bill preview</h3>
        <span className="text-xs text-slate-500">{narrow ? '58 mm' : '80 mm'} paper</span>
      </div>
      <div className="bg-slate-100 rounded p-3 flex justify-center">
        <div className="bg-white shadow-sm px-3 py-3 text-[11px] leading-snug font-mono text-slate-800 w-full" style={{ maxWidth: narrow ? 210 : 290 }}>
          <div className="text-center">
            <p className="text-sm font-bold">{f.shop_name || 'Shop name'}</p>
            {f.shop_tagline && <p>{f.shop_tagline}</p>}
            {f.address && <p>{f.address}</p>}
            {f.phone && <p>Ph: {f.phone}</p>}
            {f.gst_number && <p>GST: {f.gst_number}</p>}
          </div>
          <div className="border-t border-dashed border-slate-400 my-2" />
          <Row a="Sample item x 1" b={m(item)} />
          {rate > 0 && <Row a={`Tax (${rate}%)`} b={m(tax)} />}
          <div className="border-t border-dashed border-slate-400 my-2" />
          <Row a="TOTAL" b={m(total)} bold />
          {f.upi_id && /^[\w.-]{2,}@\w{2,}$/.test(f.upi_id.trim()) && (
            <div className="flex justify-center mt-3"><UpiQr upi={f.upi_id} name={f.shop_name} amount={total} size={narrow ? 100 : 120} /></div>
          )}
          {f.receipt_footer && <p className="text-center mt-3">{f.receipt_footer}</p>}
        </div>
      </div>
      <p className="text-xs text-slate-500 mt-2">Updates as you type. The sample line is only to show the layout.</p>
    </div>
  );
}

function ShopForm({ section }) {
  const { settings, reloadSettings, toast } = useApp();
  const [f, setF] = useState(settings);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const dirty = useMemo(() => Object.keys(f).some((k) => String(f[k] ?? '') !== String(settings[k] ?? '')), [f, settings]);
  const upiBad = !!f.upi_id && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/.test(f.upi_id.trim());

  const save = async () => {
    setBusy(true);
    try { await api.put('/settings', f); await reloadSettings(); toast('Settings saved'); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <div className="grid xl:grid-cols-5 gap-4 items-start">
      <div className="xl:col-span-3 space-y-4">
        {section === 'shop' ? (
          <SectionCard title="Shop details" hint="Printed at the top of every bill.">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Shop name" className="sm:col-span-2"><input className={inp} value={f.shop_name || ''} onChange={set('shop_name')} /></Field>
              <Field label="Tagline" className="sm:col-span-2"><input className={inp} value={f.shop_tagline || ''} onChange={set('shop_tagline')} /></Field>
              <Field label="Phone"><input className={inp} type="tel" value={f.phone || ''} onChange={set('phone')} /></Field>
              <Field label="GST / Tax number"><input className={inp} value={f.gst_number || ''} onChange={set('gst_number')} /></Field>
              <Field label="Address" className="sm:col-span-2"><textarea rows="2" className={inp} value={f.address || ''} onChange={set('address')} /></Field>
            </div>
          </SectionCard>
        ) : (
          <>
            <SectionCard title="Tax & currency">
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Currency symbol"><input className={inp} value={f.currency || ''} onChange={set('currency')} /></Field>
                <Field label="Tax rate % (0 = none)"><input type="number" min="0" step="any" className={inp} value={f.tax_rate || 0} onChange={set('tax_rate')} /></Field>
              </div>
            </SectionCard>
            <SectionCard title="UPI payment QR" hint="Type your UPI ID and a QR code is shown while billing and on the sale-complete screen, with the amount filled in.">
              <div className="flex flex-col sm:flex-row gap-4 sm:items-center">
                <div className="flex-1 min-w-0">
                  <Field label="UPI ID (VPA)">
                    <input className={`${inp} ${upiBad ? '!border-red-400' : ''}`} placeholder="yourname@bank" autoCapitalize="none" value={f.upi_id || ''} onChange={set('upi_id')} />
                  </Field>
                  {upiBad
                    ? <p className="text-xs text-red-600 mt-1">This does not look like a UPI ID. Example: shopname@okicici</p>
                    : <p className="text-xs text-slate-500 mt-1">Leave empty to turn the QR off. Payments go straight to this account, so double-check the ID.</p>}
                </div>
                {f.upi_id && !upiBad && <UpiQr upi={f.upi_id} name={f.shop_name} size={120} />}
              </div>
            </SectionCard>
            <SectionCard title="Receipt">
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Receipt footer" className="sm:col-span-2"><input className={inp} value={f.receipt_footer || ''} onChange={set('receipt_footer')} /></Field>
                <Field label="Bill paper size (thermal roll)" className="sm:col-span-2">
                  <select className={inp} value={f.paper_width || '80'} onChange={set('paper_width')}>
                    <option value="80">80 mm (standard)</option>
                    <option value="58">58 mm (small)</option>
                  </select>
                </Field>
              </div>
            </SectionCard>
          </>
        )}

        <div className={`${card} px-4 py-3 flex items-center gap-2 sticky bottom-16 lg:bottom-3 z-10`}>
          <p className={`text-sm mr-auto ${dirty ? 'text-orange-700 font-medium' : 'text-slate-500'}`}>{dirty ? 'You have unsaved changes' : 'All changes saved'}</p>
          <button onClick={() => setF(settings)} disabled={!dirty || busy} className={btnGhost}>Discard</button>
          <button onClick={save} disabled={!dirty || busy || upiBad} className={btnPrimary}><Icon name={busy ? 'spinner' : 'save'} /> Save settings</button>
        </div>
      </div>
      <div className="xl:col-span-2"><ReceiptPreview f={f} /></div>
    </div>
  );
}

/* ---------- Staff: people who can sign in ---------- */
const ROLE_INFO = [
  ['admin', 'Admin', 'Everything, including Settings and backups'],
  ['manager', 'Manager', 'Billing, products, customers, expenses'],
  ['staff', 'Staff', 'Billing, products, customers'],
];

function StaffTab() {
  const { toast, user } = useApp();
  const [users, setUsers] = useState([]);
  const [nu, setNu] = useState(null);
  const [rp, setRp] = useState(null); // reset-password dialog
  const load = () => api.get('/users').then(setUsers);
  useEffect(() => { load(); }, []);

  const add = async () => { try { await api.post('/users', nu); setNu(null); load(); toast('Access given'); } catch (e) { toast(e.message, 'err'); } };
  const del = async (u) => { if (confirm(`Remove access for ${u.full_name}?`)) { try { await api.del(`/users/${u.id}`); load(); } catch (e) { toast(e.message, 'err'); } } };
  const resetPw = async () => { try { await api.put(`/users/${rp.u.id}`, { password: rp.password }); setRp(null); toast('Password changed'); } catch (e) { toast(e.message, 'err'); } };
  const setRole = async (u, role) => { try { await api.put(`/users/${u.id}`, { role }); load(); } catch (e) { toast(e.message, 'err'); } };
  const count = (r) => users.filter((u) => u.role === r).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Tile label="People with access" value={users.length} />
        {ROLE_INFO.map(([k, l]) => <Tile key={k} label={`${l}s`} value={count(k)} />)}
      </div>

      <div className="grid xl:grid-cols-3 gap-4 items-start">
        <div className="xl:col-span-2">
          <SectionCard title="Staff access" hint="People sign in with the username and password you set here.">
            <div className="flex justify-end -mt-1 mb-2">
              <button onClick={() => setNu({ full_name: '', username: '', password: '', role: 'staff' })} className={btnPrimary}><Icon name="user-plus" /> Add person</button>
            </div>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded">
              {users.map((u) => (
                <div key={u.id} className="p-3 flex items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-blue-100 text-blue-800 font-semibold flex items-center justify-center shrink-0 uppercase">{u.full_name.slice(0, 1)}</span>
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{u.full_name}{u.id === user.id && <span className="ml-2 text-xs font-medium text-green-700 bg-green-50 border border-green-200 rounded px-1.5 py-0.5">You</span>}</p>
                      <p className="text-xs text-slate-500 truncate">@{u.username}</p>
                    </div>
                  </div>
                  <div className="flex gap-2 shrink-0 items-center">
                    <select className={`${inp} !w-auto !py-1.5`} value={u.role} onChange={(e) => setRole(u, e.target.value)} disabled={u.id === user.id} aria-label="Role">
                      <option value="staff">Staff</option><option value="manager">Manager</option><option value="admin">Admin</option>
                    </select>
                    <button onClick={() => setRp({ u, password: '' })} className={`${btnGhost} !px-2.5`} title="Change password"><Icon name="key" /></button>
                    {u.id !== user.id && <button onClick={() => del(u)} className={`${btnDanger} !px-2.5`} title="Remove"><Icon name="trash" /></button>}
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>

        <div className="space-y-4">
          <SectionCard title="What each role can do">
            <dl className="space-y-2.5 text-sm">
              {ROLE_INFO.map(([k, l, d]) => <div key={k}><dt className="font-medium text-slate-800">{l}</dt><dd className="text-xs text-slate-500">{d}</dd></div>)}
            </dl>
          </SectionCard>
          <MyPassword />
        </div>
      </div>

      {nu && (
        <Modal title="Give access" onClose={() => setNu(null)}>
          <div className="space-y-3">
            <Field label="Full name"><input className={inp} value={nu.full_name} onChange={(e) => setNu({ ...nu, full_name: e.target.value })} autoFocus /></Field>
            <Field label="Username"><input className={inp} placeholder="e.g. rahul" autoCapitalize="none" value={nu.username} onChange={(e) => setNu({ ...nu, username: e.target.value })} /></Field>
            <Field label="Password (min 6 characters)">
              <div className="flex gap-2">
                <input type="text" className={inp} value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} />
                <button type="button" onClick={() => setNu({ ...nu, password: newPassword() })} className={`${btnGhost} shrink-0`}>Generate</button>
              </div>
            </Field>
            <Field label="Role"><select className={inp} value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value })}><option value="staff">Staff</option><option value="manager">Manager</option><option value="admin">Admin</option></select></Field>
          </div>
          <button onClick={add} className={`${btnPrimary} w-full mt-5`}><Icon name="user-plus" /> Add person</button>
        </Modal>
      )}
      {rp && (
        <Modal title={`New password for ${rp.u.full_name}`} onClose={() => setRp(null)}>
          <Field label="New password (min 6 characters)">
            <div className="flex gap-2">
              <input type="text" className={inp} value={rp.password} onChange={(e) => setRp({ ...rp, password: e.target.value })} autoFocus />
              <button type="button" onClick={() => setRp({ ...rp, password: newPassword() })} className={`${btnGhost} shrink-0`}>Generate</button>
            </div>
          </Field>
          <p className="text-xs text-slate-500 mt-2">They will be signed out everywhere and must use the new password.</p>
          <button onClick={resetPw} className={`${btnPrimary} w-full mt-5`}><Icon name="key" /> Change password</button>
        </Modal>
      )}
    </div>
  );
}

/* ---------- Your own password ---------- */
function MyPassword() {
  const { toast } = useApp();
  const [f, setF] = useState({ current: '', password: '' });
  const save = async () => { try { await api.post('/auth/password', f); setF({ current: '', password: '' }); toast('Password changed'); } catch (e) { toast(e.message, 'err'); } };
  return (
    <SectionCard title="Change my password" hint="Other devices you are signed in on will be signed out.">
      <div className="space-y-3">
        <Field label="Current password"><input type="password" className={inp} value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} autoComplete="current-password" /></Field>
        <Field label="New password (min 6 characters)"><input type="password" className={inp} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></Field>
      </div>
      <button onClick={save} disabled={!f.current || !f.password} className={`${btnGhost} w-full mt-4`}><Icon name="key" /> Change password</button>
    </SectionCard>
  );
}

/* ---------- Data & backup ---------- */
const LAST_KEY = 'last_backup_at';
const ago = (iso) => {
  if (!iso) return null;
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};

function DataPanel() {
  const { toast } = useApp();
  const [info, setInfo] = useState(null);
  const [last, setLast] = useState(() => { try { return localStorage.getItem(LAST_KEY); } catch { return null; } });
  useEffect(() => { api.get('/db/info').then(setInfo).catch((e) => toast(e.message, 'err')); }, []);
  const mb = info ? (info.size / 1048576).toFixed(2) + ' MB' : '-';
  const stamp = new Date().toLocaleDateString('en-CA');
  const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;
  const stale = days === null || days >= 7;

  const backup = (url, name) => download(url, name).then(() => {
    const now = new Date().toISOString();
    try { localStorage.setItem(LAST_KEY, now); } catch { /* storage blocked: ignore */ }
    setLast(now); toast('Backup downloaded');
  }).catch((e) => toast(e.message, 'err'));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Tile label="Database size" value={mb} />
        <Tile label="Products" value={info?.counts.products ?? '-'} />
        <Tile label="Customers" value={info?.counts.customers ?? '-'} />
        <Tile label="Bills" value={info?.counts.sales ?? '-'} />
        <Tile label="Expenses" value={info?.counts.expenses ?? '-'} />
      </div>

      <div className="grid xl:grid-cols-5 gap-4 items-start">
        <div className="xl:col-span-3 space-y-4">
          <SectionCard title="Backup" hint="Keep a copy somewhere safe (pen drive, email, cloud drive). Nothing is uploaded automatically.">
            <div className={`flex items-start gap-2 rounded border px-3 py-2.5 text-sm mb-4 ${stale ? 'bg-orange-50 border-orange-200 text-orange-900' : 'bg-green-50 border-green-200 text-green-900'}`}>
              <Icon name={stale ? 'warn' : 'check-circle'} className="text-lg mt-0.5" />
              <p className="font-semibold">{last ? `Last backup from this device: ${ago(last)}` : 'No backup has been downloaded from this device yet'}{stale ? '. Download one now.' : ''}</p>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              <button onClick={() => backup('/backup', `shop-backup-${stamp}.db`)} className={btnPrimary}><Icon name="download" /> Download database (.db)</button>
              <button onClick={() => backup('/backup/json', `shop-backup-${stamp}.json`)} className={btnGhost}><Icon name="download" /> Download as JSON</button>
            </div>
            <p className="text-xs text-slate-500 mt-3">The .db file is the full backup you can restore. The JSON file is readable data for your records (passwords are never included).</p>
          </SectionCard>

          <SectionCard title="How to restore">
            <ol className="text-sm text-slate-700 list-decimal pl-5 space-y-1.5">
              <li>Stop the app.</li>
              <li>Replace <b>data/retail.db</b> with your backup file.</li>
              <li>Delete <b>retail.db-wal</b> and <b>retail.db-shm</b> if they exist next to it.</li>
              <li>Start the app again.</li>
            </ol>
          </SectionCard>
        </div>

        <div className="xl:col-span-2">
          <SectionCard title="Database">
            <div className="flex items-start gap-2 rounded border px-3 py-2.5 text-sm mb-4 bg-green-50 border-green-200 text-green-900">
              <Icon name="check-circle" className="text-lg mt-0.5" />
              <p className="font-semibold">Every change is saved instantly in a SQLite file on this computer.</p>
            </div>
            <p className="text-xs text-slate-500">File location</p>
            <p className="text-sm font-medium break-all">{info?.file || '-'}</p>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}