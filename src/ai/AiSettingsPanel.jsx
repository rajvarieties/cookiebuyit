import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, Field, Icon, inp, btnPrimary, btnGhost, card } from '../ui.jsx';

/* Settings → AI Assistant (admin only). Talks to /api/ai/config and /api/ai/test in server/ai.mjs */
export default function AiSettingsPanel() {
  const { toast } = useApp();
  const [f, setF] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState(null);

  const load = () => api.get('/ai/config').then((c) => { setF({ ...c, groq_api_key: '' }); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setResult(null); };

  // "Test" saves first, so it always tests what is on the screen
  const save = async (test) => {
    setBusy(test ? 'test' : 'save'); setResult(null);
    try {
      const { provider, groq_api_key, groq_model, vision_model, local_url, local_model } = f;
      await api.put('/ai/config', { provider, groq_api_key, groq_model, vision_model, local_url, local_model });
      await load();
      if (!test) toast('AI settings saved');
      else {
        const r = await api.post('/ai/test', {});
        setResult({ ok: true, text: `Connected to ${r.model || 'the model'} in ${r.ms} ms` });
      }
    } catch (e) { setResult({ ok: false, text: e.message }); }
    setBusy('');
  };

  if (error) return <div className={`${card} p-4 text-sm text-red-600`}>Could not load AI settings: {error}</div>;
  if (!f) return <div className={`${card} p-4 text-sm text-slate-500`}>Loading…</div>;
  const local = f.provider === 'local';

  return (
    <div className={`${card} p-4`}>
      <h3 className="font-semibold text-slate-800 mb-3">AI Assistant</h3>
      <div className="space-y-3">
        <Field label="Where the AI runs">
          <select className={inp} value={f.provider} onChange={set('provider')}>
            <option value="groq">Groq (cloud, needs internet)</option>
            <option value="local">Local model (Ollama / LM Studio)</option>
          </select>
        </Field>

        {local ? (
          <>
            <Field label="Local server address"><input className={inp} value={f.local_url || ''} onChange={set('local_url')} /></Field>
            <Field label="Model name"><input className={inp} value={f.local_model || ''} onChange={set('local_model')} /></Field>
          </>
        ) : (
          <>
            <Field label={f.has_key ? `Groq API key (saved ${f.key_hint}, blank = keep it)` : 'Groq API key'}>
              <input type="password" autoComplete="new-password" className={inp} value={f.groq_api_key} onChange={set('groq_api_key')} placeholder="gsk_…" />
            </Field>
            {f.key_from_env && <p className="text-xs text-orange-700">The GROQ_API_KEY environment variable is set and is used instead of a key typed here.</p>}
            <Field label="Chat model"><input className={inp} value={f.groq_model || ''} onChange={set('groq_model')} /></Field>
            <Field label="Photo reading model"><input className={inp} value={f.vision_model || ''} onChange={set('vision_model')} /></Field>
          </>
        )}

        <p className="text-xs text-slate-500">
          {local ? 'Requests go to the address above.' : 'What you type, attached files and the shop data the AI looks up are sent to Groq.'}
        </p>
      </div>

      {result && <p className={`mt-3 text-sm ${result.ok ? 'text-green-700' : 'text-red-600'}`}>{result.text}</p>}

      <div className="flex gap-2 mt-5">
        <button onClick={() => save(true)} disabled={!!busy} className={btnGhost}>{busy === 'test' ? 'Testing…' : 'Save & test'}</button>
        <button onClick={() => save(false)} disabled={!!busy} className={`${btnPrimary} flex-1`}><Icon name={busy === 'save' ? 'spinner' : 'save'} /> Save</button>
      </div>
    </div>
  );
}
