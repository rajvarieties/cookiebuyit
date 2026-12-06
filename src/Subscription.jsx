/* Mobile-recharge subscription layer. Everything subscription-related lives here;
   App.jsx only decides what to render. Backed by Firebase Realtime Database:
     users/{phone}            { expiryDate, activeDeviceId, createdAt, trial, lastLogin }
     used_devices/{deviceId}  { phone, at }          (one free trial per PC, ever)
     serverTime/{deviceId}    server timestamp       (trusted clock; local Date.now() is never trusted for expiry)
     payments/{phone}/{id}    { days, amount, at }   (audit log)                                                   */
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ref, get, set, update, onValue, runTransaction, serverTimestamp } from 'firebase/database';
import { rtdb, RAZORPAY_KEY_ID, isFirebaseConfigured } from './firebaseConfig.js';
import { Icon, Modal, btnPrimary } from './ui.jsx';

const DAY = 864e5;
const TRIAL_MINUTES = 1; // TESTING. For production set to 7 * 24 * 60 (7 days)
const OFFLINE_GRACE = 48 * 3600e3;
const RESYNC_MS = 5 * 60e3;
const PLANS = [{ days: 30, rupees: 299 }, { days: 90, rupees: 799 }];
const PHONE_KEY = 'rm_sub_phone', CACHE_KEY = 'rm_sub_cache', PENDING_KEY = 'rm_sub_pending';

