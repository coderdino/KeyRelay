import { CopyButton } from './components';

export function fetchCommands(origin: string, name = 'YOUR_SECRET') {
  const url = `${origin}/api/v1/secrets/${encodeURIComponent(name)}`;
  return {
    setup: "export KEYRELAY_KEY='paste-your-master-key-here'",
    curl: `curl --fail-with-body --silent --show-error \\
  -H "Authorization: Bearer $KEYRELAY_KEY" \\
  "${url}"`,
    node: `const response = await fetch(${JSON.stringify(url)}, {
  headers: { Authorization: "Bearer " + process.env.KEYRELAY_KEY },
});
if (!response.ok) {
  const error = await response.json().catch(() => null);
  throw new Error("KeyRelay HTTP " + response.status + ": " + (error?.error ?? response.statusText));
}
const { value } = await response.json();
console.log(value);`,
    python: `import json
import os
from urllib.error import HTTPError
from urllib.request import Request, urlopen

request = Request(
    ${JSON.stringify(url)},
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
    raise SystemExit(f"KeyRelay HTTP {error.code}: {message}") from None`,
    dotenv: `(
  umask 077
  env_file=$(mktemp) || exit 1
  trap 'rm -f "$env_file"' EXIT
  curl --fail --silent --show-error \\
    -H "Authorization: Bearer $KEYRELAY_KEY" \\
    "${origin}/api/v1/export.env" -o "$env_file" || exit 1
  node --env-file="$env_file" app.mjs
)`,
  };
}

export function FetchSnippets({ name, showAdvanced }: { name?: string; showAdvanced?: boolean }) {
  const { setup, curl, node, python, dotenv } = fetchCommands(window.location.origin, name);
  const snippets = [
    { title: 'Set up your shell', label: 'Copy setup', value: setup },
    { title: 'cURL (7.76+)', label: 'Copy cURL', value: curl },
    { title: 'Node.js', label: 'Copy Node.js', value: node, help: <>Save as <code>fetch.mjs</code> and run <code>node fetch.mjs</code> in the same shell.</> },
    ...(showAdvanced ? [
      { title: 'Python', label: 'Copy Python', value: python, help: 'Python 3, no packages required.' },
      { title: 'Shell (.env download)', label: 'Copy dotenv download', value: dotenv, help: <>Dotenv export downloads the entire vault. Load it with a dotenv parser, not <code>source</code>. Replace <code>app.mjs</code> with your Node.js entry point. If export returns <code>422</code>, fetch the original values with the JSON API instead.</> },
    ] : []),
  ];

  return <>
    <p className="muted">Replace the placeholder in the export command with your master key and run it in a trusted shell. Never put your master key in browser code.</p>
    {!name && <p className="muted">Add a secret first, then replace <code>YOUR_SECRET</code> with its exact name (case-sensitive).</p>}
    {snippets.map(({ title, label, value, help }) => <div className="snippet" key={title}>
      <div><strong>{title}</strong><CopyButton key={value} value={value} label={label} /></div>
      {help && <p className="muted">{help}</p>}
      <pre tabIndex={0}>{value}</pre>
    </div>)}
  </>;
}
