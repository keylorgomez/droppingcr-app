import { usePaged } from "../../lib/usePaged";
import ProductThumb from "../../components/ui/ProductThumb";
import ShowMore from "../../components/ui/ShowMore";
import { useState, useMemo, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Search, X, Package,
  Truck, MapPin, ChevronRight, ArrowLeft, Plus, Printer, PackageCheck, Send,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import Header from "../../components/ui/Header";
import {
  getAllSales,
  SHIPPING_OPTIONS,
  deliveryStatusMeta,
  updateSaleAdmin,
  type AdminSale,
  type DeliveryStatus,
} from "../../services/salesService";
import {
  getAllOrders,
  updateOrderAdmin,
  type AdminOrder,
} from "../../services/ordersService";
import CopyButton from "../../components/ui/CopyButton";
import WhatsAppIcon from "../../components/ui/WhatsAppIcon";
import { useToast } from "../../components/ui/Toast";
import { phoneForCopy } from "../../lib/clipboard";
import { preloadLabelPdf, printLabel, printLabels } from "../../lib/printLabel";
import { labelForOrder, labelForSale, shippedWhatsAppUrl } from "../../lib/orderShipping";
import { decodeCartLink, CART_LINK_PARAM, type CartLink } from "../../lib/cartLink";
import { cn } from "../../lib/utils";
import { formatDate, normalizeText, displayPhone } from "../../lib/formatters";
import { QUERY_KEYS } from "../../constants/queryKeys";
import { DELIVERY_STATUS } from "../../constants/domain";
import SaleDetailModal  from "../../components/orders/SaleDetailModal";
import OrderDetailModal from "../../components/orders/OrderDetailModal";
import NewOrderModal    from "../../components/orders/NewOrderModal";
import ExternalSaleDetailModal from "../../components/orders/ExternalSaleDetailModal";
import { getExternalSalesLog, type ExternalSale } from "../../services/externalSalesService";

// ── Helpers ────────────────────────────────────────────────────────────────

function shippingLabel(method: string) {
  return SHIPPING_OPTIONS.find((shippingOption) => shippingOption.value === method)?.label ?? method;
}

// ── Tab config ─────────────────────────────────────────────────────────────

const TABS = [
  { id: "all",       label: "Todos",      statuses: null                                      },
  // "Por enviar" y no "Pendientes": junta Validando, Confirmado y Apartado, y
  // con el nombre viejo la pestaña no coincidía con la etiqueta del pedido.
  { id: "pending",   label: "Por enviar", statuses: ["validating", "confirmed", "apartada"]   },
  { id: "shipped",   label: "Enviados",   statuses: ["shipped"]                               },
  { id: "delivered", label: "Entregados", statuses: ["delivered"]                             },
  { id: "cancelled", label: "Cancelados", statuses: ["cancelled"]                             },
] as const;

type TabId = typeof TABS[number]["id"];

// ── Unified list item ──────────────────────────────────────────────────────

type UnifiedItem =
  | { kind: "sale";     data: AdminSale;    sold_at: string }
  | { kind: "order";    data: AdminOrder;   sold_at: string }
  | { kind: "external"; data: ExternalSale; sold_at: string };

/** Las externas y los encargos no tienen envío: ya se entregaron, salvo que se cancelen. */
function deliveryOf(item: UnifiedItem): string {
  if (item.kind === "external") return item.data.status === "cancelled" ? "cancelled" : "delivered";
  return item.data.delivery_status;
}

// ── External row (ventas externas y encargos entregados) ──────────────────

function ExternalRow({ sale, onClick }: { sale: ExternalSale; onClick: () => void }) {
  const statusMeta = deliveryStatusMeta(sale.status === "cancelled" ? "cancelled" : "delivered");
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileHover={{ backgroundColor: "#fafafa" }}
      className="w-full flex items-center gap-3 px-4 py-3.5 border-b border-ink-50
                 text-left transition-colors last:border-b-0"
    >
      <ProductThumb name={sale.product_name} size="sm" className="w-12 h-12 rounded-xl shrink-0" />

      <div className="flex-1 min-w-0">
        <p className="font-semibold text-sm italic text-brand-primary truncate">
          {sale.product_name}
        </p>
        <p className="text-xs text-ink-400 truncate mt-0.5">
          {sale.guest_name ?? "Cliente sin nombre"}
        </p>
        {sale.guest_phone && (
          <p className="flex items-center gap-0.5 text-[11px] text-ink-400 truncate">
            {displayPhone(sale.guest_phone)}
            <CopyButton text={phoneForCopy(sale.guest_phone)} label="Copiar teléfono" toastText="Teléfono copiado" size={12} className="w-6 h-6" />
          </p>
        )}
        <span className="inline-block mt-1 text-[10px] font-semibold rounded-full px-2 py-0.5 bg-purple-50 text-purple-600">
          {sale.from_special_order ? "Encargo" : "Externa"}
        </span>
      </div>

      <div className="flex flex-col items-end gap-1.5 shrink-0">
        <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5
                          rounded-full ${statusMeta.bgCls}`}>
          {statusMeta.label}
        </span>
        <span className="text-xs font-semibold text-brand-dark">
          ₡{sale.sale_price.toLocaleString("en-US")}
        </span>
        <span className="text-[10px] text-ink-300">
          {formatDate(sale.sold_at)}
        </span>
      </div>

      <ChevronRight size={14} className="text-ink-200 shrink-0" />
    </motion.button>
  );
}

// ── Sale Row (single-product sales) ───────────────────────────────────────

function SaleRow({ sale, onClick }: { sale: AdminSale; onClick: () => void }) {
  const statusMeta  = deliveryStatusMeta(sale.delivery_status);
  const total       = sale.sale_price + sale.shipping_cost;
  const isPersonal  = sale.shipping_method === "personal_grecia";

  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileHover={{ backgroundColor: "#fafafa" }}
      className="w-full flex items-center gap-3 px-4 py-3.5 border-b border-ink-50
                 text-left transition-colors last:border-b-0"
    >
      <ProductThumb src={sale.image_url} name={sale.product_name} size="sm"
                    className="w-12 h-12 rounded-xl border border-ink-100 shrink-0" />

      <div className="flex-1 min-w-0">
        <p className="font-semibold text-sm italic text-brand-primary truncate">
          {sale.product_name}
        </p>
        <p className="text-xs text-ink-400 truncate mt-0.5">
          {sale.guest_name ?? "Cliente sin nombre"}
        </p>
        {sale.guest_phone && (
          <p className="flex items-center gap-0.5 text-[11px] text-ink-400 truncate">
            {displayPhone(sale.guest_phone)}
            <CopyButton text={phoneForCopy(sale.guest_phone)} label="Copiar teléfono" toastText="Teléfono copiado" size={12} className="w-6 h-6" />
          </p>
        )}
        <div className="flex items-center gap-1.5 mt-0.5">
          {isPersonal
            ? <MapPin size={10} className="text-ink-300 shrink-0" />
            : <Truck  size={10} className="text-ink-300 shrink-0" />
          }
          <span className="text-[10px] text-ink-300 truncate">
            {shippingLabel(sale.shipping_method)}
          </span>
        </div>
      </div>

      <div className="flex flex-col items-end gap-1.5 shrink-0">
        <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5
                          rounded-full ${statusMeta.bgCls}`}>
          {statusMeta.label}
        </span>
        <span className="text-xs font-semibold text-brand-dark">
          ₡{total.toLocaleString("en-US")}
        </span>
        <span className="text-[10px] text-ink-300">
          {formatDate(sale.sold_at)}
        </span>
      </div>

      <ChevronRight size={14} className="text-ink-200 shrink-0" />
    </motion.button>
  );
}

