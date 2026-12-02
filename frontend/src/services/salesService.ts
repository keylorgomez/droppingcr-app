import { supabase } from "../lib/supabaseClient";
import { fetchAll } from "../lib/fetchAll";
import { sendTransactionalEmail } from "../lib/emailService";
import { getUserExternalSales } from "./externalSalesService";
import { SHIPPING_RATES } from "../config/shipping";
import {
  DELIVERY_STATUS, SALE_STATUS, SHIPPING_METHOD,
} from "../constants/domain";

// ── Shipping & Delivery UI arrays ──────────────────────────────────────────

// `legacy` entries are no longer offered for new sales but stay here so
// historical orders still render their label.
export const SHIPPING_OPTIONS = [
  { value: "personal_grecia",   label: "Entrega personal (Grecia)", cost: 0                                },
  { value: "mensajero_sjo",     label: "Mensajero privado",         cost: SHIPPING_RATES.MENSAJERO         },
  { value: "mensajero_cartago", label: "Mensajero — Cartago",       cost: SHIPPING_RATES.MENSAJERO, legacy: true },
  { value: "correos_gam",       label: "Correos CR — GAM",          cost: SHIPPING_RATES.CORREOS_GAM       },
  { value: "correos_fuera_gam", label: "Correos CR — Fuera GAM",    cost: SHIPPING_RATES.CORREOS_FUERA_GAM },
] as const;

export type ShippingMethod = typeof SHIPPING_OPTIONS[number]["value"];

export const DELIVERY_STATUSES = [
  { value: "validating", label: "Validando",  bgCls: "bg-amber-100  text-amber-700"  },
  { value: "confirmed",  label: "Confirmado", bgCls: "bg-orange-100 text-orange-700" },
  { value: "apartada",   label: "Apartada",   bgCls: "bg-yellow-100 text-yellow-700" },
  { value: "shipped",    label: "Enviado",    bgCls: "bg-blue-100   text-blue-700"   },
  { value: "delivered",  label: "Entregado",  bgCls: "bg-green-100  text-green-700"  },
  { value: "cancelled",  label: "Cancelado",  bgCls: "bg-red-100    text-red-600"    },
] as const;

export type DeliveryStatus = typeof DELIVERY_STATUSES[number]["value"];

export function deliveryStatusMeta(value: string) {
  return (
    DELIVERY_STATUSES.find((statusEntry) => statusEntry.value === value) ??
    DELIVERY_STATUSES[0]
  );
}

// ── Raw Supabase row types (internal) ─────────────────────────────────────

interface RawProductImage { image_url: string; is_primary: boolean; display_order: number; }

interface RawPendingSaleRow {
  id:              string;
  sale_price:      number;
  shipping_cost:   number | null;
  guest_name:      string | null;
  guest_phone:     string | null;
  note:            string | null;
  sold_at:         string;
  variant_id:      string | null;
  delivery_status: string | null;
  product_variants: { size: string; products: { name: string } | null } | null;
  payments:         Array<{ id: string; amount: number; note: string | null; paid_at: string }>;
}

interface RawUserSaleRow {
  id:              string;
  sale_price:      number;
  shipping_cost:   number | null;
  shipping_method: string | null;
  delivery_status: string | null;
  tracking_number: string | null;
  status:          string;
  sold_at:         string;
  note:            string | null;
  product_variants: {
    size: string;
    products: { name: string; product_images: RawProductImage[] } | null;
  } | null;
  payments: Array<{ amount: number }>;
}

interface RawUserOrderRow {
  id:              string;
  shipping_cost:   number | null;
  shipping_method: string | null;
  delivery_status: string | null;
  tracking_number: string | null;
  status:          string;
  sold_at:         string;
  note:            string | null;
  order_items: Array<{
    sale_price: number;
    quantity:   number;
    product_variants: {
      size: string;
      products: { name: string; product_images: RawProductImage[] } | null;
    } | null;
  }>;
  payments: Array<{ amount: number }>;
}

interface RawAdminSaleRow {
  id:              string;
  sold_at:         string;
  sale_price:      number;
  shipping_cost:   number | null;
  shipping_method: string | null;
  delivery_status: string | null;
  tracking_number: string | null;
  status:          string;
  note:            string | null;
  guest_name:      string | null;
  guest_phone:     string | null;
  province:        string | null;
  canton:          string | null;
  district:        string | null;
  address_detail:  string | null;
  variant_id:      string | null;
  quantity:        number | null;
  product_variants: {
    size: string;
    products: { name: string; product_images: RawProductImage[] } | null;
  } | null;
  payments: Array<{ amount: number }>;
}

