import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X, Check, SearchX } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

export function WhatsAppIcon({ size = 18 }: { size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M20.5 11.6a8.5 8.5 0 0 1-12.6 7.5L3 20.5l1.4-4.8a8.5 8.5 0 1 1 16.1-4.1Z" /><path d="M8.3 7.3c-.9 1-.1 3.2 1.7 5s4 2.6 5 1.7l.9-1.1-2.4-1.3-.8.8a7.4 7.4 0 0 1-2.8-2.8l.8-.8-1.3-2.4Z" /></svg>;
}
export type Tone = 'neutral' | 'green' | 'amber' | 'purple' | 'pink' | 'red';
export function Badge({ children, tone = 'neutral', dot = true }: { children: ReactNode; tone?: Tone; dot?: boolean }) {
  return <span className={`badge badge-${tone}`}>{dot && <span className="status-dot" />}{children}</span>;
}
export function QrImage({ value, size = 160, label = 'Enlace del cobro' }: { value: string; size?: number; label?: string }) {
  return <div className="qr-frame"><QRCodeSVG value={value} size={size} level="M" marginSize={2} title={label} /></div>;
}
export function Dialog({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null); const id = useId();
  useEffect(() => { const element = ref.current; const previous = document.activeElement as HTMLElement | null; element?.showModal(); return () => { element?.close(); previous?.focus(); }; }, []);
  return <dialog ref={ref} className={`dialog ${wide ? 'dialog-wide' : ''}`} aria-labelledby={id} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === ref.current) onClose(); }}><header className="dialog-heading"><h2 id={id}>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Cerrar diálogo"><X size={20} /></button></header><div className="dialog-body">{children}</div></dialog>;
}
export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="empty-state"><span className="empty-icon"><SearchX size={26} /></span><h3>{title}</h3><p>{children}</p>{action}</div>;
}
export function Feedback({ children }: { children: ReactNode }) { return <div className="inline-success" role="status"><Check size={17} />{children}</div>; }
