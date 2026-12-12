import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Landing } from './landing';
import { CreationQuota, ProPlan, shareResetTime } from './plans';

describe('free plan disclosures', () => {
  it('puts the secret and share caps next to the primary signup button', () => {
    const html = renderToStaticMarkup(<Landing authenticate={() => undefined} />);
    const hero = html.slice(html.indexOf('class="hero-actions"'), html.indexOf('class="illustration"'));
    expect(hero).toContain('Create free vault');
    expect(hero).toContain('50 secrets and 30 one-time shares per month');
  });

  it('warns about the last available slot before showing the form', () => {
    const html = renderToStaticMarkup(<CreationQuota remaining={1} item="secret slot" recovery="Manage secrets">
      <form>Save secret</form>
    </CreationQuota>);
    expect(html).toContain('This is your last secret slot on the Free plan.');
    expect(html).toContain('<form>Save secret</form>');
    expect(html).not.toContain('Manage secrets');
  });

  it('shows the UTC reset instead of a share form at the limit', () => {
    const reset = shareResetTime(Date.UTC(2027, 0, 1));
    const html = renderToStaticMarkup(<CreationQuota remaining={0} item="share link" recovery={<p>Resets {reset}</p>}>
      <form>Create share link</form>
    </CreationQuota>);
    expect(html).toContain('January 1, 2027 at 00:00 UTC');
    expect(html).not.toContain('<form>');
  });

  it('describes Pro without presenting an upgrade button', () => {
    const html = renderToStaticMarkup(<ProPlan />);
    expect(html).toContain('Coming soon');
    expect(html).toContain('Flat rate');
    expect(html).toContain('not per seat');
    expect(html).not.toContain('<button');
  });
});