interface RawRefundRow {
  id:         string;
  sale_id:    string | null;
  amount:     number;
  reason:     string | null;
  created_at: string;
  sales: {
    guest_name:       string | null;
    guest_phone:      string | null;
    product_variants: { size: string; products: { name: string } | null } | null;
  } | null;
  special_orders: {
    guest_name:  string | null;
    guest_phone: string | null;
    description: string;
    size:        string | null;
  } | null;
  orders: {
    guest_name:  string | null;
    guest_phone: string | null;
    order_items: Array<{ product_variants: { size: string; products: { name: string } | null } | null }> | null;
  } | null;
  external_sales: {
    guest_name:   string | null;
    guest_phone:  string | null;
    product_name: string;
  } | null;
}

interface RawSalePaymentLogRow {
  id:      string;
  amount:  number;
  note:    string | null;
  paid_at: string;
  sales: {
    id:              string;
    guest_name:      string | null;
    guest_phone:     string | null;
    sale_price:      number;
    shipping_cost:   number | null;
    delivery_status: string | null;
    product_variants: { size: string; products: { name: string } | null } | null;
  } | null;
}

interface RawOrderPaymentLogRow {
  id:      string;
  amount:  number;
  note:    string | null;
  paid_at: string;
  orders: {
    id:              string;
    guest_name:      string | null;
    guest_phone:     string | null;
    delivery_status: string | null;
    shipping_cost:   number | null;
    order_items:     Array<{ sale_price: number; quantity: number }>;
  } | null;
}

// ── Shared types ───────────────────────────────────────────────────────────

export interface SaleInput {
  /** Id único por intento: un doble toque o reintento no registra dos ventas. */
  request_id?:      string;
  product_id:       string;
  variant_id:       string;
  quantity:         number;
  sale_price:       number;
  note:             string | null;
  guest_name:       string | null;
  guest_phone:      string | null;
  status:           "completed" | "pending";
  initial_payment:  number;
  shipping_method:  ShippingMethod;
  shipping_cost:    number;
  delivery_status:  DeliveryStatus;
  tracking_number:  string | null;
  province?:        string | null;
  canton?:          string | null;
  district?:        string | null;
  address_detail?:  string | null;
}

export interface Payment {
  id:      string;
  amount:  number;
  note:    string | null;
  paid_at: string;
}

export interface OrderItemDetail {
  product_name: string;
  variant_size: string;
  quantity:     number;
  sale_price:   number;
  image_url:    string;
}

export interface PendingSale {
  id:              string;
  sale_price:      number;
  shipping_cost:   number;
  guest_name:      string | null;
  guest_phone:     string | null;
  note:            string | null;
  sold_at:         string;
  product_name:    string;
  variant_size:    string;
  variant_id:      string;
  delivery_status: string;
  total_paid:      number;
  remaining:       number;
  payments:        Payment[];
  isOrder?:        boolean;
  orderItems?:     OrderItemDetail[];
  /** Venta fuera del catálogo: sin variante, sin envío, sin foto. */
  isExternal?:     boolean;
}

export interface ClientDebt {
  key:         string;
  guest_name:  string | null;
  guest_phone: string | null;
  sales:       PendingSale[];
  total_sale:  number;
  total_paid:  number;
  remaining:   number;
}

export interface UserOrder {
  id:              string;
  sale_price:      number;
  shipping_cost:   number;
  shipping_method: string;
  delivery_status: string;
  tracking_number: string | null;
  status:          "pending" | "completed";
  sold_at:         string;
  note:            string | null;
  product_name:    string;
  variant_size:    string;
  image_url:       string;
  total_paid:      number;
  isMultiOrder?:   boolean;
  items?:          OrderItemDetail[];
  /** Venta de algo fuera del catálogo: no tiene foto, talla ni envío. */
  isExternal?:     boolean;
  /** Venta externa que vino de un encargo. */
  fromSpecialOrder?: boolean;
}

export interface AdminSale {
  id:              string;
  sold_at:         string;
  sale_price:      number;
  shipping_cost:   number;
  shipping_method: string;
  delivery_status: string;
  tracking_number: string | null;
  province:        string | null;
  canton:          string | null;
  district:        string | null;
  address_detail:  string | null;
  status:          "pending" | "completed";
  note:            string | null;
  guest_name:      string | null;
  guest_phone:     string | null;
  product_name:    string;
  variant_size:    string;
  variant_id:      string;
  quantity:        number;
  image_url:       string;
  total_paid:      number;
}

