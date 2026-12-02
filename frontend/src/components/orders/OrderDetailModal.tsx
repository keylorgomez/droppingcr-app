import { useEffect, useState } from "react";
import ProductThumb from "../ui/ProductThumb";
import MoneyInput from "../ui/MoneyInput";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { X, Check, Loader2, MessageCircle, Plus, Trash2, Printer } from "lucide-react";
import { motion } from "motion/react";
import { useToast } from "../ui/Toast";
import {
  DELIVERY_STATUSES,
  getPaymentsForOrder,
  deletePayment,
  type DeliveryStatus,
  type Payment,
} from "../../services/salesService";
import {
  updateOrderAdmin,
  addOrderPayment,
  type AdminOrder,
} from "../../services/ordersService";
import { QUERY_KEYS } from "../../constants/queryKeys";
import { preloadLabelPdf, printLabel } from "../../lib/printLabel";
import CancelSaleDialog from "./CancelSaleDialog";
import DeliveryCard from "./DeliveryCard";
import { updateOrderContact } from "../../services/ordersService";
import type { DeliveryContactPatch } from "../../services/ordersService";
import { cn } from "../../lib/utils";
import { formatDate, formatTime, displayPhone, formatPhone } from "../../lib/formatters";

const inputCls =
  "w-full rounded-xl border border-ink-200 px-4 py-2.5 text-sm text-brand-dark " +
  "placeholder:text-ink-300 outline-none focus:border-brand-primary " +
  "focus:ring-1 focus:ring-brand-primary/20 transition";

interface OrderDetailModalProps {
  order:   AdminOrder;
  onClose: () => void;
}

// ── Payment history row ────────────────────────────────────────────────────

function PaymentHistoryRow({
  payment,
  confirmingId,
  onDelete,
  onConfirm,
  onCancel,
  isDeleting,
  readOnly = false,
}: {
  payment:      Payment;
  confirmingId: string | null;
  onDelete:     (id: string) => void;
  onConfirm:    () => void;
  onCancel:     () => void;
  isDeleting:   boolean;
  readOnly?:    boolean;
}) {
  const isConfirming = confirmingId === payment.id;
  return (
    <div className={cn(
      "flex items-center gap-2 px-3 py-2 rounded-xl transition-colors",
      isConfirming ? "bg-red-50 border border-red-200" : "bg-ink-50"
    )}>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-brand-dark">
          ₡{payment.amount.toLocaleString("en-US")}
        </p>
        <p className="text-[10px] text-ink-400 truncate">
          {formatDate(payment.paid_at)} {formatTime(payment.paid_at)}
          {payment.note && <span className="ml-1 text-ink-300">· {payment.note}</span>}
        </p>
      </div>
      {isConfirming ? (
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] text-red-500">¿Eliminar?</span>
          <button
            onClick={onConfirm}
            disabled={isDeleting}
            className="text-[10px] font-bold px-2 py-1 rounded-lg
                       bg-red-500 text-white hover:bg-red-600 transition-colors disabled:opacity-60"
          >
            {isDeleting ? <Loader2 size={10} className="animate-spin" /> : "Sí"}
          </button>
          <button
            onClick={onCancel}
            className="text-[10px] px-2 py-1 rounded-lg border border-ink-200
                       text-ink-500 hover:bg-ink-100 transition-colors"
          >
            No
          </button>
        </div>
      ) : readOnly ? null : (
        <button
          onClick={() => onDelete(payment.id)}
          className="p-1.5 rounded-lg text-ink-300 hover:text-red-400 hover:bg-red-50
                     transition-colors shrink-0"
          title="Eliminar este pago"
        >
          <Trash2 size={13} strokeWidth={2} />
        </button>
      )}
    </div>
  );
}

// ── Component ──────────────────────────────────────────────────────────────

