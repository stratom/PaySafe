export interface GuardianRules { version: number; reviewAboveCents: number; denyAboveCents: number; burstLimit: number; windowMinutes: number }
export const defaultGuardianRules: GuardianRules = { version: 1, reviewAboveCents: 500000, denyAboveCents: 5000000, burstLimit: 20, windowMinutes: 10 };
export interface GuardianReason { code: string; message: string; severity: 'info' | 'review' | 'deny' }
export interface GuardianAssessment { decision: 'ALLOW' | 'REVIEW' | 'DENY'; reasons: GuardianReason[]; ruleVersion: number }
export interface GuardianCharge { id: string; reference: string; customer: string; concept: string; amountCents: number; createdAt: string; expiresAt: string; cancelledAt?: string; paidCents: number }
export interface GuardianAlert { id: string; chargeId: string; reference: string; customer: string; amountCents: number; reasons: GuardianReason[]; status: 'open' | 'reviewed'; ruleVersion: number; reviewedAt?: string; merchantName?: string; merchantId?: string }
export interface GuardianAudit { id: string; action: string; createdAt: string; details: string; ruleVersion: number }
export interface GuardianDashboard { rules: GuardianRules | null; alerts: GuardianAlert[]; audit: GuardianAudit[]; totalChecked: number }
export interface LinkAssessment { decision: 'recognized' | 'warning' | 'unknown'; title: string; reasons: string[]; merchantName?: string }
export function assessDraft(amountCents: number, rules: GuardianRules, recentCount = 0): GuardianAssessment {
  const reasons: GuardianReason[] = [];
  if (amountCents > rules.denyAboveCents) reasons.push({ code: 'AMOUNT_LIMIT', severity: 'deny', message: 'El importe supera el límite permitido por el comercio.' });
  else if (amountCents > rules.reviewAboveCents) reasons.push({ code: 'AMOUNT_REVIEW', severity: 'review', message: 'El importe supera el umbral de revisión. Confirma que sea correcto.' });
  if (recentCount >= rules.burstLimit) reasons.push({ code: 'FREQUENCY_REVIEW', severity: 'review', message: `Se alcanzó el umbral de solicitudes en ${rules.windowMinutes} minutos. Revisa antes de continuar.` });
  return { decision: reasons.some((reason) => reason.severity === 'deny') ? 'DENY' : reasons.length ? 'REVIEW' : 'ALLOW', reasons, ruleVersion: rules.version };
}
export function guardianObservations(charge: GuardianCharge, rules: GuardianRules, now = Date.now()): GuardianReason[] {
  const reasons = assessDraft(charge.amountCents, rules).reasons;
  if (!charge.cancelledAt && charge.paidCents < charge.amountCents && Date.parse(charge.expiresAt) <= now) reasons.push({ code: 'EXPIRED_BALANCE', severity: 'info', message: 'El enlace venció con saldo pendiente. Su vigencia terminó; los abonos se conservan.' });
  return reasons;
}
export function classifyLink(value: string, origin: string): { path?: string; result?: LinkAssessment } {
  let url: URL; try { url = new URL(value); } catch { return { result: { decision: 'warning', title: 'El enlace no es válido', reasons: ['Pega una URL completa de PaySafe.'] } }; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return { result: { decision: 'warning', title: 'Formato de enlace no permitido', reasons: ['No abras enlaces con credenciales incrustadas o protocolos distintos de HTTP/HTTPS.'] } };
  if (url.origin !== new URL(origin).origin) return { result: { decision: 'unknown', title: 'El enlace no pertenece a este PaySafe', reasons: ['El dominio o puerto no coincide con el servicio. No se ha consultado ni certificado ese sitio externo.'] } };
  if (url.search || url.hash) return { result: { decision: 'warning', title: 'El enlace contiene datos adicionales', reasons: ['Solicita al comercio el enlace directo, sin parámetros o fragmentos añadidos.'] } };
  if (!/^\/pay\/[\w-]{43}$/.test(url.pathname) && !/^\/business\/[a-z0-9-]+$/.test(url.pathname)) return { result: { decision: 'unknown', title: 'Ruta de cobro no reconocida', reasons: ['La dirección no tiene el formato de una solicitud o negocio de PaySafe.'] } };
  return { path: url.pathname };
}