export interface RefundLog {
  id:           string;
  sale_id:      string | null;
  guest_name:   string | null;
  guest_phone:  string | null;
  product_name: string;
  variant_size: string;
  amount:       number;
  reason:       string | null;
  created_at:   string;
}

interface RawExternalPaymentLogRow {
  id:      string;
  amount:  number;
  note:    string | null;
  paid_at: string;
  external_sales: {
    id:           string;
    guest_name:   string | null;
    guest_phone:  string | null;
    sale_price:   number;
    product_name: string;
  } | null;
}

export interface PaymentLog {
  id:              string;
  amount:          number;
  note:            string | null;
  paid_at:         string;
  sale_id:         string;
  guest_name:      string | null;
  guest_phone:     string | null;
  product_name:    string;
  variant_size:    string;
  delivery_status: string;
  sale_price:      number;
  shipping_cost:   number;
}

// ── Email helper (shared with ordersService) ───────────────────────────────

export function triggerNewOrderEmail(
  guestPhone:   string | null,
  guestName:    string | null,
  items:        { variant_id: string; quantity: number; sale_price: number }[],
  shippingCost: number,
): void {
  (async () => {
    const resolvedItems = await Promise.all(
      items.map(async (item) => {
        const { data: variant } = await supabase
          .from("product_variants")
          .select("size, products(name)")
          .eq("id", item.variant_id)
          .single();
        const product = variant?.products as unknown as { name: string } | null;
        return {
          product_name: product?.name ?? "Producto",
          variant_size: variant?.size ?? "—",
          quantity:     item.quantity,
          sale_price:   item.sale_price,
        };
      }),
    );

    const itemsTotal = resolvedItems.reduce(
      (total, item) => total + item.sale_price * item.quantity, 0
    );

    sendTransactionalEmail({
      type: "new_order",
      data: {
        guest_phone:   guestPhone,
        guest_name:    guestName,
        items:         resolvedItems,
        shipping_cost: shippingCost,
        total:         itemsTotal + shippingCost,
      },
    });
  })().catch((err) => console.warn("[silencioso]", err));
}

// ── Record manual sale ─────────────────────────────────────────────────────

export async function recordManualSale(data: SaleInput): Promise<void> {
  // Una sola transacción en la base (record_sale): stock, venta, apartado y
  // pago se guardan juntos o no se guarda nada.
  const { error } = await supabase.rpc("record_sale", {
    p: {
      product_id:      data.product_id,
      variant_id:      data.variant_id,
      quantity:        data.quantity,
      sale_price:      data.sale_price,
      guest_name:      data.guest_name,
      guest_phone:     data.guest_phone,
      status:          data.status,
      note:            data.note,
      shipping_method: data.shipping_method,
      shipping_cost:   data.shipping_cost,
      delivery_status: data.delivery_status,
      tracking_number: data.tracking_number,
      province:        data.province       ?? null,
      canton:          data.canton         ?? null,
      district:        data.district       ?? null,
      address_detail:  data.address_detail ?? null,
      initial_payment: data.initial_payment,
      request_id:      data.request_id ?? null,
    },
  });
  if (error) throw new Error(error.message);

  // `sale_price` es el total de la línea; el correo espera precio unitario.
  triggerNewOrderEmail(
    data.guest_phone,
    data.guest_name,
    [{ variant_id: data.variant_id, quantity: data.quantity, sale_price: data.sale_price / data.quantity }],
    data.shipping_cost,
  );
}

// ── Update delivery status + tracking ─────────────────────────────────────

export async function updateSaleDelivery(
  saleId:          string,
  delivery_status: DeliveryStatus,
  tracking_number: string | null,
): Promise<void> {
  const { error } = await supabase
    .from("sales")
    .update({ delivery_status, tracking_number })
    .eq("id", saleId);
  if (error) throw new Error(error.message);
}

// ── Get pending sales ──────────────────────────────────────────────────────

