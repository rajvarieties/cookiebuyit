import { useEffect, useState, useCallback, useRef } from 'react';
import { NavLink, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api, getToken, setToken } from './api.js';
import { AppCtx, useApp, Modal, Icon, Table, Badge, btnPrimary } from './ui.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Billing from './pages/Billing.jsx';
import Bills from './pages/Bills.jsx';
import Products from './pages/Products.jsx';
import Customers from './pages/Customers.jsx';
import Dues from './pages/Dues.jsx';
import Returns from './pages/Returns.jsx';
import Expenses from './pages/Expenses.jsx';
import Settings from './pages/Settings.jsx';
import AiAssistant, { AiButton } from './ai/AiAssistant.jsx';
import UpdateButton from './UpdateButton.jsx';
import { useSubscription, RechargeScreen, StatusPill, SubCtx } from './Subscription.jsx';

const NAV = [
  { to: '/',          label: 'Dashboard',    icon: 'chart' },
  { to: '/products',  label: 'Inventory',    icon: 'table' },
  { to: '/billing',   label: 'Billing',      icon: 'cart' },
  { to: '/dues',      label: 'Dues',         icon: 'wallet' },
  { to: '/bills',     label: 'Bill History', icon: 'file' },
  { to: '/customers', label: 'Customers',    icon: 'users' },
  { to: '/returns',   label: 'Returns',      icon: 'undo' },
  { to: '/expenses',  label: 'Expense',      icon: 'rupee' },
];
const SETTINGS_NAV = { to: '/settings', label: 'Settings', icon: 'sliders' };
const TABS = ['/', '/products', '/billing', '/dues']; // shown in the mobile bottom bar, everything else is under "More"

/* Subscription wrapper: when not active, ONLY <RechargeScreen /> exists in the tree (MainApp is never mounted). */
export default function App() {
  const sub = useSubscription();
  if (!sub.isSubscriptionActive) return <RechargeScreen sub={sub} />;
  return <SubCtx.Provider value={sub}><MainApp /></SubCtx.Provider>;
}