// ── Order Row (multi-item orders) ──────────────────────────────────────────

function OrderRow({ order, onClick }: { order: AdminOrder; onClick: () => void }) {
  const statusMeta  = deliveryStatusMeta(order.delivery_status);
  const isPersonal  = order.shipping_method === "personal_grecia";
  const isMulti     = order.items.length > 1;
  const firstItem   = order.items[0];
  const label       = isMulti
    ? `${order.items.length} productos`
    : (firstItem?.product_name ?? "—");

  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileHover={{ backgroundColor: "#fafafa" }}
      className="w-full flex items-center gap-3 px-4 py-3.5 border-b border-ink-50
                 text-left transition-colors last:border-b-0"
    >
      {isMulti ? (
        <div className="grid grid-cols-2 gap-0.5 w-12 h-12 shrink-0">
          {order.items.slice(0, 4).map((item, index) => (
            <ProductThumb key={index} src={item.image_url} name={item.product_name} size="xs"
                          className="rounded-md border border-ink-100" />
          ))}
        </div>
      ) : (
        <ProductThumb src={firstItem?.image_url} name={label} size="sm"
                      className="w-12 h-12 rounded-xl border border-ink-100 shrink-0" />
      )}

      <div className="flex-1 min-w-0">
        {isMulti ? (
          <div className="flex flex-col gap-0.5 mb-0.5">
            {order.items.map((item, index) => (
              <p key={index} className="font-semibold text-xs italic text-brand-primary truncate leading-snug">
                {item.product_name}
                <span className="font-normal text-ink-400 not-italic ml-1">{item.variant_size}</span>
                {item.quantity > 1 && (
                  <span className="font-normal text-ink-300 not-italic ml-1">×{item.quantity}</span>
                )}
              </p>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 mb-0.5">
            <p className="font-semibold text-sm italic text-brand-primary truncate">
              {label}
            </p>
          </div>
        )}
        <p className="text-xs text-ink-400 truncate">
          {order.guest_name ?? "Cliente sin nombre"}
        </p>
        {order.guest_phone && (
          <p className="flex items-center gap-0.5 text-[11px] text-ink-400 truncate">
            {displayPhone(order.guest_phone)}
            <CopyButton text={phoneForCopy(order.guest_phone)} label="Copiar teléfono" toastText="Teléfono copiado" size={12} className="w-6 h-6" />
          </p>
        )}
        <div className="flex items-center gap-1.5 mt-0.5">
          {isPersonal
            ? <MapPin size={10} className="text-ink-300 shrink-0" />
            : <Truck  size={10} className="text-ink-300 shrink-0" />
          }
          <span className="text-[10px] text-ink-300 truncate">
            {shippingLabel(order.shipping_method)}
          </span>
        </div>
      </div>

      <div className="flex flex-col items-end gap-1.5 shrink-0">
        <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5
                          rounded-full ${statusMeta.bgCls}`}>
          {statusMeta.label}
        </span>
        <span className="text-xs font-semibold text-brand-dark">
          ₡{order.order_total.toLocaleString("en-US")}
        </span>
        <span className="text-[10px] text-ink-300">
          {formatDate(order.sold_at)}
        </span>
      </div>

      <ChevronRight size={14} className="text-ink-200 shrink-0" />
    </motion.button>
  );
}

// ── Acciones rápidas de la fila ───────────────────────────────────────────

const PENDING_STATUSES: string[] = [DELIVERY_STATUS.VALIDATING, DELIVERY_STATUS.CONFIRMED, DELIVERY_STATUS.APARTADA];

function QuickActions({
  item, busy, onSetStatus, onOpen,
}: {
  item: Extract<UnifiedItem, { kind: "sale" | "order" }>;
  busy: boolean;
  onSetStatus: (next: DeliveryStatus) => void;
  onOpen: () => void;
}) {
  const { data } = item;
  const status     = data.delivery_status;
  const isPersonal = data.shipping_method === "personal_grecia";
  const isCorreos  = data.shipping_method.startsWith("correos");
  const pending    = PENDING_STATUSES.includes(status);
  const shipped    = status === DELIVERY_STATUS.SHIPPED;
  if (!pending && !shipped) return null;

  const btn = "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-btn border border-ink-200 text-[12px] text-ink-700 " +
              "hover:border-ink-900 hover:text-ink-900 transition-colors disabled:opacity-50";
  const waUrl = shipped ? shippedWhatsAppUrl(data.guest_phone, data.tracking_number) : null;

  const needsTracking = isCorreos && !data.tracking_number?.trim();
  // Enviar y avisar en un toque: al marcarlo sale de "Por enviar", y avisar
  // después obligaba a ir a buscarlo a otra pestaña.
  const shipAndNotifyUrl = pending && !isPersonal && !needsTracking
    ? shippedWhatsAppUrl(data.guest_phone, data.tracking_number)
    : null;

  function handleShip() {
    // Correos exige número de guía: eso se escribe en el detalle.
    if (needsTracking) { onOpen(); return; }
    onSetStatus(DELIVERY_STATUS.SHIPPED);
  }

  return (
    <div className="flex flex-wrap gap-1.5 px-4 pb-3 -mt-1 pl-[76px]">
      {pending && !isPersonal && (
        <button type="button" className={btn} onClick={() => printLabel(item.kind === "order" ? labelForOrder(item.data) : labelForSale(item.data))}>
          <Printer size={13} strokeWidth={2} /> Guía
        </button>
      )}
      {shipAndNotifyUrl && (
        <a
          href={shipAndNotifyUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => { if (!busy) onSetStatus(DELIVERY_STATUS.SHIPPED); }}
          className={btn}
        >
          <WhatsAppIcon size={13} /> Enviado + avisar
        </a>
      )}
      {pending && (
        <button type="button" disabled={busy} className={btn} onClick={isPersonal ? () => onSetStatus(DELIVERY_STATUS.DELIVERED) : handleShip}>
          {isPersonal
            ? <><PackageCheck size={13} strokeWidth={2} /> Entregado</>
            : <><Send size={13} strokeWidth={2} /> {needsTracking ? "Enviar (falta guía)" : shipAndNotifyUrl ? "Solo enviado" : "Marcar enviado"}</>}
        </button>
      )}
      {shipped && waUrl && (
        <a href={waUrl} target="_blank" rel="noopener noreferrer" className={btn}>
          <WhatsAppIcon size={13} /> Avisar envío
        </a>
      )}
      {shipped && (
        <button type="button" disabled={busy} className={btn} onClick={() => onSetStatus(DELIVERY_STATUS.DELIVERED)}>
          <PackageCheck size={13} strokeWidth={2} /> Entregado
        </button>
      )}
    </div>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────

export default function OrdersPage() {
  const navigate       = useNavigate();
  const [searchParams] = useSearchParams();

  // Abre en "Por enviar": es lo que se trabaja todos los días.
  const [activeTab,     setActiveTab]     = useState<TabId>("pending");
  const [search,        setSearch]        = useState("");
  const [selectedSale,  setSelectedSale]  = useState<AdminSale  | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<AdminOrder | null>(null);
  const [selectedExternal, setSelectedExternal] = useState<ExternalSale | null>(null);
  const [showNewModal,  setShowNewModal]  = useState(false);
  const [cartLink,      setCartLink]      = useState<CartLink | null>(null);
  const queryClient   = useQueryClient();
  const { showToast } = useToast();

  useEffect(() => { preloadLabelPdf(); }, []);

  const statusMutation = useMutation({
    mutationFn: ({ item, next }: { item: Extract<UnifiedItem, { kind: "sale" | "order" }>; next: DeliveryStatus }) =>
      item.kind === "order"
        ? updateOrderAdmin(item.data.id, next, item.data.tracking_number, item.data.note, item.data.delivery_status)
        : updateSaleAdmin(item.data.id, next, item.data.tracking_number, item.data.note, item.data.delivery_status, item.data.variant_id),
    onSuccess: (_data, { next }) => showToast(next === DELIVERY_STATUS.DELIVERED ? "Marcado como entregado" : "Marcado como enviado", "success"),
    onError:   (err) => showToast((err as Error).message, "error"),
    // Lo mismo que invalida el detalle: salir de "apartada" libera la pieza.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN_SALES });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN_ORDERS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PAYMENTS_LOG });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.GROUPED_DEBTS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.FINANCE });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PRODUCTS });
    },
  });


  // eslint-disable-next-line react-hooks/rules-of-hooks
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, []);

  // Auto-open NewOrderModal when navigated with ?draft=true (from EditProductPage)
  // eslint-disable-next-line react-hooks/rules-of-hooks
  useEffect(() => {
    if (searchParams.get("draft") === "true") {
      setShowNewModal(true);
      window.history.replaceState({}, "", "/admin/pedidos");
    }
    // Link que trae el WhatsApp del carrito: abre el pedido ya cargado.
    const code = searchParams.get(CART_LINK_PARAM);
    if (code) {
      const decoded = decodeCartLink(code);
      if (decoded) { setCartLink(decoded); setShowNewModal(true); }
      else showToast("El link del pedido no se pudo leer", "error");
      window.history.replaceState({}, "", "/admin/pedidos");
    }
  }, []);

  const { data: sales = [], isLoading: salesLoading, isError: salesError } = useQuery({
    queryKey: QUERY_KEYS.ADMIN_SALES,
    queryFn:  getAllSales,
  });

  const { data: orders = [], isLoading: ordersLoading, isError: ordersError } = useQuery({
    queryKey: QUERY_KEYS.ADMIN_ORDERS,
    queryFn:  getAllOrders,
  });

  const { data: externals = [], isLoading: externalsLoading, isError: externalsError } = useQuery({
    queryKey: QUERY_KEYS.EXTERNAL_SALES_LOG,
    queryFn:  getExternalSalesLog,
  });

  const isLoading = salesLoading || ordersLoading || externalsLoading;
  const isError   = salesError   || ordersError   || externalsError;

  const unified = useMemo((): UnifiedItem[] => {
    const saleItems: UnifiedItem[]  = sales.map((sale) => ({ kind: "sale"  as const, data: sale,  sold_at: sale.sold_at  }));
    const orderItems: UnifiedItem[] = orders.map((order) => ({ kind: "order" as const, data: order, sold_at: order.sold_at }));
    const externalItems: UnifiedItem[] = externals.map((sale) => ({ kind: "external" as const, data: sale, sold_at: sale.sold_at }));
    return [...saleItems, ...orderItems, ...externalItems].sort(
      (itemA, itemB) => new Date(itemB.sold_at).getTime() - new Date(itemA.sold_at).getTime()
    );
  }, [sales, orders, externals]);

  const byTab = useMemo(() => {
    const tab = TABS.find((tabOption) => tabOption.id === activeTab);
    // "Todos" son los vigentes: los cancelados tienen su propia pestaña.
    if (!tab?.statuses) return unified.filter((unifiedItem) => deliveryOf(unifiedItem) !== "cancelled");
    const activeStatuses = tab.statuses as readonly string[];
    return unified.filter((unifiedItem) =>
      activeStatuses.includes(deliveryOf(unifiedItem))
    );
  }, [unified, activeTab]);

  const filtered = useMemo(() => {
    const searchQuery  = normalizeText(search.trim());
    const phoneQuery   = searchQuery.replace(/\D/g, "");
    if (!searchQuery) return byTab;
    // Al buscar se mira todo lo vigente, no solo la pestaña: buscar a un
    // cliente para copiar su número no debe fallar porque ya se le entregó.
    const pool = activeTab === "cancelled"
      ? byTab
      : unified.filter((unifiedItem) => deliveryOf(unifiedItem) !== "cancelled");
    return pool.filter((unifiedItem) => {
      const { data } = unifiedItem;
      const productNames = unifiedItem.kind === "order"
        ? unifiedItem.data.items.map((item) => item.product_name)
        : [unifiedItem.data.product_name];
      const nameMatch  = normalizeText(data.guest_name ?? "").includes(searchQuery)
        || productNames.some((name) => normalizeText(name).includes(searchQuery));
      const phoneMatch = phoneQuery.length > 0 &&
        (data.guest_phone ?? "").replace(/\D/g, "").includes(phoneQuery);
      return nameMatch || phoneMatch;
    });
  }, [byTab, unified, activeTab, search]);

  const counts = useMemo(() => ({
    all:       unified.filter((unifiedItem) => deliveryOf(unifiedItem) !== "cancelled").length,
    cancelled: unified.filter((unifiedItem) => deliveryOf(unifiedItem) === "cancelled").length,
    pending:   unified.filter((unifiedItem) =>
      ["validating", "confirmed", "apartada"].includes(deliveryOf(unifiedItem))
    ).length,
    shipped:   unified.filter((unifiedItem) => deliveryOf(unifiedItem) === "shipped").length,
    delivered: unified.filter((unifiedItem) => deliveryOf(unifiedItem) === "delivered").length,
  }), [unified]);

  const tabCount = (id: TabId) =>
    id === "all"       ? counts.all :
    id === "pending"   ? counts.pending :
    id === "shipped"   ? counts.shipped :
    id === "delivered" ? counts.delivered :
    id === "cancelled" ? counts.cancelled : 0;


  // Guías del día: todo lo que está por enviar por mensajero o Correos.
  const toShip = useMemo(
    () => filtered.filter((item): item is Extract<UnifiedItem, { kind: "sale" | "order" }> =>
      item.kind !== "external" &&
      PENDING_STATUSES.includes(item.data.delivery_status) &&
      item.data.shipping_method !== "personal_grecia"
    ),
    [filtered]
  );

  // Se dibujan de a 20: con cientos de filas el celular se trababa.
  const paged = usePaged(filtered, filtered);
  return (
    <>
      <Header />
      <main className="max-w-3xl mx-auto px-4 pt-8 pb-16">

        {/* Back + title */}
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <button
              onClick={() => navigate("/")}
              className="flex items-center gap-1.5 text-sm text-ink-400
                         hover:text-brand-primary transition-colors mb-3"
            >
              <ArrowLeft size={15} strokeWidth={2} />
              Volver al catálogo
            </button>
            <h1 className="font-semibold text-brand-primary text-2xl">
              Gestión de pedidos
            </h1>
            {!isLoading && (
              <p className="text-xs text-ink-400 mt-1">
                {counts.all} {counts.all === 1 ? "pedido" : "pedidos"} en total
                {counts.cancelled > 0 && ` · ${counts.cancelled} ${counts.cancelled === 1 ? "cancelado" : "cancelados"}`}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="mt-8 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-primary text-white
                       text-sm font-medium hover:bg-[#2e2e2e] transition-colors shrink-0"
          >
            <Plus size={15} strokeWidth={2.5} />
            Nueva venta
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 bg-ink-100 p-1 rounded-xl mb-4 overflow-x-auto scrollbar-none">
          {TABS.map((tab) => {
            const count = tabCount(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium",
                  "whitespace-nowrap transition-all shrink-0",
                  activeTab === tab.id
                    ? "bg-white text-brand-primary shadow-sm"
                    : "text-ink-500 hover:text-ink-700"
                )}
              >
                {tab.label}
                {count > 0 && (
                  <span className={cn(
                    "inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-bold",
                    activeTab === tab.id
                      ? "bg-brand-primary text-white"
                      : "bg-ink-300 text-white"
                  )}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Search */}
        <div className="relative mb-4">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-300 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por cliente, WhatsApp o producto…"
            className="w-full rounded-xl border border-ink-200 pl-9 pr-9 py-2.5 text-sm
                       text-brand-dark placeholder:text-ink-300 outline-none
                       focus:border-brand-primary focus:ring-1 focus:ring-brand-primary/20
                       transition bg-white"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-300 hover:text-ink-500"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {activeTab === "pending" && !search && toShip.length > 1 && (
          <button
            type="button"
            onClick={() => printLabels(toShip.map((item) => item.kind === "order" ? labelForOrder(item.data) : labelForSale(item.data)))}
            className="w-full mb-4 flex items-center justify-center gap-2 h-11 rounded-btn border border-ink-900 text-[13px] font-medium text-ink-900 hover:bg-ink-900 hover:text-bone transition-colors"
          >
            <Printer size={15} strokeWidth={2} />
            Imprimir las {toShip.length} guías de envío
          </button>
        )}

        {/* Error */}
        {isError && (
          <p className="text-center text-sm text-red-400 py-10">
            No se pudieron cargar los pedidos. Intenta de nuevo.
          </p>
        )}

        {/* Skeleton */}
        {isLoading && (
          <div className="bg-white rounded-2xl border border-ink-100 shadow-sm overflow-hidden">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="flex gap-3 px-4 py-3.5 border-b border-ink-50 last:border-b-0 animate-pulse">
                <div className="w-12 h-12 rounded-xl bg-ink-100 shrink-0" />
                <div className="flex-1 flex flex-col gap-2 justify-center">
                  <div className="h-3 bg-ink-100 rounded w-3/4" />
                  <div className="h-3 bg-ink-100 rounded w-1/2" />
                </div>
                <div className="flex flex-col gap-2 items-end">
                  <div className="h-4 bg-ink-100 rounded w-16" />
                  <div className="h-3 bg-ink-100 rounded w-12" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Empty */}
        {!isLoading && !isError && filtered.length === 0 && (
          <div className="flex flex-col items-center gap-3 py-20 text-ink-300">
            <Package size={40} strokeWidth={1.2} />
            <p className="text-sm text-ink-400">
              {search ? "No hay pedidos con ese criterio." : "No hay pedidos en este estado."}
            </p>
          </div>
        )}

        {/* List */}
        {!isLoading && filtered.length > 0 && (
          <div className="bg-white rounded-2xl border border-ink-100 shadow-sm overflow-hidden">
            {paged.visible.map((unifiedItem) =>
              unifiedItem.kind === "sale" ? (
                <div key={`sale-${unifiedItem.data.id}`} className="border-b border-ink-50 last:border-b-0 [&>button]:border-b-0">
                  <SaleRow sale={unifiedItem.data} onClick={() => setSelectedSale(unifiedItem.data)} />
                  <QuickActions
                    item={unifiedItem}
                    busy={statusMutation.isPending}
                    onSetStatus={(next) => statusMutation.mutate({ item: unifiedItem, next })}
                    onOpen={() => setSelectedSale(unifiedItem.data)}
                  />
                </div>
              ) : unifiedItem.kind === "order" ? (
                <div key={`order-${unifiedItem.data.id}`} className="border-b border-ink-50 last:border-b-0 [&>button]:border-b-0">
                  <OrderRow order={unifiedItem.data} onClick={() => setSelectedOrder(unifiedItem.data)} />
                  <QuickActions
                    item={unifiedItem}
                    busy={statusMutation.isPending}
                    onSetStatus={(next) => statusMutation.mutate({ item: unifiedItem, next })}
                    onOpen={() => setSelectedOrder(unifiedItem.data)}
                  />
                </div>
              ) : (
                <ExternalRow
                  key={`ext-${unifiedItem.data.id}`}
                  sale={unifiedItem.data}
                  onClick={() => setSelectedExternal(unifiedItem.data)}
                />
              )
            )}
            <ShowMore remaining={paged.remaining} pageSize={paged.pageSize} onClick={paged.showMore} />
          </div>
        )}
      </main>

      {/* Modals */}
      <AnimatePresence>
        {selectedSale && (
          <SaleDetailModal
            key={`sale-modal-${selectedSale.id}`}
            sale={selectedSale}
            onClose={() => setSelectedSale(null)}
          />
        )}
        {selectedOrder && (
          <OrderDetailModal
            key={`order-modal-${selectedOrder.id}`}
            order={selectedOrder}
            onClose={() => setSelectedOrder(null)}
          />
        )}
        {selectedExternal && (
          <ExternalSaleDetailModal
            key={`ext-modal-${selectedExternal.id}`}
            sale={selectedExternal}
            onClose={() => setSelectedExternal(null)}
          />
        )}
        {showNewModal && (
          <NewOrderModal
            key="new-order-modal"
            initialCart={cartLink ?? undefined}
            onClose={() => { setShowNewModal(false); setCartLink(null); }}
          />
        )}
      </AnimatePresence>
    </>
  );
}