export async function getPendingSales(): Promise<PendingSale[]> {
  const { data, error } = await supabase
    .from("sales")
    .select(`
      id, sale_price, shipping_cost, guest_name, guest_phone, note, sold_at,
      variant_id, delivery_status,
      product_variants ( size, products ( name ) ),
      payments ( id, amount, note, paid_at )
    `)
    .eq("status", SALE_STATUS.PENDING)
    .order("sold_at", { ascending: true });

  if (error) throw new Error(error.message);

  return (data as unknown as RawPendingSaleRow[]).map((saleRow) => {
    const shippingCost = saleRow.shipping_cost ?? 0;
    const totalOwed    = saleRow.sale_price + shippingCost;
    const totalPaid    = saleRow.payments.reduce(
      (total, payment) => total + payment.amount, 0
    );
    return {
      id:              saleRow.id,
      sale_price:      saleRow.sale_price,
      shipping_cost:   shippingCost,
      guest_name:      saleRow.guest_name   ?? null,
      guest_phone:     saleRow.guest_phone  ?? null,
      note:            saleRow.note         ?? null,
      sold_at:         saleRow.sold_at,
      product_name:    saleRow.product_variants?.products?.name ?? "—",
      variant_size:    saleRow.product_variants?.size            ?? "—",
      variant_id:      saleRow.variant_id                        ?? "",
      delivery_status: saleRow.delivery_status                   ?? DELIVERY_STATUS.VALIDATING,
      total_paid:      totalPaid,
      remaining:       Math.max(0, totalOwed - totalPaid),
      payments:        (saleRow.payments ?? []).sort(
        (paymentA: Payment, paymentB: Payment) =>
          new Date(paymentB.paid_at).getTime() - new Date(paymentA.paid_at).getTime()
      ),
    };
  });
}

// ── Get individual payments for a sale ────────────────────────────────────

export async function getPaymentsForSale(saleId: string): Promise<Payment[]> {
  const { data, error } = await supabase
    .from("payments")
    .select("id, amount, note, paid_at")
    .eq("sale_id", saleId)
    .order("paid_at", { ascending: true });
  if (error) throw new Error(error.message);
  return data as Payment[];
}

// ── Get individual payments for an order ──────────────────────────────────

export async function getPaymentsForOrder(orderId: string): Promise<Payment[]> {
  const { data, error } = await supabase
    .from("payments")
    .select("id, amount, note, paid_at")
    .eq("order_id", orderId)
    .order("paid_at", { ascending: true });
  if (error) throw new Error(error.message);
  return data as Payment[];
}

// ── Abonos: todo pasa en la base, en una transacción (add_payment /
// delete_payment). Antes eran 3 llamadas sueltas y un doble toque registraba
// el abono dos veces.

export type PaymentParent = "sale" | "order" | "external";

export interface PaymentResult {
  total_owed: number;
  total_paid: number;
  remaining:  number;
  completed:  boolean;
}

export async function recordPayment(
  kind:   PaymentParent,
  id:     string,
  amount: number,
  note:   string | null,
): Promise<PaymentResult> {
  const { data, error } = await supabase.rpc("add_payment", {
    p_kind: kind, p_id: id, p_amount: amount, p_note: note,
  });
  if (error) throw new Error(error.message);
  const raw = data as Record<string, number | string | boolean>;
  return {
    total_owed: Number(raw.total_owed) || 0,
    total_paid: Number(raw.total_paid) || 0,
    remaining:  Number(raw.remaining)  || 0,
    completed:  Boolean(raw.completed),
  };
}

/** Borra un abono; si deja de estar saldada, la venta vuelve a pendiente. */
export async function deletePayment(paymentId: string): Promise<void> {
  const { error } = await supabase.rpc("delete_payment", { p_payment_id: paymentId });
  if (error) throw new Error(error.message);
}

/** Abono a una venta individual. */
export async function addPayment(saleId: string, amount: number, note: string | null): Promise<void> {
  await recordPayment("sale", saleId, amount, note);
}

/**
 * Cancela una venta como si nunca se hubiera hecho: deja de contar su ingreso
 * y su costo, el stock del catálogo vuelve y, si `refund`, se registra la
 * devolución de lo pagado. Todo o nada, en la base.
 */
export async function cancelSale(
  kind:   "sale" | "order" | "external",
  id:     string,
  note:   string | null,
  /** Cuánto se le devolvió al cliente. null = todo lo pagado. */
  refundAmount: number | null = null,
): Promise<number> {
  const { data, error } = await supabase.rpc("cancel_sale", { p_kind: kind, p_id: id, p_note: note, p_refund_amount: refundAmount });
  if (error) throw new Error(error.message);
  return Number(data) || 0;
}

// ── Claim orders matching user's WhatsApp ──────────────────────────────────

export async function claimOrders(userId: string, whatsapp: string): Promise<number> {
  const last8 = whatsapp.replace(/\D/g, "").slice(-8);
  if (!last8) return 0;

  const { data, error } = await supabase.rpc("claim_orders_by_phone", {
    p_user_id:     userId,
    p_phone_last8: last8,
  });

  if (error) {
    console.error("claimOrders rpc error:", error.message);
    return 0;
  }

  return (data as number) ?? 0;
}

