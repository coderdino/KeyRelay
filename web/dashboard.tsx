import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Activity, ArrowRight, Braces, CircleHelp, Clock3, Eye, KeyRound, Link2, LockKeyhole, LogOut, Pencil, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { ApiError, api, errorMessage, localTime } from './client';
import { Brand, CopyButton, Modal, Notice } from './components';
import { CreationQuota, ProPlan, shareResetTime } from './plans';

type Secret = { name: string; note: string; updatedAt: number };
type SecretValue = Omit<Secret, 'updatedAt'> & { value: string };
type Share = { id: number; name: string; expiresAt: number };
type Overview = {
  secrets: Secret[];
  shares: Share[];
  logs: { action: string; subject: string; occurredAt: number }[];
  usage: { secrets: number; shares: number; vaults: number; sharesResetAt: number };
  limits: { secrets: number; shares: number; vaults: number; historyDays: number; historyEntries: number };
};
type DialogState =
  | { kind: 'add' }
  | { kind: 'edit'; secret: SecretValue }
  | { kind: 'view'; secret: SecretValue }
  | { kind: 'share'; name: string }
  | { kind: 'ready'; url: string; expiresAt: number }
  | { kind: 'delete'; name: string }
  | { kind: 'rotate' }
  | { kind: 'plan' }
  | { kind: 'revoke'; share: Share };

function Form({ onSubmit, action, children, danger }: { onSubmit: (data: FormData) => Promise<void>; action: string; children?: ReactNode; danger?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try { await onSubmit(new FormData(event.currentTarget)); }
    catch (issue) { setError(errorMessage(issue)); }
    finally { setBusy(false); }
  }
  return <form className="form" onSubmit={submit}>{children}<Notice>{error}</Notice><button className={'button ' + (danger ? 'danger' : 'primary')} disabled={busy}>{busy ? 'Working…' : action}</button></form>;
}

function SecretFields({ secret }: { secret?: SecretValue }) {
  return <>
    <label>Name<input name="name" placeholder="e.g. STRIPE_API_KEY" required maxLength={64} pattern="[A-Za-z_][A-Za-z0-9_]*" defaultValue={secret?.name} autoComplete="off" spellCheck={false} /><small>Letters, digits, and underscores. Start with a letter or underscore.</small></label>
    <label>Value<textarea name="value" rows={3} required maxLength={16_384} defaultValue={secret?.value} autoComplete="off" spellCheck={false} /></label>
    <label>Note <small>(optional; not encrypted)</small><input name="note" maxLength={300} placeholder="Where is this used?" defaultValue={secret?.note} /></label>
    {secret && <small>Changing the name or value revokes its active share links.</small>}
  </>;
}

function Usage({ data, showPlan }: { data: Overview; showPlan: () => void }) {
  return <aside className="card usage" aria-label="Free plan usage">
    <div><span className="badge">FREE PLAN</span><h3>Usage & limits</h3></div>
    {(['vaults', 'secrets', 'shares'] as const).map(item => <div className="meter" key={item}>
      <div><span>{item === 'shares' ? 'Shares this month' : item === 'vaults' ? 'Vaults' : 'Secrets'}</span><strong>{data.usage[item]} / {data.limits[item]}</strong></div>
      <progress aria-label={item} value={data.usage[item]} max={data.limits[item]} />
    </div>)}
    <p className="muted">Shares reset {shareResetTime(data.usage.sharesResetAt)}. Your log keeps {data.limits.historyDays} days of activity.</p>
    <p><button type="button" className="link-button" onClick={showPlan}>View Pro plan</button></p>
  </aside>;
}

