import { CopyButton } from './components';

export function fetchCommands(origin: string, name = 'YOUR_SECRET') {
  const url = `${origin}/api/v1/secrets/${encodeURIComponent(name)}`;
  return {
    setup: "export KEYRELAY_KEY='paste-your-master-key-here'",
    curl: `curl -fsS "${url}" \\\n  -H "Authorization: Bearer $KEYRELAY_KEY"`,
    node: `const response = await fetch(${JSON.stringify(url)}, {
  headers: { Authorization: "Bearer " + process.env.KEYRELAY_KEY },
});
if (!response.ok) throw new Error("KeyRelay request failed: " + response.status);
const { value } = await response.json();
console.log(value);`,
  };
}

export function FetchSnippets({ name }: { name?: string }) {
  const { setup, curl, node } = fetchCommands(window.location.origin, name);
  const snippets = [
    { title: 'Set up your shell', label: 'Copy setup', value: setup },
    { title: 'cURL', label: 'Copy cURL', value: curl },
    { title: 'Node.js', label: 'Copy Node.js', value: node },
  ];

  return <>
    <p className="muted">Replace the placeholder in the export command with your master key and run it in a trusted shell. Never put your master key in browser code.</p>
    {!name && <p className="muted">Add a secret first, then replace <code>YOUR_SECRET</code> with its name.</p>}
    {snippets.map(({ title, label, value }) => <div className="snippet" key={title}>
      <div><strong>{title}</strong><CopyButton key={value} value={value} label={label} /></div>
      {title === 'Node.js' && <p className="muted">Save as <code>fetch.mjs</code> and run <code>node fetch.mjs</code> in the same shell.</p>}
      <pre tabIndex={0}>{value}</pre>
    </div>)}
  </>;
}
