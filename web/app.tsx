import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Eye, KeyRound, ShieldCheck } from 'lucide-react';
import { ApiError, api, errorMessage } from './client';
import { Brand, CopyButton, Modal, Notice } from './components';
import { Landing } from './landing';
import { Dashboard } from './dashboard';
import { freeCapacity } from './plans';

type AuthResult = { email: string; masterKey?: string };

function Auth({ mode, switchMode, close, signedIn }: {
  mode: 'signup' | 'login'; switchMode: () => void; close: () => void; signedIn: (result: AuthResult) => void;
}) {
  const signup = mode === 'signup';
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try { signedIn(await api('/auth/' + mode, 'POST', { email: form.get('email'), password: form.get('password') })); }
    catch (issue) { setError(errorMessage(issue)); setBusy(false); }
  }
  return <Modal title={signup ? 'Create your free vault' : 'Sign in to KeyRelay'} close={close}>
    <p>{signup ? `One vault with ${freeCapacity}. No credit card required.` : 'Pick up where you left off.'}</p>
    <form className="form" onSubmit={submit}>
      <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>Password<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} minLength={10} required />{signup && <small>At least 10 characters and at most 72 bytes.</small>}</label>
      <Notice>{error}</Notice>
      <button className="button primary" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create vault' : 'Sign in'} <ArrowRight size={17} /></button>
    </form>
    <p className="switch-auth">{signup ? 'Already have an account? ' : 'New to KeyRelay? '}<button type="button" className="link-button" onClick={switchMode}>{signup ? 'Sign in' : 'Create a vault'}</button></p>
  </Modal>;
}

function SharePage({ token }: { token: string }) {
  const [result, setResult] = useState<{ name: string; value: string }>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'checking' | 'active' | 'unavailable' | 'error'>('checking');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const sharePath = '/public/shares/' + encodeURIComponent(token);
  useEffect(() => {
    let current = true;
    api<void>(sharePath).then(() => {
      if (current) setStatus('active');
    }).catch(issue => {
      if (!current) return;
      setStatus(issue instanceof ApiError && issue.status === 410 ? 'unavailable' : 'error');
      setError(errorMessage(issue));
    });
    return () => { current = false; };
  }, [sharePath, attempt]);
  async function reveal() {
    setBusy(true);
    setError('');
    try {
      setResult(await api(sharePath + '/reveal', 'POST', {}));
    } catch (issue) {
      if (issue instanceof ApiError && issue.status === 410) setStatus('unavailable');
      setError(errorMessage(issue));
    } finally { setBusy(false); }
  }
  return <main className="share-page">
    <Brand />
    <div className="card share-card">
      <div className="feature-icon"><ShieldCheck size={25} /></div>
      <span className="kicker">PRIVATE, ONE-TIME SHARE</span>
      <h1>{result ? 'Secret revealed' : { checking: 'Checking share link…', active: 'A secret was shared with you', unavailable: 'Share unavailable', error: 'Could not check share' }[status]}</h1>
      <Notice>{error}</Notice>
      {status === 'error' && <button type="button" className="button secondary" onClick={() => {
        setStatus('checking'); setError(''); setAttempt(value => value + 1);
      }}>Retry</button>}
      {result ? <>
        <p>This link is now burned. Copy the value before closing or refreshing this page.</p>
        <div className="recipient-value">{result.name}<pre tabIndex={0}>{result.value}</pre></div>
        <CopyButton value={result.value} label="Copy secret" />
      </> : status === 'active' && <>
        <p>This link works only once. Make sure you’re ready to save the secret somewhere private before opening it.</p>
        <button type="button" className="button primary" onClick={reveal} disabled={busy}><Eye size={18} /> {busy ? 'Revealing…' : 'Reveal secret'}</button>
      </>}
    </div>
  </main>;
}

function Workspace() {
  const [email, setEmail] = useState<string | null>();
  const [key, setKey] = useState<string>();
  const [mode, setMode] = useState<'login' | 'signup'>();
  const [error, setError] = useState('');
  useEffect(() => {
    api<AuthResult>('/auth/session').then(result => setEmail(result.email)).catch(issue => {
      if (!(issue instanceof ApiError && issue.status === 401)) setError(errorMessage(issue));
      setEmail(null);
    });
  }, []);
  if (email === undefined) return <main className="share-page"><Brand /><p role="status">Loading KeyRelay…</p></main>;
  return <>
    {email ? <Dashboard email={email} setMasterKey={setKey} signedOut={() => { setKey(undefined); setEmail(null); }} /> : <>
      {error && <Notice>{error}</Notice>}
      <Landing authenticate={setMode} />
      {mode && <Auth key={mode} mode={mode} switchMode={() => setMode(mode === 'login' ? 'signup' : 'login')} close={() => setMode(undefined)} signedIn={result => {
        setEmail(result.email); setKey(result.masterKey); setMode(undefined); setError('');
        window.scrollTo(0, 0);
      }} />}
    </>}
    {key && <Modal title="Save your master key" close={() => setKey(undefined)}>
      <p>This is the only time we’ll show this key. Save it somewhere secure. It can read <strong>every secret in your vault</strong>; use it only from trusted servers.</p>
      <pre className="key-display"><KeyRound size={17} /> <span>{key}</span></pre>
      <div className="modal-actions"><CopyButton value={key} label="Copy master key" /><button className="button primary" onClick={() => setKey(undefined)}>Done</button></div>
    </Modal>}
  </>;
}

export function App() {
  const share = /^\/s\/([^/]+)\/?$/.exec(window.location.pathname);
  return share ? <SharePage token={share[1]} /> : <Workspace />;
}