export const SubCtx = createContext(null);
export const fmtDate = (ms) => {
  const d = new Date(ms);
  const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  return ms - Date.now() < DAY ? `${date}, ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : date;
};
const normPhone = (v) => String(v || '').replace(/\D/g, '').slice(-10);
const withTimeout = (p, ms = 8000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

/* ---------- encrypted local cache (AES-GCM, key derived from the PC's device id) ---------- */
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function cacheKey(deviceId) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(deviceId + '|rm-sub-v1'));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function sealCache(deviceId, obj) {
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cacheKey(deviceId), new TextEncoder().encode(JSON.stringify(obj)));
    localStorage.setItem(CACHE_KEY, b64(iv) + '.' + b64(ct));
  } catch { /* crypto.subtle only exists on https / localhost: without it there is simply no offline grace */ }
}
async function openCache(deviceId) {
  try {
    const [iv, ct] = localStorage.getItem(CACHE_KEY).split('.');
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await cacheKey(deviceId), unb64(ct));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch { return null; }
}

/* ---------- trusted clock: Firebase server time + monotonic performance.now() ---------- */
const clock = { vServer: 0, vLocal: 0, vPerf: null }; // last verified point
const nowServer = () => clock.vServer + (performance.now() - clock.vPerf);
async function syncClock(deviceId) {
  const r = ref(rtdb, `serverTime/${deviceId}`);
  await withTimeout(set(r, serverTimestamp()));
  const t = (await withTimeout(get(r))).val();
  if (typeof t !== 'number') throw new Error('bad server time');
  clock.vServer = t; clock.vLocal = Date.now(); clock.vPerf = performance.now();
}

export function useSubscription() {
  const [phase, setPhase] = useState('loading'); // loading | error | phone | ready
  const [phone, setPhone] = useState('');
  const [expiry, setExpiry] = useState(0);
  const [offline, setOffline] = useState(false);
  const [notice, setNotice] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [, setTick] = useState(0);
  const dev = useRef('');
  const unsub = useRef(null);
  const phoneRef = useRef('');
  const expiryRef = useRef(0);

  const persist = () => { if (phoneRef.current && clock.vPerf != null) sealCache(dev.current, { phone: phoneRef.current, expiry: expiryRef.current, vServer: clock.vServer, vLocal: clock.vLocal, lastSeen: Date.now() }); };
  const setExp = (e) => { expiryRef.current = e; setExpiry(e); };
  const detach = () => { unsub.current?.(); unsub.current = null; };
  const forget = (msg = '') => {
    detach(); localStorage.removeItem(PHONE_KEY); localStorage.removeItem(CACHE_KEY);
    phoneRef.current = ''; setPhone(''); setExp(0); setBlocked(false); setNotice(msg); setPhase('phone');
  };

  const kickMsg = (v) => (v.activeDeviceId === '__revoked__' ? 'You were signed out by the administrator.' : 'You were signed out because this number was used on another PC.');
  const attach = (ph) => {
    detach();
    unsub.current = onValue(ref(rtdb, `users/${ph}`), (snap) => {
      const v = snap.val(); if (!v) return;
      if (v.activeDeviceId && v.activeDeviceId !== dev.current) { forget(kickMsg(v)); return; }
      setBlocked(!!v.blocked); setExp(Number(v.expiryDate) || 0); persist();
    });
  };

  // a payment that succeeded but could not be written (e.g. connection dropped) is retried here
  const applyRecharge = async (ph, days, paymentId, rupees) => {
    const at = nowServer();
    const res = await withTimeout(runTransaction(ref(rtdb, `users/${ph}/expiryDate`), (cur) => Math.max(Number(cur) || 0, at) + days * DAY), 10000);
    await set(ref(rtdb, `payments/${ph}/${paymentId}`), { days, amount: rupees, at }).catch(() => {});
    setExp(res.snapshot.val()); persist();
  };
  const flushPending = async (ph) => {
    try {
      const p = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
      if (p && p.phone === ph) { await applyRecharge(ph, p.days, p.paymentId, p.rupees); localStorage.removeItem(PENDING_KEY); }
    } catch { /* will retry on next verify */ }
  };

  const goOfflineFromCache = async (ph) => {
    setOffline(true); phoneRef.current = ph; setPhone(ph);
    const c = await openCache(dev.current);
    const now = Date.now();
    const sane = c && c.phone === ph && now >= c.lastSeen - 120e3 && now >= c.vLocal && now - c.vLocal <= OFFLINE_GRACE;
    if (sane) {
      clock.vServer = c.vServer; clock.vLocal = c.vLocal; clock.vPerf = performance.now() - (now - c.vLocal); // offline time keeps counting toward the 48h
      setExp(c.expiry);
    } else { clock.vPerf = null; setExp(c ? c.expiry : 0); } // forces "connect to internet"
    setPhase('ready');
  };

  const bootstrap = async (ph) => {
    try {
      await syncClock(dev.current);
      const snap = await withTimeout(get(ref(rtdb, `users/${ph}`)));
      const v = snap.val();
      if (!v) return forget();
      if (v.activeDeviceId !== dev.current) return forget(kickMsg(v));
      setBlocked(!!v.blocked); setOffline(false); phoneRef.current = ph; setPhone(ph); setExp(Number(v.expiryDate) || 0); persist();
      attach(ph); setPhase('ready'); flushPending(ph);
    } catch { await goOfflineFromCache(ph); }
  };

  useEffect(() => {
    (async () => {
      if (!isFirebaseConfigured) { setNotice('Firebase is not configured yet. Fill in src/firebaseConfig.js.'); setPhase('error'); return; }
      try { dev.current = (await (await fetch('/api/device-id')).json()).deviceId; if (!dev.current) throw 0; }
      catch { setNotice('Cannot reach the app server to identify this PC.'); setPhase('error'); return; }
      const ph = localStorage.getItem(PHONE_KEY);
      if (ph) bootstrap(ph); else setPhase('phone');
    })();
    const tick = setInterval(() => { setTick((n) => n + 1); persist(); }, 5e3);
    const resync = async () => {
      if (!phoneRef.current || !dev.current) return;
      try { await syncClock(dev.current); setOffline(false); persist(); flushPending(phoneRef.current); } catch { setOffline(true); }
    };
    const rs = setInterval(resync, RESYNC_MS);
    window.addEventListener('online', resync);
    return () => { clearInterval(tick); clearInterval(rs); window.removeEventListener('online', resync); detach(); };
  }, []); // eslint-disable-line

  /* Sign in with a phone number. Returns an error string, or '' on success. */
  const login = async (raw) => {
    const ph = normPhone(raw);
    if (ph.length !== 10) return 'Enter a valid 10-digit mobile number.';
    try {
      await syncClock(dev.current);
      const uref = ref(rtdb, `users/${ph}`);
      const existing = (await withTimeout(get(uref))).val();
      let msg = '';
      if (existing) {
        await withTimeout(update(uref, { activeDeviceId: dev.current, lastLogin: nowServer() }));
        setBlocked(!!existing.blocked); setExp(Number(existing.expiryDate) || 0);
      } else {
        // first time for this number: one free trial per PC, ever
        const claim = await withTimeout(runTransaction(ref(rtdb, `used_devices/${dev.current}`), (cur) => (cur ? undefined : { phone: ph, at: nowServer() })));
        const exp = claim.committed ? nowServer() + TRIAL_MINUTES * 60e3 : 0;
        await withTimeout(set(uref, { expiryDate: exp, activeDeviceId: dev.current, createdAt: nowServer(), trial: claim.committed }));
        setExp(exp);
        if (!claim.committed) msg = 'This PC has already used its free trial. Please recharge to continue.';
      }
      localStorage.setItem(PHONE_KEY, ph); phoneRef.current = ph; setPhone(ph); setOffline(false); setNotice(msg);
      persist(); attach(ph); setPhase('ready'); flushPending(ph);
      return '';
    } catch { return 'Internet connection is required to sign in. Please try again.'; }
  };

  const retry = async () => { if (phoneRef.current) await bootstrap(phoneRef.current); };

  /* Opens Razorpay. Resolves { ok } or { ok:false, error }. */
  const pay = (plan) => new Promise((resolve) => {
    if (!window.Razorpay) return resolve({ ok: false, error: 'Payment script not loaded. Check your internet and reload.' });
    const rzp = new window.Razorpay({
      key: RAZORPAY_KEY_ID, amount: plan.rupees * 100, currency: 'INR', name: 'Retail Manager',
      description: `${plan.days} days subscription`, prefill: { contact: phoneRef.current }, notes: { phone: phoneRef.current, days: plan.days },
      theme: { color: '#1d4ed8' },
      handler: async (resp) => {
        const id = resp.razorpay_payment_id;
        try { await syncClock(dev.current); await applyRecharge(phoneRef.current, plan.days, id, plan.rupees); resolve({ ok: true }); }
        catch {
          localStorage.setItem(PENDING_KEY, JSON.stringify({ phone: phoneRef.current, days: plan.days, paymentId: id, rupees: plan.rupees }));
          resolve({ ok: false, error: `Payment received (ID ${id}) but we could not update your plan yet. Stay connected: it will be applied automatically.` });
        }
      },
      modal: { ondismiss: () => resolve({ ok: false, error: '' }) },
    });
    rzp.on('payment.failed', (r) => resolve({ ok: false, error: r?.error?.description || 'Payment failed.' }));
    rzp.open();
  });

  // ---- derived: always evaluated against the trusted clock, never Date.now() ----
  const pn = performance.now();
  const verifiedAge = clock.vPerf == null ? Infinity : pn - clock.vPerf;
  let reason = phase;
  if (phase === 'ready') {
    if (blocked) reason = 'blocked';
    else if (verifiedAge > OFFLINE_GRACE) reason = 'needs_online';
    else if (expiry <= nowServer()) reason = expiry ? 'expired' : 'trial_used';
    else reason = '';
  }
  return { phase, phone, expiry, offline, notice, reason, isSubscriptionActive: reason === '', login, retry, pay, signOut: () => forget() };
}

/* ---------- plans (used by the lock screen and by the header "Recharge" modal) ---------- */
function RechargePlans({ sub, onDone }) {
  const [busy, setBusy] = useState(0);
  const [msg, setMsg] = useState('');
  const go = async (p) => {
    setBusy(p.days); setMsg('');
    const r = await sub.pay(p);
    setBusy(0);
    if (r.ok) onDone?.(); else if (r.error) setMsg(r.error);
  };
  return (
    <div>
      <div className="grid grid-cols-1 gap-3">
        {PLANS.map((p) => (
          <button key={p.days} disabled={!!busy} onClick={() => go(p)} className={`${btnPrimary} w-full justify-center py-3 text-base`}>
            <Icon name={busy === p.days ? 'spinner' : 'rupee'} /> ₹{p.rupees} / {p.days} Days
          </button>
        ))}
      </div>
      {msg && <p className="mt-3 text-sm text-red-600">{msg}</p>}
    </div>
  );
}

/* ---------- the ONLY thing rendered when the subscription is not active ---------- */
export function RechargeScreen({ sub }) {
  const [num, setNum] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => { e.preventDefault(); setBusy(true); setErr(''); setErr(await sub.login(num)); setBusy(false); };

  const titles = {
    expired: `Your plan expired on ${fmtDate(sub.expiry)}`,
    trial_used: 'Free trial not available',
    needs_online: 'Internet needed to verify your subscription',
    blocked: 'Account blocked',
  };
  let body;
  if (sub.phase === 'loading') body = <div className="py-8 text-center text-slate-400 text-2xl"><Icon name="spinner" /></div>;
  else if (sub.phase === 'error') body = <p className="text-sm text-red-600 text-center">{sub.notice}</p>;
  else if (sub.phase === 'phone') body = (
    <form onSubmit={submit} className="space-y-3">
      <label className="block text-xs font-medium text-slate-600">Mobile number</label>
      <input className="w-full px-2.5 py-2 rounded border border-slate-300 text-sm" inputMode="numeric" maxLength={14} value={num} onChange={(e) => setNum(e.target.value)} placeholder="10-digit mobile number" autoFocus />
      {err && <p className="text-sm text-red-600">{err}</p>}
      <button type="submit" disabled={busy} className={`${btnPrimary} w-full justify-center`}><Icon name={busy ? 'spinner' : 'login'} /> Continue</button>
      <p className="text-xs text-slate-500 text-center">New numbers get a free trial (one per PC).</p>
    </form>
  );
  else body = (
    <div className="space-y-4">
      <p className="text-sm text-slate-600 text-center">{sub.reason === 'blocked' ? 'This number has been blocked. Please contact support.' : sub.reason === 'needs_online' ? 'This PC has been offline for more than 48 hours. Connect to the internet to continue.' : `Recharge for ${sub.phone} to continue.`}</p>
      {sub.reason === 'blocked' ? null : sub.reason === 'needs_online'
        ? <button onClick={sub.retry} className={`${btnPrimary} w-full justify-center`}><Icon name="spinner" /> Retry</button>
        : <RechargePlans sub={sub} />}
      <button onClick={sub.signOut} className="block mx-auto text-xs text-slate-500 underline">Use a different number</button>
    </div>
  );

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-200">
      <div className="bg-white rounded border border-slate-300 shadow p-7 w-full max-w-sm">
        <div className="text-center mb-5">
          <div className="w-14 h-14 rounded bg-blue-700 text-white flex items-center justify-center mx-auto mb-3 text-2xl"><Icon name="wallet" /></div>
          <h1 className="text-xl font-semibold text-slate-800">{titles[sub.reason] || 'Mobile Recharge'}</h1>
        </div>
        {sub.notice && sub.phase !== 'error' && <div className="mb-4 p-3 rounded bg-amber-50 text-amber-800 text-sm">{sub.notice}</div>}
        {body}
      </div>
    </div>
  );
}

/* ---------- "Valid till" badge + Recharge button for the header ---------- */
export function StatusPill() {
  const sub = useContext(SubCtx);
  const [open, setOpen] = useState(false);
  if (!sub) return null;
  const soon = sub.expiry - nowServer() < 3 * DAY;
  return (
    <>
      <span className={`inline-flex items-center gap-1.5 pl-2 pr-1 py-0.5 rounded-full border text-[11px] md:text-xs font-medium whitespace-nowrap ${soon ? 'bg-amber-50 border-amber-300 text-amber-800' : 'bg-green-50 border-green-300 text-green-800'}`}>
        Valid till: {fmtDate(sub.expiry)}
        <button onClick={() => setOpen(true)} className="px-2 py-0.5 rounded-full bg-blue-700 text-white text-[11px] font-semibold">Recharge</button>
      </span>
      {open && <Modal title="Recharge" onClose={() => setOpen(false)}><RechargePlans sub={sub} onDone={() => setOpen(false)} /></Modal>}
    </>
  );
}
