import { ShieldCheck } from 'lucide-react';

/** Sello junto a un QR CoDi emitido: código de verificación y enlace a /verificar (docs/guardian.md §4.4).
 * Presentacional y compartido: lo usan las vistas de payments; la verificación vive en fraud-shield. */
export function QrSeal({ reference, code, detailed = false }: { reference: string; code: string; detailed?: boolean }) {
  const href = `/verificar?ref=${encodeURIComponent(reference)}&code=${encodeURIComponent(code)}`;
  return <a className={`qr-seal ${detailed ? 'qr-seal-detailed' : ''}`} href={href} target="_blank" rel="noopener" data-testid="qr-seal" title={`Verifica en ${window.location.host}/verificar que este QR es auténtico`}>
    <ShieldCheck size={detailed ? 22 : 18} aria-hidden="true" />
    <span className="qr-seal-body">
      <span className="qr-seal-title">Protegido por Guardián</span>
      <span className="qr-seal-code" data-testid="verify-code">{reference} · {code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code}</span>
      {detailed && <span className="qr-seal-hint">Antes de pagar, confirma en <strong>{window.location.host}/verificar</strong> que este QR es del comercio.</span>}
    </span>
  </a>;
}
