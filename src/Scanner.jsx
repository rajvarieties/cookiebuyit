import { useEffect, useRef, useState } from 'react';
import { Modal, Icon, inp, btnPrimary } from './ui.jsx';

function beep() {
  try {
    const c = new (window.AudioContext || window.webkitAudioContext)();
    const o = c.createOscillator(); o.frequency.value = 880; o.connect(c.destination); o.start();
    setTimeout(() => { o.stop(); c.close(); }, 90);
  } catch { /* sound is optional */ }
  navigator.vibrate?.(40);
}

/**
 * Barcode scanner. Live camera (Chrome's built-in BarcodeDetector, or the ZXing library as fallback),
 * "Take photo" mode that works even on plain http://, and manual typing.
 * continuous=true keeps the camera open after each scan (used in Billing).
 */
export default function Scanner({ title = 'Scan barcode', hint, onDetect, onClose, continuous = false }) {
  const videoRef = useRef(null);
  const handler = useRef(onDetect); handler.current = onDetect;
  const closer = useRef(onClose); closer.current = onClose;
  const lastRef = useRef({ code: '', t: 0 });
  const [live, setLive] = useState(false);
  const [err, setErr] = useState('');
  const [last, setLast] = useState('');
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);

  const found = (raw) => {
    const code = String(raw || '').trim();
    if (!code) return;
    const now = Date.now();
    if (code === lastRef.current.code && now - lastRef.current.t < 2000) return; // ignore the same frame twice
    lastRef.current = { code, t: now };
    beep(); setLast(code); handler.current(code);
    if (!continuous) closer.current();
  };

  useEffect(() => {
    let stop = false, stream = null, timer = null, reader = null;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setErr('Live camera needs HTTPS (or localhost). Use “Take photo” below, it works everywhere.');
      return undefined;
    }
    (async () => {
      try {
        const video = videoRef.current;
        if ('BarcodeDetector' in window) {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
          if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
          video.srcObject = stream; await video.play(); setLive(true);
          const detector = new window.BarcodeDetector();
          let working = false;
          const tick = async () => {
            if (stop) return;
            if (!working && video.readyState >= 2) {
              working = true;
              try { const r = await detector.detect(video); if (r[0]) found(r[0].rawValue); } catch { /* keep scanning */ }
              working = false;
            }
            timer = setTimeout(tick, 150);
          };
          tick();
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/library');
          reader = new BrowserMultiFormatReader();
          await reader.decodeFromConstraints({ video: { facingMode: 'environment' }, audio: false }, video, (result) => { if (result) found(result.getText()); });
          if (!stop) setLive(true);
        }
      } catch {
        if (!stop) setErr('Could not open the camera. Allow camera permission, or use “Take photo” below.');
      }
    })();
    return () => {
      stop = true; clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      try { reader?.reset(); } catch { /* already stopped */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPhoto = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    setBusy(true); setErr('');
    try {
      let code = '';
      if ('BarcodeDetector' in window) {
        const r = await new window.BarcodeDetector().detect(await createImageBitmap(file));
        code = r[0]?.rawValue || '';
      } else {
        const { BrowserMultiFormatReader } = await import('@zxing/library');
        const url = URL.createObjectURL(file);
        try { code = (await new BrowserMultiFormatReader().decodeFromImageUrl(url)).getText(); } finally { URL.revokeObjectURL(url); }
      }
      if (code) found(code); else setErr('No barcode found in that photo. Move closer and keep it sharp.');
    } catch { setErr('No barcode found in that photo. Move closer and keep it sharp.'); }
    setBusy(false);
  };

  const submitManual = () => { if (manual.trim()) { found(manual); setManual(''); } };

  return (
    <Modal title={title} onClose={onClose}>
      <div className="relative bg-slate-900 rounded overflow-hidden aspect-[4/3] flex items-center justify-center">
        <video ref={videoRef} playsInline muted className={`absolute inset-0 w-full h-full object-cover ${live ? '' : 'hidden'}`} />
        {live ? (
          <div className="absolute inset-x-6 top-1/2 h-0.5 bg-red-500/80 shadow-[0_0_8px_rgba(239,68,68,.9)]" />
        ) : (
          <div className="text-slate-400 text-center px-6">
            <Icon name="camera" className="text-4xl mb-2" />
            <p className="text-sm">{err ? '' : 'Starting camera…'}</p>
          </div>
        )}
      </div>
      {err && <p className="mt-2 text-sm text-orange-700 bg-orange-50 border border-orange-200 rounded px-3 py-2">{err}</p>}
      {hint && <p className="mt-2 text-xs text-slate-500">{hint}</p>}
      {continuous && last && <p className="mt-2 text-sm text-green-800 bg-green-50 border border-green-200 rounded px-3 py-2"><Icon name="check-circle" className="mr-1.5" />Last scan: <b>{last}</b></p>}

      <label className={`${btnPrimary} w-full mt-3 cursor-pointer ${busy ? 'opacity-60 pointer-events-none' : ''}`}>
        <Icon name={busy ? 'spinner' : 'camera'} /> {busy ? 'Reading…' : 'Take photo of barcode'}
        <input type="file" accept="image/*" capture="environment" className="hidden" onChange={onPhoto} />
      </label>

      <div className="flex gap-2 mt-3" onKeyDown={(e) => e.key === 'Enter' && submitManual()}>
        <input className={inp} placeholder="Or type the barcode number" value={manual} onChange={(e) => setManual(e.target.value)} inputMode="numeric" />
        <button type="button" onClick={submitManual} className="px-4 rounded border border-slate-300 bg-white text-sm font-medium hover:bg-slate-50">Use</button>
      </div>
      {continuous && <button type="button" onClick={onClose} className="mt-3 w-full px-4 py-2 rounded border border-slate-300 bg-white text-sm font-medium hover:bg-slate-50">Done</button>}
    </Modal>
  );
}