// ── Get orders for logged-in customer ─────────────────────────────────────

export async function getUserOrders(userId: string): Promise<UserOrder[]> {
  const [salesResult, ordersResult, externalSales] = await Promise.all([
    supabase
      .from("sales")
      .select(`
        id, sale_price, shipping_cost, shipping_method,
        delivery_status, tracking_number, status, sold_at, note,
        product_variants (
          size,
          products (
            name,
            product_images ( image_url, is_primary, display_order )
          )
        ),
        payments ( amount )
      `)
      .eq("customer_id", userId)
      .order("sold_at", { ascending: false }),
    supabase
      .from("orders")
      .select(`
        id, shipping_cost, shipping_method,
        delivery_status, tracking_number, status, sold_at, note,
        order_items (
          quantity, sale_price,
          product_variants (
            size,
            products (
              name,
              product_images ( image_url, is_primary, display_order )
            )
          )
        ),
        payments ( amount )
      `)
      .eq("customer_id", userId)
      .order("sold_at", { ascending: false }),
    getUserExternalSales(userId),
  ]);

  if (salesResult.error)  throw new Error(salesResult.error.message);
  if (ordersResult.error) throw new Error(`orders: ${ordersResult.error.message}`);

  const pickPrimaryImage = (images: RawProductImage[]): string => {
    const sorted = [...images].sort((imageA, imageB) => {
      if (imageA.is_primary !== imageB.is_primary) return imageA.is_primary ? -1 : 1;
      return imageA.display_order - imageB.display_order;
    });
    return sorted[0]?.image_url ?? "";
  };

  const singleSales: UserOrder[] = (salesResult.data as unknown as RawUserSaleRow[]).map((saleRow) => {
    const totalPaid = saleRow.payments.reduce(
      (total, payment) => total + payment.amount, 0
    );
    return {
      id:              saleRow.id,
      sale_price:      saleRow.sale_price,
      shipping_cost:   saleRow.shipping_cost  ?? 0,
      shipping_method: saleRow.shipping_method ?? SHIPPING_METHOD.PERSONAL_GRECIA,
      delivery_status: saleRow.delivery_status ?? DELIVERY_STATUS.VALIDATING,
      tracking_number: saleRow.tracking_number ?? null,
      status:          saleRow.status as UserOrder["status"],
      sold_at:         saleRow.sold_at,
      note:            saleRow.note ?? null,
      product_name:    saleRow.product_variants?.products?.name ?? "—",
      variant_size:    saleRow.product_variants?.size ?? "—",
      image_url:       pickPrimaryImage(saleRow.product_variants?.products?.product_images ?? []),
      total_paid:      totalPaid,
    };
  });

  const multiOrders: UserOrder[] = (ordersResult.data as unknown as RawUserOrderRow[]).map((orderRow) => {
    const items      = orderRow.order_items;
    const itemsTotal = items.reduce(
      (total, item) => total + item.sale_price * item.quantity, 0
    );
    const totalPaid  = orderRow.payments.reduce(
      (total, payment) => total + payment.amount, 0
    );
    const firstItem  = items[0];
    const isMulti    = items.length > 1;

    const orderItems: OrderItemDetail[] = items.map((rawItem) => ({
      product_name: rawItem.product_variants?.products?.name ?? "Producto",
      variant_size: rawItem.product_variants?.size ?? "—",
      quantity:     rawItem.quantity,
      sale_price:   rawItem.sale_price,
      image_url:    pickPrimaryImage(rawItem.product_variants?.products?.product_images ?? []),
    }));

    return {
      id:              orderRow.id,
      sale_price:      itemsTotal,
      shipping_cost:   orderRow.shipping_cost  ?? 0,
      shipping_method: orderRow.shipping_method ?? SHIPPING_METHOD.PERSONAL_GRECIA,
      delivery_status: orderRow.delivery_status ?? DELIVERY_STATUS.VALIDATING,
      tracking_number: orderRow.tracking_number ?? null,
      status:          orderRow.status as UserOrder["status"],
      sold_at:         orderRow.sold_at,
      note:            orderRow.note ?? null,
      product_name:    isMulti ? `${items.length} productos` : (firstItem?.product_variants?.products?.name ?? "—"),
      variant_size:    isMulti ? "Varios" : (firstItem?.product_variants?.size ?? "—"),
      image_url:       pickPrimaryImage(firstItem?.product_variants?.products?.product_images ?? []),
      total_paid:      totalPaid,
      isMultiOrder:    true,
      items:           orderItems,
    };
  });

  // Las ventas externas se presentan como un pedido más: el cliente no tiene
  // por qué saber que el producto no estaba en el catálogo, solo cuánto debe.
  const externals: UserOrder[] = externalSales.map((sale) => ({
    id:              sale.id,
    sale_price:      sale.sale_price,
    shipping_cost:   0,
    shipping_method: SHIPPING_METHOD.PERSONAL_GRECIA,
    delivery_status: sale.status === "cancelled" ? DELIVERY_STATUS.CANCELLED : DELIVERY_STATUS.DELIVERED,
    tracking_number: null,
    // Cancelada: no debe nada; el chip de entrega ya dice "Cancelado".
    status:          sale.status === "cancelled" ? "completed" : sale.status,
    sold_at:         sale.sold_at,
    note:            sale.note,
    product_name:    sale.product_name,
    variant_size:    "—",
    image_url:       "",
    total_paid:      sale.total_paid,
    isExternal:      true,
    fromSpecialOrder: sale.from_special_order || /^Encargo/.test(sale.note ?? ""),
  }));

  return [...singleSales, ...multiOrders, ...externals].sort(
    (orderA, orderB) => new Date(orderB.sold_at).getTime() - new Date(orderA.sold_at).getTime()
  );
}

