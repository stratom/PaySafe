import { QrCode, Store, ArrowUpRight } from 'lucide-react';
import { WhatsAppIcon } from '../../../ui/primitives';
export { SettingsPage } from './SettingsPage';
export { useMerchantSettings } from '../state';
export function BusinessLinkBanner({ onQr, onShare }: { onQr: () => void; onShare: () => void }) {
  return <section className="card business-banner"><div className="business-banner-copy"><span className="business-qr-icon"><Store size={23} /><QrCode size={14} /></span><div><h2>Tu negocio, a un escaneo de distancia <ArrowUpRight size={15} /></h2><p>Un solo enlace para que tus clientes consulten y soliciten un cobro.</p></div></div><div className="business-banner-actions"><button className="button secondary" onClick={onQr}><QrCode size={16} />QR del negocio</button><button className="button whatsapp" onClick={onShare}><WhatsAppIcon size={17} />Compartir enlace</button></div></section>;
}