function MainApp() {
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState({ shop_name: 'Retail Manager', currency: '₹', tax_rate: '0' });
  const [ready, setReady] = useState(() => !getToken());
  const [toastMsg, setToastMsg] = useState(null);
  const [alerts, setAlerts] = useState({ count: 0, out: 0, items: [] });
  const announced = useRef(false);

  const toast = useCallback((msg, type = 'ok') => { setToastMsg({ msg, type }); setTimeout(() => setToastMsg(null), 3000); }, []);
  const reloadSettings = useCallback(() => api.get('/settings').then(setSettings), []);
  const reloadAlerts = useCallback(() => api.get('/alerts').then(setAlerts).catch(() => {}), []);
  const logout = async () => { await api.post('/auth/logout').catch(() => {}); setToken(null); setUser(null); announced.current = false; };

  useEffect(() => {
    if (!getToken()) return;
    Promise.all([api.get('/auth/me'), api.get('/settings')])
      .then(([u, s]) => { setUser(u); setSettings(s); })
      .catch(() => setToken(null))
      .finally(() => setReady(true));
  }, []);

  // keep the low-stock count fresh, and tell the user once after sign-in
  useEffect(() => {
    if (!user) return undefined;
    const load = () => api.get('/alerts').then((a) => {
      setAlerts(a);
      if (!announced.current) { announced.current = true; if (a.count) toast(`${a.count} item${a.count > 1 ? 's' : ''} running low on stock`, 'warn'); }
    }).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [user, toast]);

  useEffect(() => { document.title = settings.shop_name || 'Retail Manager'; }, [settings.shop_name]);

  const money = (n) => (settings.currency || '₹') + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  if (!ready) return null;
  const ctx = { user, settings, money, toast, logout, reloadSettings, alerts, reloadAlerts };
  const toastColor = toastMsg?.type === 'err' ? 'bg-red-600' : toastMsg?.type === 'warn' ? 'bg-orange-600' : 'bg-green-700';

  return (
    <AppCtx.Provider value={ctx}>
      {user ? <Shell /> : <Login onDone={(u) => setUser(u)} />}
      {toastMsg && (
        <div className={`fixed top-3 left-1/2 -translate-x-1/2 z-[100] max-w-[92vw] px-4 py-2.5 rounded shadow-lg text-sm font-medium text-white flex items-center gap-2 ${toastColor}`}>
          <Icon name={toastMsg.type === 'err' ? 'alert' : toastMsg.type === 'warn' ? 'warn' : 'check-circle'} className="text-base" />{toastMsg.msg}
        </div>
      )}
    </AppCtx.Provider>
  );
}

/* ---------------- Login / first-time setup ---------------- */
function Login({ onDone }) {
  const [info, setInfo] = useState(null);
  const [f, setF] = useState({ shop_name: '', full_name: '', username: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { reloadSettings } = useApp();
  useEffect(() => { api.get('/auth/info').then(setInfo).catch(() => setErr('Cannot reach the app. Is it running?')); }, []);

  const firstTime = info && !info.has_owner;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const r = await api.post(firstTime ? '/auth/setup' : '/auth/login', f);
      setToken(r.token);
      const [u] = await Promise.all([api.get('/auth/me'), reloadSettings()]);
      onDone(u);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const lbl = 'block text-xs font-medium text-slate-600 mb-1';

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-200">
      <form onSubmit={submit} className="bg-white rounded border border-slate-300 shadow p-7 w-full max-w-sm">
        <div className="text-center mb-6">
          <div className="w-14 h-14 rounded bg-blue-700 text-white flex items-center justify-center mx-auto mb-3 text-2xl"><Icon name="table" /></div>
          <h1 className="text-xl font-semibold text-slate-800">{info?.shop_name || 'Retail Manager'}</h1>
          <p className="text-slate-500 text-sm">{firstTime ? 'Welcome! Create the owner account to begin' : 'Sign in to manage your shop'}</p>
        </div>

        {err && <div className="mb-4 p-3 rounded bg-red-50 text-red-600 text-sm flex items-start gap-2"><Icon name="alert" className="text-base mt-0.5" /><span>{err}</span></div>}

        <div className="space-y-3">
          {firstTime && <>
            <div><label className={lbl}>Shop name</label><input className="w-full px-2.5 py-2 rounded border border-slate-300 text-sm" value={f.shop_name} onChange={set('shop_name')} placeholder="My Shop" /></div>
            <div><label className={lbl}>Your name</label><input className="w-full px-2.5 py-2 rounded border border-slate-300 text-sm" value={f.full_name} onChange={set('full_name')} autoFocus /></div>
          </>}
          <div><label className={lbl}>Username</label><input className="w-full px-2.5 py-2 rounded border border-slate-300 text-sm" value={f.username} onChange={set('username')} autoCapitalize="none" autoCorrect="off" autoFocus={!firstTime} /></div>
          <div><label className={lbl}>Password{firstTime ? ' (at least 6 characters)' : ''}</label><input type="password" className="w-full px-2.5 py-2 rounded border border-slate-300 text-sm" value={f.password} onChange={set('password')} autoComplete={firstTime ? 'new-password' : 'current-password'} /></div>
        </div>

        <button type="submit" disabled={!info || busy} className={`${btnPrimary} w-full mt-5`}>
          <Icon name={busy ? 'spinner' : firstTime ? 'check' : 'login'} /> {firstTime ? 'Create account & start' : 'Sign in'}
        </button>
        <p className="text-xs text-slate-500 text-center mt-4">
          {firstTime ? 'This account becomes the admin. You can add staff later in Settings.' : 'Forgot your password? Ask the shop admin to reset it in Settings → Staff.'}
        </p>
      </form>
    </div>
  );
}

/* ---------------- Low-stock notification bell ---------------- */
function Bell({ onOpen, className = '' }) {
  const { alerts } = useApp();
  return (
    <button onClick={onOpen} title="Low stock alerts" aria-label="Low stock alerts" className={`relative w-9 h-9 rounded flex items-center justify-center text-xl text-slate-600 hover:bg-slate-100 ${className}`}>
      <Icon name="bell" />
      {alerts.count > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">{alerts.count > 99 ? '99+' : alerts.count}</span>}
    </button>
  );
}

function AlertsModal({ onClose }) {
  const { alerts } = useApp();
  const nav = useNavigate();
  return (
    <Modal title="Low stock alerts" onClose={onClose}>
      {alerts.count === 0 ? (
        <div className="py-6 text-center text-slate-500 text-sm flex flex-col items-center gap-2"><Icon name="check-circle" className="text-3xl text-green-600" />All items are well stocked.</div>
      ) : (
        <>
          <p className="text-sm text-slate-600 mb-3">{alerts.count} item{alerts.count > 1 ? 's' : ''} at or below the alert level{alerts.out ? `, ${alerts.out} out of stock` : ''}.</p>
          <div className="border border-slate-300 rounded overflow-hidden max-h-[50vh] overflow-y-auto">
            <Table rowNo={false} rows={alerts.items} cols={[
              { h: 'Product', r: (p) => p.name },
              { h: 'Left', r: (p) => `${p.stock_quantity} ${p.unit || ''}`, right: true },
              { h: 'Status', r: (p) => <Badge kind={p.stock_quantity <= 0 ? 'out' : 'low'} /> },
            ]} />
          </div>
          <button onClick={() => { onClose(); nav('/products?low=1'); }} className={`${btnPrimary} w-full mt-4`}><Icon name="table" /> Open in Inventory</button>
        </>
      )}
    </Modal>
  );
}

/* ---------------- Shell: sidebar (PC) + bottom navbar (mobile) ---------------- */
function Shell() {
  const { user, settings, logout } = useApp();
  const [more, setMore] = useState(false);
  const [showAlerts, setShowAlerts] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [dataKey, setDataKey] = useState(0); // bumped when the AI changes data, so the open page reloads
  const [now, setNow] = useState(new Date());
  const loc = useLocation();
  useEffect(() => setMore(false), [loc.pathname]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const k = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setAiOpen((o) => !o); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);

  const isAdmin = user.role === 'admin';
  const items = isAdmin ? [...NAV, SETTINGS_NAV] : NAV;
  const stamp = now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  const moreActive = !TABS.includes(loc.pathname);

  return (
    <div className="min-h-screen">
      {/* ===== Title bar: desktop ===== */}
      <header className="hidden md:flex fixed top-0 inset-x-0 h-11 z-50 bg-white border-b border-slate-300 items-center justify-between px-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <Icon name="table" className="text-blue-700 text-xl" />
          <h1 className="font-semibold text-slate-800 truncate">{settings.shop_name}</h1>
        </div>
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <UpdateButton /><StatusPill />
          <AiButton onClick={() => setAiOpen(true)} />
          <Bell onOpen={() => setShowAlerts(true)} />
          <span className="flex items-center gap-1.5"><Icon name="user" className="text-slate-400" />{user.full_name} <span className="text-xs text-slate-400 capitalize">({user.role})</span></span>
          <button onClick={logout} className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1.5"><Icon name="logout" />Logout</button>
        </div>
      </header>

      {/* ===== Sidebar: desktop / tablet ===== */}
      <aside className="hidden md:block fixed left-0 top-11 bottom-7 w-48 bg-slate-100 border-r border-slate-300 z-40 overflow-y-auto scrollbar-hide py-2">
        {items.map((n) => <SideLink key={n.to} n={n} />)}
      </aside>

      {/* ===== Top bar: mobile ===== */}
      <header className="md:hidden sticky top-0 z-40 bg-white border-b border-slate-300 pl-4 pr-2 h-12 flex items-center gap-2.5">
        <Icon name="table" className="text-blue-700 text-xl" />
        <h1 className="font-semibold text-slate-800 truncate flex-1">{settings.shop_name}</h1>
        <UpdateButton /><StatusPill />
        <AiButton onClick={() => setAiOpen(true)} />
        <Bell onOpen={() => setShowAlerts(true)} />
      </header>

      {/* ===== Page ===== */}
      <main className="md:ml-48 md:mt-11 p-3 md:p-4 pb-24 md:pb-10">
        <Routes key={dataKey}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/billing" element={<Billing />} />
          <Route path="/bills" element={<Bills />} />
          <Route path="/products" element={<Products />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/dues" element={<Dues />} />
          <Route path="/returns" element={<Returns />} />
          <Route path="/expenses" element={<Expenses />} />
          <Route path="/settings" element={isAdmin ? <Settings /> : <Navigate to="/" />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>

      {/* ===== Status bar: desktop ===== */}
      <footer className="hidden md:flex fixed bottom-0 inset-x-0 h-7 z-50 bg-slate-100 border-t border-slate-300 items-center justify-between px-4 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><Icon name="check-circle" className="text-sm text-green-600" />Saved on this computer</span><span>{stamp}</span>
      </footer>

      {/* ===== Bottom navbar: mobile (5 equal tabs, same icon size and label size) ===== */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-white border-t border-slate-300 safe-bottom">
        <div className="grid grid-cols-5">
          <TabLink to="/" icon="chart" label="Home" end />
          <TabLink to="/products" icon="table" label="Inventory" />
          <TabLink to="/billing" icon="cart" label="Billing" />
          <TabLink to="/dues" icon="wallet" label="Dues" />
          <button onClick={() => setMore(true)} className={`${tabCls(moreActive)} relative`}><Icon name="more" className="text-[22px]" /><span className="text-[11px] mt-1 leading-none">More</span></button>
        </div>
      </nav>

      {more && (
        <Modal title="More" onClose={() => setMore(false)}>
          <div className="grid grid-cols-3 gap-2">
            {items.filter((n) => !TABS.includes(n.to)).map((n) => (
              <NavLink key={n.to} to={n.to} className="flex flex-col items-center justify-center gap-2 h-20 rounded border border-slate-300 text-slate-700 text-xs font-medium text-center">
                <Icon name={n.icon} className="text-blue-700 text-[22px]" />{n.label}
              </NavLink>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between p-3 rounded border border-slate-300 bg-slate-50">
            <div><p className="font-semibold text-slate-800 text-sm">{user.full_name}</p><p className="text-xs text-slate-500 capitalize">{user.role}</p></div>
            <button onClick={logout} className="px-3 py-2 rounded bg-red-600 text-white text-sm font-medium inline-flex items-center gap-2"><Icon name="logout" />Logout</button>
          </div>
        </Modal>
      )}
      {showAlerts && <AlertsModal onClose={() => setShowAlerts(false)} />}
      <AiAssistant open={aiOpen} onClose={() => setAiOpen(false)} onChanged={() => setDataKey((k) => k + 1)} />
    </div>
  );
}

function SideLink({ n }) {
  return (
    <NavLink to={n.to} end={n.to === '/'} className={({ isActive }) =>
      `flex items-center gap-3 px-4 py-2.5 text-sm ${isActive ? 'bg-blue-100 text-blue-800 font-semibold border-l-[3px] border-blue-700' : 'text-slate-700 hover:bg-slate-200 border-l-[3px] border-transparent'}`}>
      <Icon name={n.icon} className="text-[18px]" /><span>{n.label}</span>
    </NavLink>
  );
}

const tabCls = (active) => `flex flex-col items-center justify-center h-14 ${active ? 'text-blue-700' : 'text-slate-500'}`;
const TabLink = ({ to, icon, label, end }) => (
  <NavLink to={to} end={end} className={({ isActive }) => tabCls(isActive)}>
    <Icon name={icon} className="text-[22px]" /><span className="text-[11px] mt-1 leading-none">{label}</span>
  </NavLink>
);