// ── Admin: all single-item sales ───────────────────────────────────────────

export async function getAllSales(): Promise<AdminSale[]> {
  const { data, error } = await fetchAll(() => supabase
    .from("sales")
    .select(`
      id, sold_at, sale_price, shipping_cost, shipping_method,
      delivery_status, tracking_number, status, note,
      guest_name, guest_phone, province, canton, district, address_detail,
      variant_id, quantity,
      product_variants (
        size,
        products (
          name,
          product_images ( image_url, is_primary, display_order )
        )
      ),
      payments ( amount )
    `)
    .order("sold_at", { ascending: false }));

  if (error) throw new Error(error.message);

  return (data as unknown as RawAdminSaleRow[]).map((saleRow) => {
    const rawImages = saleRow.product_variants?.products?.product_images ?? [];
    const images    = [...rawImages].sort((imageA, imageB) => {
      if (imageA.is_primary !== imageB.is_primary) return imageA.is_primary ? -1 : 1;
      return imageA.display_order - imageB.display_order;
    });
    const totalPaid = saleRow.payments.reduce(
      (total, payment) => total + payment.amount, 0
    );
    return {
      id:              saleRow.id,
      sold_at:         saleRow.sold_at,
      sale_price:      saleRow.sale_price,
      shipping_cost:   saleRow.shipping_cost   ?? 0,
      shipping_method: saleRow.shipping_method ?? SHIPPING_METHOD.PERSONAL_GRECIA,
      delivery_status: saleRow.delivery_status ?? DELIVERY_STATUS.VALIDATING,
      tracking_number: saleRow.tracking_number ?? null,
      province:        saleRow.province        ?? null,
      canton:          saleRow.canton          ?? null,
      district:        saleRow.district        ?? null,
      address_detail:  saleRow.address_detail  ?? null,
      status:          saleRow.status as AdminSale["status"],
      note:            saleRow.note            ?? null,
      guest_name:      saleRow.guest_name      ?? null,
      guest_phone:     saleRow.guest_phone     ?? null,
      product_name:    saleRow.product_variants?.products?.name ?? "—",
      variant_size:    saleRow.product_variants?.size           ?? "—",
      variant_id:      saleRow.variant_id                       ?? "",
      quantity:        saleRow.quantity                         ?? 1,
      image_url:       images[0]?.image_url                     ?? "",
      total_paid:      totalPaid,
    };
  });
}

// ── Refund log ─────────────────────────────────────────────────────────────

