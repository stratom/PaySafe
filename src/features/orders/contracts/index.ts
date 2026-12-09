// Contratos públicos de Pedidos por chat (src/features/orders/SPEC.md).
export type ChatSide = 'buyer' | 'merchant';
export type ChatMessageKind = 'text' | 'order' | 'charge' | 'paid' | 'rejected' | 'cancelled';
export type OrderStatus = 'requested' | 'approved' | 'rejected' | 'cancelled';
export interface ChatMessage { id: string; cursor: number; conversationId: string; sender: ChatSide | 'system'; kind: ChatMessageKind; body: string; orderId: string | null; createdAt: string }
export interface ChatOrder { id: string; conversationId: string; status: OrderStatus; description: string; amountCents: number | null; chargeId: string | null; createdAt: string }
/** Proyección del cobro de un pedido aprobado, tal como la ve el chat. */
export interface ChatCharge { id: string; reference: string; customer: string; concept: string; businessName: string; amountCents: number; balanceCents: number; status: 'pending' | 'partial' | 'paid' | 'expired' | 'cancelled'; expiresAt: string; publicToken: string; qr: { qrString: string; verifyCode: string | null; isTestAmount: boolean; chargedAmountCents: number } | null }
export interface ChatConversation { id: string; merchantId: string; buyerUserId: string; buyerName: string; createdAt: string; lastMessageAt: string; lastMessage: ChatMessage | null; unread: number; openOrders: number; merchantName?: string }
export interface ChatThread { messages: ChatMessage[]; orders: ChatOrder[]; charges: Record<string, ChatCharge> }

export const MAX_MESSAGE_LENGTH = 1000;
export const MAX_ORDER_LENGTH = 500;
export const MAX_OPEN_ORDERS = 5;
// Sin caracteres de control (salvo saltos de línea y tabuladores); espacios exteriores recortados.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g;
function clean(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(CONTROL, '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return text && text.length <= max ? text : null;
}
export const cleanMessage = (value: unknown) => clean(value, MAX_MESSAGE_LENGTH);
export const cleanOrderText = (value: unknown) => clean(value, MAX_ORDER_LENGTH);
/** Concepto del cobro generado a partir del pedido: primera línea, recortada al límite del cobro. */
export function orderConcept(description: string): string {
  const first = description.split('\n')[0].trim();
  return (first.length > 60 ? `${first.slice(0, 57)}…` : first) || 'Pedido';
}