function Docs() {
  const origin = window.location.origin;
  const curl = `curl --fail-with-body --silent --show-error \\
  -H "Authorization: Bearer $KEYRELAY_KEY" \\
  "${origin}/api/v1/secrets/YOUR_SECRET"`;
  const javascript = `const response = await fetch(
  "${origin}/api/v1/secrets/YOUR_SECRET",
  { headers: { Authorization: "Bearer " + process.env.KEYRELAY_KEY } }
);
if (!response.ok) {
  const error = await response.json().catch(() => null);
  throw new Error("KeyRelay HTTP " + response.status + ": " + (error?.error ?? response.statusText));
}
const { value } = await response.json();`;
  const python = `import json
import os
from urllib.error import HTTPError
from urllib.request import Request, urlopen

request = Request(
    "${origin}/api/v1/secrets/YOUR_SECRET",
    headers={"Authorization": "Bearer " + os.environ["KEYRELAY_KEY"]},
)
try:
    with urlopen(request, timeout=10) as response:
        value = json.load(response)["value"]
except HTTPError as error:
    try:
        message = json.load(error).get("error", error.reason)
    except (AttributeError, ValueError):
        message = error.reason
    raise SystemExit(f"KeyRelay HTTP {error.code}: {message}") from None`;
  const dotenv = `(
  umask 077
  env_file=$(mktemp) || exit 1
  trap 'rm -f "$env_file"' EXIT
  curl --fail --silent --show-error \\
    -H "Authorization: Bearer $KEYRELAY_KEY" \\
    "${origin}/api/v1/export.env" -o "$env_file" || exit 1
  node --env-file="$env_file" app.mjs
)`;
  return <div className="card section-card">
    <div className="section-heading"><div className="feature-icon"><Braces size={21} /></div><div><h2>Unified API</h2><p>Set <code>KEYRELAY_KEY</code> to your master key in a trusted server environment. Never use it in browser code.</p></div></div>
    <div className="endpoint-list"><p><code>GET /api/v1/secrets</code><span>Read all secrets</span></p><p><code>GET /api/v1/secrets/:name</code><span>Read one secret</span></p><p><code>GET /api/v1/export.env</code><span>Export as dotenv text</span></p></div>
    <p className="muted">Replace <code>YOUR_SECRET</code> with the exact secret name (case-sensitive). Save the Node.js example as an <code>.mjs</code> file. The Python example uses only the standard library.</p>
    <p className="muted"><code>401</code> means the master key is missing or invalid; <code>404</code> means the secret name wasn’t found.</p>
    {[{ label: 'cURL', value: curl }, { label: 'JavaScript (Node.js)', value: javascript }, { label: 'Python', value: python }].map(item => <div className="snippet" key={item.label}>
      <div><strong>{item.label}</strong><CopyButton value={item.value} /></div><pre tabIndex={0}>{item.value}</pre>
    </div>)}
    <p className="muted">Dotenv export downloads the entire vault. Load it with a dotenv parser, not <code>source</code>. Replace <code>app.mjs</code> with your Node.js entry point. If export returns <code>422</code>, fetch the original values with the JSON API instead.</p>
    <div className="snippet"><div><strong>Shell (.env download)</strong><CopyButton value={dotenv} /></div><pre tabIndex={0}>{dotenv}</pre></div>
  </div>;
}

const tabs = [
  { id: 'secrets', label: 'Secrets', icon: LockKeyhole },
  { id: 'shares', label: 'Share links', icon: Link2 },
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'api', label: 'API & master key', icon: Braces },
] as const;

