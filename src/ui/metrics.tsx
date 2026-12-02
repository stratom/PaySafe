import { ArrowUpRight, type LucideIcon } from 'lucide-react';
import type { Tone } from './primitives';
export interface MetricItem { label: string; value: string | number; detail: string; Icon: LucideIcon; tone: Tone }
export function MetricGrid({ items }: { items: MetricItem[] }) {
  return <section className="metric-grid" aria-label="Indicadores">{items.map(({ label, value, detail, Icon, tone }) => <article className="card metric-card" key={label}><div className="metric-top"><span className={`metric-icon tone-${tone}`}><Icon size={19} /></span><span>{label}</span><ArrowUpRight size={14} className="metric-arrow" /></div><strong>{value}</strong><p>{detail}</p></article>)}</section>;
}