export default function OrderDetailModal({ order, onClose }: OrderDetailModalProps) {
  const { showToast } = useToast();
  const queryClient   = useQueryClient();

  const [deliveryStatus, setDeliveryStatus] = useState<DeliveryStatus>(
    order.delivery_status as DeliveryStatus
  );
  const [trackingNumber, setTrackingNumber] = useState(order.tracking_number ?? "");
  const [note,           setNote]           = useState(order.note ?? "");
  const [trackingError,  setTrackingError]  = useState("");
  const [showAbono,      setShowAbono]      = useState(false);
  const [abonoAmount,    setAbonoAmount]    = useState("");
  const [confirmingId,   setConfirmingId]   = useState<string | null>(null);

  // Live payments query — drives the payment summary
  const { data: payments = [] } = useQuery({
    queryKey: QUERY_KEYS.ORDER_PAYMENTS(order.id),
    queryFn:  () => getPaymentsForOrder(order.id),
    staleTime: 0,
  });
  const totalPaid = payments.reduce((s, p) => s + p.amount, 0);
  const remaining = Math.max(0, order.order_total - totalPaid);

  const isShipped = deliveryStatus === "shipped";
  const isCorreos = order.shipping_method.startsWith("correos");

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ORDER_PAYMENTS(order.id) });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN_ORDERS });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PAYMENTS_LOG });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.GROUPED_DEBTS });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.FINANCE });
  }

  const saveMutation = useMutation({
    mutationFn: () => updateOrderAdmin(
      order.id,
      deliveryStatus,
      trackingNumber.trim() || null,
      note.trim() || null,
      order.delivery_status,
    ),
    onSuccess: () => {
      showToast("Pedido actualizado correctamente.", "success");
      invalidateAll();
      onClose();
    },
    onError: (err: Error) => showToast(err.message, "error"),
  });

  const abonoMutation = useMutation({
    mutationFn: () => addOrderPayment(
      order.id,
      Number(abonoAmount),
      "Abono",
    ),
    onSuccess: () => {
      showToast("Abono registrado.", "success");
      invalidateAll();
      setShowAbono(false);
      setAbonoAmount("");
    },
    onError: (err: Error) => showToast(err.message, "error"),
  });

  const deleteMutation = useMutation({
    mutationFn: (paymentId: string) =>
      deletePayment(paymentId),
    onSuccess: () => {
      showToast("Pago eliminado.", "success");
      invalidateAll();
      setConfirmingId(null);
    },
    onError: (err: Error) => showToast(err.message, "error"),
  });

  const [showCancel, setShowCancel] = useState(false);
  // Cancelada = deshecha: no se reactiva, no recibe abonos y sus pagos no se
  // borran (la devolución ya se registró contra ellos).
  const locked = order.delivery_status === "cancelled";

  // Datos de entrega vigentes: si se corrigen aquí, la guía y el WhatsApp
  // usan los nuevos sin esperar a que se recargue la lista.
  const [contact, setContact] = useState<DeliveryContactPatch>({
    guest_name:     order.guest_name,
    guest_phone:    order.guest_phone,
    province:       order.province,
    canton:         order.canton,
    district:       order.district,
    address_detail: order.address_detail,
  });

  async function saveContact(patch: DeliveryContactPatch) {
    await updateOrderContact(order.id, patch);
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN_ORDERS });
  }

  function handleSave() {
    // Cancelar no es un cambio de estado más: deshace la venta. Se confirma aparte.
    if (deliveryStatus === "cancelled" && order.delivery_status !== "cancelled") {
      setShowCancel(true);
      return;
    }
    if (isShipped && isCorreos && !trackingNumber.trim()) {
      setTrackingError("El número de guía es requerido cuando el envío es por Correos CR.");
      return;
    }
    setTrackingError("");
    saveMutation.mutate();
  }

  useEffect(() => { preloadLabelPdf(); }, []);

  function handlePrintLabel() {
    printLabel({
      recipientName:  contact.guest_name  ?? undefined,
      recipientPhone: contact.guest_phone ?? undefined,
      shippingMethod: order.shipping_method,
      products: order.items.map((item) => ({
        name: item.product_name,
        size: item.variant_size,
        qty:  item.quantity,
      })),
      trackingNumber: trackingNumber.trim() || undefined,
      province:       contact.province ?? undefined,
      canton:         contact.canton   ?? undefined,
      district:       contact.district ?? undefined,
      detail:         contact.address_detail ?? undefined,
      cashOnDelivery: remaining,
      date: formatDate(order.sold_at),
    });
  }

  function handleAbono() {
    const amount = Number(abonoAmount);
    if (!amount || amount <= 0) {
      showToast("Ingresá un monto válido.", "error");
      return;
    }
    abonoMutation.mutate();
  }

  const waMessage = trackingNumber.trim()
    ? `¡Buenas! Te saluda Dropping CR 👋\n\nTu pedido ya va en camino 📦\n\nEl número de guía de Correos CR es: *${trackingNumber.trim()}*\n\nPodés rastrearlo en https://rastrea.correos.go.cr o en tu perfil de nuestra página. ¡Cualquier duda estamos aquí!`
    : `¡Buenas! Te saluda Dropping CR 👋\n\nTu pedido ya va en camino 🚚\n\nEn breve recibirás más información sobre la entrega. ¡Cualquier duda estamos aquí!`;

  // formatPhone antepone el 506: con solo 8 dígitos wa.me abría un número inexistente.
  const waNumber = formatPhone(contact.guest_phone);
  const hasPhone = !!contact.guest_phone;
  const waUrl = waNumber
    ? `https://wa.me/${waNumber}?text=${encodeURIComponent(waMessage)}`
    : null;

  return (
    <motion.div
      key="backdrop-order"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/40 z-40 backdrop-blur-sm
                 flex items-center justify-center px-4"
      onClick={onClose}
    >
      <motion.div
        key="modal-order"
        initial={{ opacity: 0, scale: 0.97, y: 16 }}
        animate={{ opacity: 1, scale: 1,    y: 0  }}
        exit={{ opacity: 0,    scale: 0.97, y: 8  }}
        transition={{ type: "spring", stiffness: 340, damping: 30 }}
        className="w-full max-w-md bg-white rounded-2xl shadow-xl flex flex-col
                   max-h-[92vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start gap-3 px-5 pt-5 pb-4 border-b border-ink-100">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-semibold text-sm italic text-brand-primary leading-snug">
                {order.guest_name ?? "Cliente sin nombre"}
              </p>
              {order.items.length > 1 && (
                <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5
                                 rounded-full bg-indigo-100 text-indigo-600">
                  MULTI
                </span>
              )}
            </div>
            {order.guest_phone && (
              <p className="text-xs text-ink-400 mt-0.5">
                {displayPhone(order.guest_phone)}
              </p>
            )}
            <p className="text-xs text-ink-300 mt-0.5">
              {formatDate(order.sold_at)}
            </p>
          </div>
          <button onClick={onClose} className="text-ink-300 hover:text-ink-500 transition-colors shrink-0 mt-0.5">
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex flex-col gap-4 px-5 py-5">

          {/* Items list */}
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-medium text-ink-500 uppercase tracking-wider">
              Productos ({order.items.length})
            </p>
            <div className="rounded-xl border border-ink-100 overflow-hidden divide-y divide-ink-50">
              {order.items.map((item) => (
                <div key={item.id} className="flex items-center gap-3 px-3 py-2.5">
                  <ProductThumb src={item.image_url} name={item.product_name} size="xs"
                                className="w-8 h-8 rounded-lg border border-ink-100 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-brand-dark truncate">
                      {item.product_name}
                    </p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[10px] bg-ink-100 text-ink-500 px-1.5 py-0.5 rounded-md font-medium">
                        {item.variant_size}
                      </span>
                      <span className="text-[10px] text-ink-400">
                        x{item.quantity}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs font-semibold text-brand-dark shrink-0">
                    ₡{(item.sale_price * item.quantity).toLocaleString("en-US")}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <DeliveryCard
            contact={{ ...contact, shipping_method: order.shipping_method }}
            locked={locked}
            onSave={saveContact}
            onSaved={setContact}
          />

          {/* Payment summary */}
          <div className="rounded-xl bg-ink-50 px-4 py-3 grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-[10px] text-ink-400 uppercase tracking-wider mb-0.5">Total</p>
              <p className="font-semibold text-sm text-brand-dark">
                ₡{order.order_total.toLocaleString("en-US")}
              </p>
              <p className="text-[10px] text-ink-300">
                +₡{order.shipping_cost.toLocaleString("en-US")} envío
              </p>
            </div>
            <div className="border-x border-ink-200">
              <p className="text-[10px] text-ink-400 uppercase tracking-wider mb-0.5">Abonado</p>
              <p className="font-semibold text-sm text-green-600">
                ₡{totalPaid.toLocaleString("en-US")}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-ink-400 uppercase tracking-wider mb-0.5">Saldo</p>
              <p className={cn(
                "font-semibold text-sm",
                locked ? "text-ink-400" : remaining > 0 ? "text-red-500" : "text-green-600"
              )}>
                {locked ? "Cancelada" : remaining > 0 ? `₡${remaining.toLocaleString("en-US")}` : "Pagado ✓"}
              </p>
            </div>
          </div>

          {/* Payment history */}
          {payments.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-medium text-ink-500 uppercase tracking-wider">
                Historial de pagos
              </p>
              <div className="flex flex-col gap-1.5">
                {payments.map((payment: Payment) => (
                  <PaymentHistoryRow
                    key={payment.id}
                    payment={payment}
                    confirmingId={confirmingId}
                    onDelete={(id) => setConfirmingId(id)}
                    onConfirm={() => deleteMutation.mutate(confirmingId!)}
                    onCancel={() => setConfirmingId(null)}
                    isDeleting={deleteMutation.isPending}
                    readOnly={locked}
                  />
                ))}
              </div>
              {!locked && <p className="text-[10px] text-ink-300 pl-1">
                Eliminar un pago lo quita de movimientos y deja la orden como pendiente si queda saldo.
              </p>}
            </div>
          )}

          {/* Abono panel */}
          {remaining > 0 && !locked && (
            <div>
              {!showAbono ? (
                <button
                  type="button"
                  onClick={() => setShowAbono(true)}
                  className="w-full py-2.5 rounded-xl border border-green-200 text-sm
                             text-green-600 hover:bg-green-50 transition-colors flex items-center justify-center gap-2"
                >
                  <Plus size={14} strokeWidth={2.5} />
                  Registrar abono
                </button>
              ) : (
                <div className="flex flex-col gap-2 p-3 rounded-xl border border-green-200 bg-green-50/40">
                  <p className="text-xs font-medium text-green-700">
                    Monto del abono (₡)
                  </p>
                  <div className="flex gap-2">
                    <MoneyInput
                      value={abonoAmount}
                      onChange={(raw) => setAbonoAmount(raw)}
                      placeholder="Ej: 5000"
                      className={cn(inputCls, "flex-1")}
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={handleAbono}
                      disabled={abonoMutation.isPending}
                      className="px-4 py-2.5 rounded-xl bg-green-600 text-white text-sm
                                 font-medium hover:bg-green-700 transition-colors disabled:opacity-60
                                 flex items-center gap-1.5 shrink-0"
                    >
                      {abonoMutation.isPending
                        ? <Loader2 size={14} className="animate-spin" />
                        : <Check size={14} strokeWidth={2.5} />
                      }
                      Guardar
                    </button>
                    <button
                      type="button"
                      onClick={() => { setShowAbono(false); setAbonoAmount(""); }}
                      className="p-2.5 rounded-xl border border-ink-200 text-ink-400 hover:text-ink-600
                                 transition-colors shrink-0"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Delivery status */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-ink-500 uppercase tracking-wider">
              Estado de entrega
            </label>
            {locked && (
              <p className="text-xs rounded-xl bg-red-50 text-red-600 px-3 py-2">
                Esta venta está cancelada: ya no cuenta en ventas ni ganancias y no se puede reactivar. Si se vuelve a vender, registrala como venta nueva.
              </p>
            )}
            {!locked && (
            <div className="grid grid-cols-1 gap-1.5">
              {DELIVERY_STATUSES.map((statusOption) => (
                <label
                  key={statusOption.value}
                  onClick={() => !locked && setDeliveryStatus(statusOption.value as DeliveryStatus)}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border px-3.5 py-2.5 cursor-pointer transition-all",
                    deliveryStatus === statusOption.value
                      ? "border-brand-primary bg-brand-primary/5"
                      : "border-ink-200 hover:border-ink-300"
                  )}
                >
                  <span className={cn(
                    "w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors",
                    deliveryStatus === statusOption.value ? "border-brand-primary" : "border-ink-300"
                  )}>
                    {deliveryStatus === statusOption.value && (
                      <span className="w-2 h-2 rounded-full bg-brand-primary" />
                    )}
                  </span>
                  <span className={cn(
                    "text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full",
                    statusOption.bgCls
                  )}>
                    {statusOption.label}
                  </span>
                </label>
              ))}
            </div>
            )}
          </div>

          {/* Tracking number */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-ink-500 uppercase tracking-wider">
              N.° de guía
              {isShipped && isCorreos
                ? <span className="ml-1 text-red-400 normal-case font-normal">(requerido)</span>
                : <span className="ml-1 text-ink-300 normal-case font-normal">(opcional)</span>
              }
            </label>
            <input
              type="text"
              value={trackingNumber}
              onChange={(e) => { setTrackingNumber(e.target.value); setTrackingError(""); }}
              placeholder="Ej: CR123456789CR"
              className={cn(inputCls, trackingError && "border-red-300 focus:border-red-400 focus:ring-red-100")}
            />
            {trackingError && (
              <span className="text-[11px] text-red-500">{trackingError}</span>
            )}
          </div>

          {/* Notes */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-ink-500 uppercase tracking-wider">
              Notas internas
              <span className="ml-1 text-ink-300 normal-case font-normal">(solo admin)</span>
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Observaciones del pedido…"
              className={cn(inputCls, "resize-none")}
            />
          </div>

          {/* Print label */}
          <button
            type="button"
            onClick={handlePrintLabel}
            className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl
                       border border-ink-200 text-sm text-ink-500
                       hover:border-brand-primary hover:text-brand-primary transition-colors"
          >
            <Printer size={15} strokeWidth={1.8} />
            Imprimir etiqueta 4"×6"
          </button>

          {/* WhatsApp notify */}
          {isShipped && hasPhone && waUrl && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full py-3 rounded-xl
                         bg-[#0a0a0a] text-white text-sm font-medium
                         hover:bg-[#2e2e2e] transition-colors"
            >
              <MessageCircle size={16} strokeWidth={2} />
              Notificar envío por WhatsApp
            </a>
          )}
        </div>

        {/* Footer */}
        <div className="flex gap-3 px-5 py-4 border-t border-ink-100">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-ink-200 text-sm
                       text-ink-500 hover:border-ink-300 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saveMutation.isPending || locked}
            className="flex-1 py-2.5 rounded-xl bg-brand-primary text-white text-sm
                       font-medium flex items-center justify-center gap-2
                       hover:bg-[#2e2e2e] transition-colors disabled:opacity-60"
          >
            {saveMutation.isPending
              ? <Loader2 size={14} className="animate-spin" />
              : <Check size={14} strokeWidth={2.5} />
            }
            Guardar
          </button>
        </div>
      </motion.div>
      {showCancel && (
        <CancelSaleDialog
          kind="order"
          id={order.id}
          label={`Pedido de ${order.items.length} ${order.items.length === 1 ? "producto" : "productos"}${order.guest_name ? ` · ${order.guest_name}` : ""}`}
          paid={totalPaid}
          owed={remaining}
          onClose={() => setShowCancel(false)}
          onDone={onClose}
        />
      )}
    </motion.div>
  );
}