export function Dashboard({ email, setMasterKey, signedOut }: { email: string; setMasterKey: (key: string) => void; signedOut: () => void }) {
  const [data, setData] = useState<Overview>();
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<DialogState>();
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('secrets');
  const [opening, setOpening] = useState(false);
  async function refresh() {
    try { setData(await api<Overview>('/vault/overview')); setError(''); }
    catch (issue) {
      if (issue instanceof ApiError && issue.status === 401) signedOut();
      else setError(errorMessage(issue));
    }
  }
  useEffect(() => { void refresh(); }, []);
  async function openSecret(kind: 'edit' | 'view', name: string) {
    setOpening(true);
    setError('');
    try { setDialog({ kind, secret: await api<SecretValue>('/vault/secrets/' + encodeURIComponent(name)) }); }
    catch (issue) { setError(errorMessage(issue)); }
    finally { setOpening(false); }
  }
  async function logout() {
    try { await api('/auth/logout', 'POST', {}); signedOut(); }
    catch (issue) { setError(errorMessage(issue)); }
  }
  const close = () => setDialog(undefined);
  async function mutate(path: string, method: string, payload?: object) {
    await api(path, method, payload);
    close();
    await refresh();
  }
  async function create<T>(path: string, payload: object) {
    try { return await api<T>(path, 'POST', payload); }
    catch (issue) {
      if (issue instanceof ApiError && issue.status === 409) await refresh();
      throw issue;
    }
  }
  function openCreation(next: Extract<DialogState, { kind: 'add' | 'share' }>) {
    setDialog(next);
    void refresh();
  }
  const secretPath = (name: string) => '/vault/secrets/' + encodeURIComponent(name);
  const showSecrets = () => { setTab('secrets'); close(); };
  return <div className="workspace">
    <header className="site-header"><div className="site-inner"><Brand /><div className="account"><span>{email}</span><button className="button secondary button-small" onClick={logout}><LogOut size={16} /> Sign out</button></div></div></header>
    <main className="wrap dashboard">
      <div className="dash-heading"><div><span className="eyebrow"><ShieldCheck size={14} /> PERSONAL WORKSPACE</span><h1>My vault</h1><p>Store secrets once. Fetch them from anywhere.</p></div><button className="button primary" onClick={() => openCreation({ kind: 'add' })}><Plus size={19} /> Add secret</button></div>
      <nav className="dash-tabs" aria-label="Vault sections">{tabs.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => { setTab(id); void refresh(); }} aria-current={tab === id ? 'page' : undefined}><Icon size={17} />{label}</button>)}</nav>
      <Notice>{error}</Notice>
      {!data && <p>{error ? <button className="button secondary" onClick={refresh}>Retry</button> : 'Loading your vault…'}</p>}
      {data && <div className="dash-grid"><Usage data={data} showPlan={() => setDialog({ kind: 'plan' })} /><div className="dash-content">
        {tab === 'secrets' && <section className="card section-card">
          <div className="section-heading"><div className="feature-icon"><LockKeyhole size={21} /></div><div><h2>Secrets</h2><p>Values are encrypted at rest and hidden until you reveal them.</p></div></div>
          {data.secrets.length === 0 ? <div className="empty"><KeyRound size={28} /><h3>Add your first secret</h3><p>Save an API key, token, or password to start.</p><button className="button secondary" onClick={() => openCreation({ kind: 'add' })}><Plus size={16} /> New secret</button></div> :
            <ul className="entries">{data.secrets.map(secret => <li key={secret.name}><div className="entry-text"><code>{secret.name}</code><small>{secret.note || 'Updated ' + localTime(secret.updatedAt)}</small></div><div className="entry-actions">
              <button className="icon-button" type="button" title="Reveal" aria-label={'Reveal ' + secret.name} disabled={opening} onClick={() => openSecret('view', secret.name)}><Eye size={17} /></button>
              <button className="icon-button" type="button" title="Edit" aria-label={'Edit ' + secret.name} disabled={opening} onClick={() => openSecret('edit', secret.name)}><Pencil size={17} /></button>
              <button className="icon-button" type="button" title="Share" aria-label={'Share ' + secret.name} onClick={() => openCreation({ kind: 'share', name: secret.name })}><Link2 size={17} /></button>
              <button className="icon-button red" type="button" title="Delete" aria-label={'Delete ' + secret.name} onClick={() => setDialog({ kind: 'delete', name: secret.name })}><Trash2 size={17} /></button>
            </div></li>)}</ul>}
        </section>}
        {tab === 'shares' && <section className="card section-card">
          <div className="section-heading"><div className="feature-icon"><Link2 size={21} /></div><div><h2>Active share links</h2><p>Links disappear from this list after they’re viewed, revoked, or expired. To share a secret, use its link icon on the Secrets tab.</p></div></div>
          {data.shares.length === 0 ? <div className="empty"><Clock3 size={26} /><h3>No active shares</h3><p>Recipients don’t need an account to reveal a secret.</p></div> :
            <ul className="entries">{data.shares.map(share => <li key={share.id}><div className="entry-text"><code>{share.name}</code><small>Expires {localTime(share.expiresAt)}</small></div><button className="button secondary button-small" onClick={() => setDialog({ kind: 'revoke', share })}>Revoke</button></li>)}</ul>}
          <button className="button secondary button-small" onClick={refresh}><RefreshCw size={15} /> Refresh</button>
        </section>}
        {tab === 'activity' && <section className="card section-card">
          <div className="section-heading"><div className="feature-icon"><Activity size={21} /></div><div><h2>Access history</h2><p>The latest {data.limits.historyEntries} vault reveals, API reads, exports, share events, and key rotations from the last {data.limits.historyDays} days.</p></div></div>
          {data.logs.length === 0 ? <div className="empty"><Activity size={26} /><h3>No access events yet</h3><p>Vault reveals, API fetches, share events, and key rotations will show here.</p></div> :
            <ul className="entries">{data.logs.map((entry, index) => <li key={index}><div className="entry-text"><strong>{entry.action}</strong><small>{entry.subject}</small></div><time dateTime={new Date(entry.occurredAt).toISOString()}>{localTime(entry.occurredAt)}</time></li>)}</ul>}
          <button className="button secondary button-small" onClick={refresh}><RefreshCw size={15} /> Refresh</button>
        </section>}
        {tab === 'api' && <><Docs /><section className="card section-card"><div className="section-heading"><div className="feature-icon"><KeyRound size={21} /></div><div><h2>Master key</h2><p>Generate a replacement if you lose your key or think it was exposed.</p></div></div><button className="button secondary" onClick={() => setDialog({ kind: 'rotate' })}><RefreshCw size={16} /> Rotate master key</button></section></>}
      </div></div>}
      <footer className="dash-footer"><CircleHelp size={15} /> Never put your master key in frontend code, shared chats, or version control.</footer>
    </main>
    {dialog && <Modal key={dialog.kind} title={{ add: 'Add a secret', edit: 'Edit secret', view: 'Secret value', share: 'Create one-time share', ready: 'Your share link is ready', revoke: 'Revoke this share?', delete: 'Delete this secret?', rotate: 'Rotate your master key?', plan: 'Plan details' }[dialog.kind]} close={close}>
      {dialog.kind === 'add' && (data ? <CreationQuota item="secret slot" remaining={data.limits.secrets - data.usage.secrets} recovery={<>
        <p className="quota-note">All {data.limits.secrets} secret slots are in use. Existing secrets are still available to fetch and reveal.</p>
        <p>To add another secret, delete one you no longer need.</p>
        <button type="button" className="button primary" onClick={showSecrets}>Manage secrets</button>
      </>}>
        <Form action="Save secret" onSubmit={async form => {
          await create('/vault/secrets', Object.fromEntries(form));
          close();
          await refresh();
        }}><SecretFields /></Form>
      </CreationQuota> : error ? <><Notice>{error}</Notice><button type="button" className="button secondary" onClick={refresh}>Retry</button></> : <p role="status">Checking vault usage…</p>)}
      {dialog.kind === 'edit' && <Form action="Save secret" onSubmit={form => mutate(secretPath(dialog.secret.name), 'PUT', Object.fromEntries(form))}><SecretFields secret={dialog.secret} /></Form>}
      {dialog.kind === 'view' && <><p><code>{dialog.secret.name}</code></p><pre tabIndex={0}>{dialog.secret.value}</pre><CopyButton value={dialog.secret.value} label="Copy secret" /></>}
      {dialog.kind === 'share' && data && <CreationQuota item="share link" remaining={data.limits.shares - data.usage.shares} recovery={<>
        <p className="quota-note">All {data.limits.shares} share links for this month are used. You can create more on {shareResetTime(data.usage.sharesResetAt)}.</p>
        <p>Existing links still work until they’re opened, revoked, or expired. You can still fetch and reveal your secrets.</p>
      </>}>
        <Form action="Create share link" onSubmit={async form => {
          const result = await create<{ path: string; expiresAt: number }>('/vault/shares', { name: dialog.name, ttl: form.get('ttl') });
          const url = new URL(result.path, window.location.origin);
          url.hash = url.pathname.slice('/s/'.length);
          url.pathname = '/s/';
          setDialog({ kind: 'ready', url: url.href, expiresAt: result.expiresAt });
          await refresh();
        }}><p>Share <code>{dialog.name}</code>. Anyone with the link can reveal the value once before it expires.</p><label>Expires after<select name="ttl" defaultValue="1h"><option value="10m">10 minutes</option><option value="1h">1 hour</option><option value="24h">24 hours</option><option value="7d">7 days</option></select></label><small>Creating a link uses one share, even if it’s never opened. Quota resets {shareResetTime(data.usage.sharesResetAt)}.</small></Form>
      </CreationQuota>}
      {dialog.kind === 'plan' && <ProPlan />}
      {dialog.kind === 'ready' && <><p>Send this link privately. It works once and expires {localTime(dialog.expiresAt)}. Copy it now; it won’t be shown again.</p><input className="share-url" value={dialog.url} readOnly aria-label="One-time share URL" onFocus={event => event.target.select()} /><div className="modal-actions"><CopyButton value={dialog.url} label="Copy link" /><button className="button primary" onClick={close}>Done <ArrowRight size={16} /></button></div></>}
      {dialog.kind === 'delete' && <Form action="Delete secret" danger onSubmit={() => mutate(secretPath(dialog.name), 'DELETE')}><p><code>{dialog.name}</code> and its active shares will stop working immediately.</p></Form>}
      {dialog.kind === 'revoke' && <Form action="Revoke link" danger onSubmit={() => mutate('/vault/shares/' + dialog.share.id, 'DELETE')}><p>This link to <code>{dialog.share.name}</code> will stop working immediately.</p></Form>}
      {dialog.kind === 'rotate' && <Form action="Rotate key" danger onSubmit={async () => {
        const result = await api<{ masterKey: string }>('/vault/master-key/rotate', 'POST', {});
        close(); setMasterKey(result.masterKey); await refresh();
      }}><p>The current key will stop working as soon as it’s rotated. Update any apps that use it with the new key.</p></Form>}
    </Modal>}
  </div>;
}
