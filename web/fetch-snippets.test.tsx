import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCommands, FetchSnippets } from './fetch-snippets';

const origin = 'https://vault.example.test';
const run = promisify(execFile);

afterEach(() => vi.unstubAllGlobals());

describe('fetch snippets', () => {
  it('renders copyable setup and examples for the saved name, or a placeholder for an empty vault', () => {
    vi.stubGlobal('window', { location: { origin } });
    const saved = renderToStaticMarkup(<FetchSnippets name="HACKATHON_DEMO" />);
    expect(saved.match(/\/api\/v1\/secrets\/HACKATHON_DEMO/g)).toHaveLength(2);
    expect(saved).not.toContain('YOUR_SECRET');
    expect(saved).toContain('export KEYRELAY_KEY=');
    expect(saved).toContain('Copy setup');
    expect(saved).toContain('Copy cURL');
    expect(saved).toContain('Copy Node.js');
    expect(saved).toContain('node fetch.mjs');
    expect(saved).not.toContain('Copy Python');
    expect(renderToStaticMarkup(<FetchSnippets />)).toContain('YOUR_SECRET');
    expect(fetchCommands(origin, 'HACKATHON_DEMO').curl).toBe(
      'curl --fail-with-body --silent --show-error \\\n  -H "Authorization: Bearer $KEYRELAY_KEY" \\\n  "https://vault.example.test/api/v1/secrets/HACKATHON_DEMO"',
    );
  });

  it('keeps the advanced API examples and uses the saved name in Python too', () => {
    vi.stubGlobal('window', { location: { origin } });
    const docs = renderToStaticMarkup(<FetchSnippets name="HACKATHON_DEMO" showAdvanced />);
    expect(docs.match(/\/api\/v1\/secrets\/HACKATHON_DEMO/g)).toHaveLength(3);
    expect(docs).toContain('Copy Python');
    expect(docs).toContain('Copy dotenv download');
    expect(docs).toContain('/api/v1/export.env');
    expect(docs).toContain('umask 077');
    expect(docs).not.toContain('YOUR_SECRET');
  });

  it('runs the Node snippet as an ES module and prints the fetched value', async () => {
    const { node } = fetchCommands(origin, 'HACKATHON_DEMO');
    const fixture = `
      globalThis.fetch = async (url, options) => {
        if (url !== "https://vault.example.test/api/v1/secrets/HACKATHON_DEMO" ||
            options.headers.Authorization !== "Bearer fixture-key") throw new Error("Unexpected request");
        return Response.json({ value: "fixture-value" });
      };
    `;
    const { stdout } = await run(process.execPath, ['--input-type=module', '--eval', fixture + node], {
      env: { ...process.env, KEYRELAY_KEY: 'fixture-key' },
    });
    expect(stdout.trim()).toBe('fixture-value');
  });
});
