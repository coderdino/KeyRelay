import { ArrowRight, Braces, Check, Clock3, KeyRound, Layers3, LockKeyhole, ShieldCheck, Zap } from 'lucide-react';
import { Brand } from './components';

export function Landing({ authenticate }: { authenticate: (mode: 'signup' | 'login') => void }) {
  const features = [
    { icon: LockKeyhole, title: 'One private vault', description: 'Save API keys, tokens, and passwords once. Your secret values are encrypted at rest.' },
    { icon: Braces, title: 'One key, every project', description: 'Use the same master key to fetch secrets from a simple REST API. Works with any stack.' },
    { icon: Clock3, title: 'Share it once', description: 'Send a private link that stops working after the first reveal or when its timer runs out.' },
  ];
  return <>
    <header className="site-header"><div className="site-inner"><Brand /><nav aria-label="Main navigation"><a href="#features">Features</a><a href="#pricing">Pricing</a><button className="button secondary" onClick={() => authenticate('login')}>Sign in</button></nav></div></header>
    <main>
      <section className="hero wrap">
        <div className="hero-copy">
          <span className="eyebrow"><Zap size={14} /> THE PERSONAL SECRETS VAULT</span>
          <h1>One key for all your secrets <span>— and every secret you share destroys itself.</span></h1>
          <p>Trade scattered <code>.env</code> files for one private vault. Fetch secrets from any project and share them with links that only work once.</p>
          <div className="hero-actions"><button className="button primary" onClick={() => authenticate('signup')}>Create free vault <ArrowRight size={18} /></button><a className="button secondary" href="#features">See how it works</a></div>
          <div className="hero-proof"><Check size={15} /> No credit card <span>·</span> <Check size={15} /> Free to get started</div>
        </div>
        <div className="illustration" aria-hidden="true">
          <div className="terminal">
            <div className="terminal-head"><i /><i /><i /><span>keyrelay — terminal</span></div>
            <div className="terminal-body"><p><b>$</b> export KEYRELAY_KEY='your-master-key'<br /><b>$</b> curl /api/v1/secrets/STRIPE_KEY \<br />&nbsp;&nbsp;&nbsp; -H <strong>"Authorization: Bearer $KEYRELAY_KEY"</strong></p>
              <p className="terminal-result">{'{'}<br />&nbsp; "name": <strong>"STRIPE_KEY"</strong>,<br />&nbsp; "value": <strong>"sk_test_••••••••"</strong><br />{'}'}</p>
              <div className="terminal-status"><span /> 200 OK <small>One vault. One API.</small></div>
            </div>
          </div>
          <div className="share-preview"><div className="feature-icon"><Clock3 size={21} /></div><div><strong>One-time share ready</strong><small>Expires after one view</small></div><ShieldCheck size={20} /></div>
        </div>
      </section>
      <section className="section wrap" id="features"><span className="kicker">LESS SPRAWL, MORE SHIPPING</span><h2>Built for how you ship</h2><div className="feature-grid">{features.map(({ icon: Icon, title, description }) =>
        <article className="card feature" key={title}><div className="feature-icon"><Icon size={22} /></div><h3>{title}</h3><p>{description}</p></article>)}</div>
      </section>
      <section className="section wrap" id="pricing"><span className="kicker">STRAIGHTFORWARD PRICING</span><h2>Free for your next hack</h2><div className="pricing-grid">
        <article className="card price-card"><h3><KeyRound size={20} /> Free</h3><p className="price">$0 <small>forever</small></p><p>For solo builders and weekend teams.</p><ul>{['1 personal vault', '50 secrets', '30 one-time shares / month', '7 days of access history'].map(item => <li key={item}><Check size={16} /> {item}</li>)}</ul><button className="button primary" onClick={() => authenticate('signup')}>Start free <ArrowRight size={17} /></button></article>
        <article className="card price-card"><h3><Layers3 size={20} /> Pro <span className="badge">Coming soon</span></h3><p className="price">Flat rate <small>not per seat</small></p><p>A planned upgrade for more projects.</p><ul>{['Multiple vaults / projects', 'Unlimited secrets and shares', 'Longer access history', 'Share-link audit details'].map(item => <li key={item}><Check size={16} /> {item}</li>)}</ul></article>
      </div></section>
    </main>
    <footer className="wrap footer"><Brand /><span>A personal vault for developers.</span></footer>
  </>;
}