export async function getRefundsLog(): Promise<RefundLog[]> {
  const { data, error } = await fetchAll(() => supabase
    .from("refunds")
    .select(`
      id, sale_id, amount, reason, created_at,
      sales (
        guest_name, guest_phone,
        product_variants ( size, products ( name ) )
      ),
      special_orders ( guest_name, guest_phone, description, size ),
      orders ( guest_name, guest_phone, order_items ( product_variants ( size, products ( name ) ) ) ),
      external_sales ( guest_name, guest_phone, product_name )
    `)
    .order("created_at", { ascending: false }));

  if (error) throw new Error(error.message);

  return (data as unknown as RawRefundRow[]).map((refundRow) => {
    const orderItems = refundRow.orders?.order_items ?? [];
    const orderName  = orderItems.length > 1
      ? `${orderItems.length} productos (Pedido)`
      : orderItems[0]?.product_variants?.products?.name;
    const parent     = refundRow.sales ?? refundRow.orders ?? refundRow.external_sales ?? refundRow.special_orders;
    return {
    id:           refundRow.id,
    sale_id:      refundRow.sale_id,
    guest_name:   parent?.guest_name  ?? null,
    guest_phone:  parent?.guest_phone ?? null,
    product_name: refundRow.sales?.product_variants?.products?.name
      ?? orderName
      ?? (refundRow.external_sales ? `${refundRow.external_sales.product_name} (Externa)` : undefined)
      ?? (refundRow.special_orders ? `${refundRow.special_orders.description} (Encargo cancelado)` : "—"),
    variant_size: refundRow.sales?.product_variants?.size
      ?? (orderItems.length === 1 ? orderItems[0]?.product_variants?.size : undefined)
      ?? refundRow.special_orders?.size ?? "—",
    amount:       refundRow.amount,
    reason:       refundRow.reason     ?? null,
    created_at:   refundRow.created_at,
    };
  });
}

// ── Payment log (sales + orders merged) ───────────────────────────────────

export async function getPaymentsLog(): Promise<PaymentLog[]> {
  const [salesPmtsResult, orderPmtsResult, externalPmtsResult, specialPmtsResult] = await Promise.all([
    fetchAll(() => supabase
      .from("payments")
      .select(`
        id, amount, note, paid_at,
        sales (
          id, guest_name, guest_phone, sale_price, shipping_cost, delivery_status,
          product_variants ( size, products ( name ) )
        )
      `)
      .not("sale_id", "is", null)
      .order("paid_at", { ascending: false })),
    fetchAll(() => supabase
      .from("payments")
      .select(`
        id, amount, note, paid_at,
        orders (
          id, guest_name, guest_phone, delivery_status, shipping_cost,
          order_items ( sale_price, quantity )
        )
      `)
      .not("order_id", "is", null)
      .order("paid_at", { ascending: false })),
    fetchAll(() => supabase
      .from("payments")
      .select(`
        id, amount, note, paid_at,
        external_sales ( id, guest_name, guest_phone, sale_price, product_name )
      `)
      .not("external_sale_id", "is", null)
      .order("paid_at", { ascending: false })),
    fetchAll(() => supabase
      .from("payments")
      .select(`
        id, amount, note, paid_at,
        special_orders ( id, guest_name, guest_phone, description, size, estimated_price )
      `)
      .not("special_order_id", "is", null)
      .order("paid_at", { ascending: false })),
  ]);

  // Si una de las tres falla, mejor un error visible que un log incompleto.
  if (salesPmtsResult.error)    throw new Error(salesPmtsResult.error.message);
  if (orderPmtsResult.error)    throw new Error(orderPmtsResult.error.message);
  if (externalPmtsResult.error) throw new Error(externalPmtsResult.error.message);
  if (specialPmtsResult.error)  throw new Error(specialPmtsResult.error.message);

  const saleLogs: PaymentLog[] = (salesPmtsResult.data as unknown as RawSalePaymentLogRow[]).map((paymentRow) => ({
    id:              paymentRow.id,
    amount:          paymentRow.amount,
    note:            paymentRow.note               ?? null,
    paid_at:         paymentRow.paid_at,
    sale_id:         paymentRow.sales?.id          ?? "",
    guest_name:      paymentRow.sales?.guest_name  ?? null,
    guest_phone:     paymentRow.sales?.guest_phone ?? null,
    product_name:    paymentRow.sales?.product_variants?.products?.name ?? "—",
    variant_size:    paymentRow.sales?.product_variants?.size           ?? "—",
    delivery_status: paymentRow.sales?.delivery_status                  ?? DELIVERY_STATUS.VALIDATING,
    sale_price:      paymentRow.sales?.sale_price                       ?? 0,
    shipping_cost:   paymentRow.sales?.shipping_cost                    ?? 0,
  }));

  const orderLogs: PaymentLog[] = (orderPmtsResult.data as unknown as RawOrderPaymentLogRow[]).map((paymentRow) => {
    const order      = paymentRow.orders;
    const items      = order?.order_items ?? [];
    const itemsTotal = items.reduce(
      (total, item) => total + item.sale_price * item.quantity, 0
    );
    return {
      id:              paymentRow.id,
      amount:          paymentRow.amount,
      note:            paymentRow.note              ?? null,
      paid_at:         paymentRow.paid_at,
      sale_id:         order?.id                    ?? "",
      guest_name:      order?.guest_name            ?? null,
      guest_phone:     order?.guest_phone           ?? null,
      product_name:    items.length > 1 ? "Pedido multi-producto" : "Pedido",
      variant_size:    "—",
      delivery_status: order?.delivery_status       ?? DELIVERY_STATUS.VALIDATING,
      sale_price:      itemsTotal,
      shipping_cost:   order?.shipping_cost         ?? 0,
    };
  });

  // Un abono a una venta externa es un ingreso igual que los demás: si no
  // apareciera acá, el log de Movimientos no cuadraría con la caja.
  const externalLogs: PaymentLog[] = (
    (externalPmtsResult.data ?? []) as unknown as RawExternalPaymentLogRow[]
  ).map((paymentRow) => ({
    id:              paymentRow.id,
    amount:          paymentRow.amount,
    note:            paymentRow.note ?? null,
    paid_at:         paymentRow.paid_at,
    sale_id:         paymentRow.external_sales?.id          ?? "",
    guest_name:      paymentRow.external_sales?.guest_name  ?? null,
    guest_phone:     paymentRow.external_sales?.guest_phone ?? null,
    product_name:    paymentRow.external_sales?.product_name
      ? `${paymentRow.external_sales.product_name} (Externa)`
      : "Venta externa",
    variant_size:    "—",
    delivery_status: DELIVERY_STATUS.DELIVERED,
    sale_price:      paymentRow.external_sales?.sale_price ?? 0,
    shipping_cost:   0,
  }));

  // Adelantos de encargos todavía sin entregar (al entregar pasan a la venta
  // externa y salen arriba como abono de esa venta).
  const specialLogs: PaymentLog[] = (
    (specialPmtsResult.data ?? []) as unknown as Array<{
      id: string; amount: number; note: string | null; paid_at: string;
      special_orders: { id: string; guest_name: string | null; guest_phone: string | null;
                        description: string; size: string | null; estimated_price: number } | null;
    }>
  ).map((paymentRow) => ({
    id:              paymentRow.id,
    amount:          paymentRow.amount,
    note:            paymentRow.note ?? null,
    paid_at:         paymentRow.paid_at,
    sale_id:         paymentRow.special_orders?.id          ?? "",
    guest_name:      paymentRow.special_orders?.guest_name  ?? null,
    guest_phone:     paymentRow.special_orders?.guest_phone ?? null,
    product_name:    `${paymentRow.special_orders?.description ?? "Encargo"} (Adelanto de encargo)`,
    variant_size:    paymentRow.special_orders?.size ?? "—",
    delivery_status: DELIVERY_STATUS.VALIDATING,
    sale_price:      Number(paymentRow.special_orders?.estimated_price ?? 0),
    shipping_cost:   0,
  }));

  return [...saleLogs, ...orderLogs, ...externalLogs, ...specialLogs].sort(
    (paymentA, paymentB) =>
      new Date(paymentB.paid_at).getTime() - new Date(paymentA.paid_at).getTime()
  );
}

