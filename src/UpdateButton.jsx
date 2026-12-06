/* One-click software update. Reads the latest signed release from Firebase (app_update),
   and asks THIS PC's server to download, verify and install it. Admin accounts only. */
import { useEffect, useRef, useState } from 'react';
import { ref, get } from 'firebase/database';
import { rtdb, isFirebaseConfigured } from './firebaseConfig.js';
import { api } from './api.js';
import { useApp, Modal, Icon, btnPrimary } from './ui.jsx';

const parts = (v) => String(v).split('.').map((n) => parseInt(n, 10) || 0);
const newer = (a, b) => { const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

export default function UpdateButton() {
  const { user } = useApp();
  const [cur, setCur] = useState('');
  const [rel, setRel] = useState(null);
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState('idle'); // idle | working | restarting
  const [err, setErr] = useState('');
  const asked = useRef(false);

  useEffect(() => {
    if (!isFirebaseConfigured || user?.role !== 'admin') return undefined;
    const check = async () => {
      try {
        const [v, snap] = await Promise.all([fetch('/api/version', { cache: 'no-store' }).then((r) => r.json()), get(ref(rtdb, 'app_update'))]);
        setCur(v.version);
        const r = snap.val();
        if (r && newer(r.version, v.version)) { setRel(r); if (r.mandatory && !asked.current) { asked.current = true; setOpen(true); } } else setRel(null);
      } catch { /* offline: try again later */ }
    };
    check();
    const t = setInterval(check, 30 * 60e3);
    return () => clearInterval(t);
  }, [user]);

  const install = async () => {
    setStage('working'); setErr('');
    try {
      await api.post('/update/apply', { version: rel.version, url: rel.url, sha256: rel.sha256, signature: rel.signature });
      setStage('restarting');
      const t0 = Date.now();
      const poll = async () => {
        try { const v = await fetch('/api/version', { cache: 'no-store' }).then((r) => r.json()); if (v.version === rel.version) { window.location.reload(); return; } } catch { /* server is restarting */ }
        if (Date.now() - t0 > 120e3) { setStage('idle'); setErr('Installed, but the app did not restart by itself. Close it and start it again.'); return; }
        setTimeout(poll, 1500);
      };
      setTimeout(poll, 3000);
    } catch (e) { setStage('idle'); setErr(e.message); }
  };

  if (!rel) return null;
  return (
    <>
      <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-amber-300 bg-amber-50 text-amber-800 text-[11px] md:text-xs font-semibold whitespace-nowrap">
        <Icon name="alert" className="text-sm" /> Update v{rel.version}
      </button>
      {open && (
        <Modal title="Software update" onClose={() => stage === 'idle' && setOpen(false)}>
          <p className="text-sm text-slate-600">Version <b>{rel.version}</b> is available (you have {cur}).{rel.mandatory ? ' This update is required.' : ''}</p>
          {rel.notes && <div className="mt-3 p-3 rounded bg-slate-50 border border-slate-200 text-sm text-slate-700 whitespace-pre-wrap max-h-48 overflow-y-auto">{rel.notes}</div>}
          <p className="mt-3 text-xs text-slate-500">Your shop data is not touched. The app restarts by itself and this page reloads.</p>
          {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
          <button onClick={install} disabled={stage !== 'idle'} className={`${btnPrimary} w-full mt-4 justify-center`}>
            <Icon name={stage === 'idle' ? 'check' : 'spinner'} /> {stage === 'idle' ? 'Update now' : stage === 'working' ? 'Downloading and installing…' : 'Restarting…'}
          </button>
        </Modal>
      )}
    </>
  );
}
