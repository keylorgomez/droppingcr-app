import type { LabelData } from "./printLabel";
import type { AdminOrder } from "../services/ordersService";
import type { AdminSale } from "../services/salesService";
import { formatDate, formatPhone } from "./formatters";

/**
 * Guía y aviso de envío armados desde la fila de la lista, sin abrir el
 * detalle. El saldo sale de `total_paid` de la lista; el detalle lo recalcula
 * con los abonos en vivo, así que ante una duda manda el detalle.
 */
export function labelForOrder(order: AdminOrder): LabelData {
  return {
    recipientName:  order.guest_name  ?? undefined,
    recipientPhone: order.guest_phone ?? undefined,
    shippingMethod: order.shipping_method,
    products:       order.items.map((item) => ({ name: item.product_name, size: item.variant_size, qty: item.quantity })),
    trackingNumber: order.tracking_number ?? undefined,
    province:       order.province ?? undefined,
    canton:         order.canton   ?? undefined,
    district:       order.district ?? undefined,
    detail:         order.address_detail ?? undefined,
    cashOnDelivery: Math.max(0, order.order_total - order.total_paid),
    date:           formatDate(order.sold_at),
  };
}

export function labelForSale(sale: AdminSale): LabelData {
  return {
    recipientName:  sale.guest_name  ?? undefined,
    recipientPhone: sale.guest_phone ?? undefined,
    shippingMethod: sale.shipping_method,
    products:       [{ name: sale.product_name, size: sale.variant_size, qty: sale.quantity }],
    trackingNumber: sale.tracking_number ?? undefined,
    province:       sale.province ?? undefined,
    canton:         sale.canton   ?? undefined,
    district:       sale.district ?? undefined,
    detail:         sale.address_detail ?? undefined,
    cashOnDelivery: Math.max(0, sale.sale_price + sale.shipping_cost - sale.total_paid),
    date:           formatDate(sale.sold_at),
  };
}

/** El mismo aviso de "va en camino" que manda el detalle del pedido. */
export function shippedWhatsAppUrl(phone: string | null, tracking: string | null): string | null {
  const number = formatPhone(phone);
  if (!number) return null;
  const message = tracking?.trim()
    ? `¡Buenas! Te saluda Dropping CR 👋\n\nTu pedido ya va en camino 📦\n\nEl número de guía de Correos CR es: *${tracking.trim()}*\n\nPodés rastrearlo en https://rastrea.correos.go.cr o en tu perfil de nuestra página. ¡Cualquier duda estamos aquí!`
    : `¡Buenas! Te saluda Dropping CR 👋\n\nTu pedido ya va en camino 🚚\n\nEn breve recibirás más información sobre la entrega. ¡Cualquier duda estamos aquí!`;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
