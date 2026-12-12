import type { ReactNode } from 'react';
import { Check, Layers3 } from 'lucide-react';
import { LIMITS } from '../server/constants';

export const freeCapacity = `${LIMITS.secrets} secrets and ${LIMITS.shares} one-time shares per month`;

export function ProPlan() {
  return <article className="card price-card">
    <h3><Layers3 size={20} /> Pro <span className="badge">Coming soon</span></h3>
    <p className="price">Flat rate <small>not per seat</small></p>
    <p>A planned upgrade for more projects.</p>
    <ul>{['Multiple vaults / projects', 'Unlimited secrets and shares', 'Longer access history', 'Share-link audit details'].map(item => <li key={item}><Check size={16} /> {item}</li>)}</ul>
  </article>;
}

export function shareResetTime(time: number) {
  const date = new Date(time).toLocaleDateString('en', { dateStyle: 'long', timeZone: 'UTC' });
  return date + ' at 00:00 UTC';
}

export function CreationQuota({ remaining, item, recovery, children }: {
  remaining: number; item: string; recovery: ReactNode; children: ReactNode;
}) {
  return remaining > 0 ? <>
    <p className="quota-note">{remaining === 1 ? `This is your last ${item} on the Free plan.` : `${remaining} ${item}s left on the Free plan.`}</p>
    {children}
  </> : recovery;
}
