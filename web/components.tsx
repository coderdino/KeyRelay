import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, KeyRound, X } from 'lucide-react';

export function Brand() {
  return <a className="brand" href="/" aria-label="KeyRelay home"><span className="brand-icon"><KeyRound size={18} /></span>KeyRelay<span className="brand-dot">.</span></a>;
}

export function Notice({ children }: { children: ReactNode }) {
  return children ? <div className="notice" role="alert">{children}</div> : null;
}

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [state, setState] = useState('');
  return <button type="button" className="button button-small secondary" onClick={async () => {
    try { await navigator.clipboard.writeText(value); setState('Copied'); }
    catch { setState('Select and copy the text'); }
  }}>{state === 'Copied' ? <Check size={15} /> : <Copy size={15} />}{state || label}</button>;
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="modal" aria-label={title} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="modal-heading"><h2>{title}</h2><button type="button" className="icon-button" onClick={close} aria-label="Close"><X size={20} /></button></div>
    {children}
  </dialog>;
}
