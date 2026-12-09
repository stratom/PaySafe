import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X, Check, SearchX, ArrowDownToLine } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

export function WhatsAppIcon({ size = 18 }: { size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M20.5 11.6a8.5 8.5 0 0 1-12.6 7.5L3 20.5l1.4-4.8a8.5 8.5 0 1 1 16.1-4.1Z" /><path d="M8.3 7.3c-.9 1-.1 3.2 1.7 5s4 2.6 5 1.7l.9-1.1-2.4-1.3-.8.8a7.4 7.4 0 0 1-2.8-2.8l.8-.8-1.3-2.4Z" /></svg>;
}
export type Tone = 'neutral' | 'green' | 'amber' | 'purple' | 'pink' | 'red';
export function Badge({ children, tone = 'neutral', dot = true }: { children: ReactNode; tone?: Tone; dot?: boolean }) {
  return <span className={`badge badge-${tone}`}>{dot && <span className="status-dot" />}{children}</span>;
}
/** QR en SVG. Con `download` muestra una flecha que guarda el QR como PNG (fondo blanco, alta resolución) con ese nombre de archivo. */
export function QrImage({ value, size = 160, label = 'Enlace del cobro', download }: { value: string; size?: number; label?: string; download?: string }) {
  const frame = useRef<HTMLDivElement>(null);
  return <div className={`qr-frame ${download ? 'qr-frame-download' : ''}`} ref={frame}><QRCodeSVG value={value} size={size} level="M" marginSize={2} title={label} />
    {download && <button type="button" className="qr-download" aria-label={`Descargar ${label}`} title="Descargar imagen del QR" onClick={() => { const svg = frame.current?.querySelector('svg'); if (svg) void downloadQrPng(svg, download); }}><ArrowDownToLine size={14} /></button>}
  </div>;
}
async function downloadQrPng(svg: SVGSVGElement, filename: string) {
  const side = 1024;
  const markup = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('No se pudo preparar la imagen del QR.')); image.src = url; });
    const canvas = document.createElement('canvas'); canvas.width = side; canvas.height = side;
    const context = canvas.getContext('2d'); if (!context) return;
    context.fillStyle = '#fff'; context.fillRect(0, 0, side, side); context.imageSmoothingEnabled = false; context.drawImage(image, 0, 0, side, side);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return;
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename.endsWith('.png') ? filename : `${filename}.png`;
    document.body.append(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } finally { URL.revokeObjectURL(url); }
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