// ── Admin: update single sale ──────────────────────────────────────────────

export async function updateSaleAdmin(
  saleId:          string,
  delivery_status: DeliveryStatus,
  tracking_number: string | null,
  note:            string | null,
  prevStatus?:     string,
  variantId?:      string,
): Promise<void> {
  const isCancelling = delivery_status === DELIVERY_STATUS.CANCELLED;
  const wasApartada  = prevStatus === DELIVERY_STATUS.APARTADA;

  if (isCancelling) {
    await cancelSale("sale", saleId, note);
    return;
  }

  const { error } = await supabase
    .from("sales")
    .update({ delivery_status, tracking_number, note })
    .eq("id", saleId);
  if (error) throw new Error(error.message);

  if (!variantId) return;

  if (delivery_status === DELIVERY_STATUS.APARTADA) {
    const { error: reserveErr } = await supabase
      .from("product_variants")
      .update({ is_reserved: true })
      .eq("id", variantId);
    if (reserveErr) throw new Error(reserveErr.message);
  } else if (wasApartada) {
    const { error: clearErr } = await supabase
      .from("product_variants")
      .update({ is_reserved: false })
      .eq("id", variantId);
    if (clearErr) throw new Error(clearErr.message);
  }
}

/** Corrige nombre, teléfono o dirección de una venta ya registrada (no toca montos). */
export async function updateSaleContact(
  saleId: string,
  patch: {
    guest_name: string | null; guest_phone: string | null;
    province: string | null; canton: string | null; district: string | null; address_detail: string | null;
  }
): Promise<void> {
  const { error } = await supabase.from("sales").update(patch).eq("id", saleId);
  if (error) throw new Error(error.message);
}
