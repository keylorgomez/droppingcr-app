import { useState, useMemo, useEffect, useRef } from "react";
import ProductThumb from "../ui/ProductThumb";
import MoneyInput from "../ui/MoneyInput";
import StockAlert from "../ui/StockAlert";
import { isStockError } from "../../lib/stockErrors";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  X, Loader2, ShoppingBag,
  Search, Plus, Minus, ArrowLeft, ChevronRight,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { useToast } from "../ui/Toast";
import {
  DELIVERY_STATUSES,
  type DeliveryStatus,
} from "../../services/salesService";
import { ShippingFields } from "../shipping/ShippingFields";
import { useShippingForm } from "../shipping/useShippingForm";
import { recordManualOrder } from "../../services/ordersService";
import { lookupCustomerByPhone } from "../../services/customerService";
import { discountedPrice, cleanPhoneInput } from "../../lib/formatters";
import {
  getProductsWithVariants,
  type ProductWithVariants,
} from "../../services/productService";
import { cn } from "../../lib/utils";
import { QUERY_KEYS } from "../../constants/queryKeys";
import { getDefaultCarrier } from "../../config/shipping";
import type { CartLink } from "../../lib/cartLink";
import { useIsOwner } from "../../hooks/useIsOwner";

// ── Shared style ───────────────────────────────────────────────────────────

const inputCls =
  "w-full rounded-xl border border-ink-200 px-4 py-2.5 text-sm text-brand-dark " +
  "placeholder:text-ink-300 outline-none focus:border-brand-primary " +
  "focus:ring-1 focus:ring-brand-primary/20 transition";

function normalizeText(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

// ── Types ──────────────────────────────────────────────────────────────────

interface CartItem {
  tempId:       string;
  product_id:   string;
  product_name: string;
  variant_id:   string;
  variant_size: string;
  quantity:     number;
  sale_price:   number;
  image_url:    string;
  maxStock:     number;
  is_shoe:      boolean;
}

// ── Props ──────────────────────────────────────────────────────────────────

interface NewOrderModalProps {
  onClose: () => void;
  /** Carrito que llegó por el link del WhatsApp: precarga piezas y dirección. */
  initialCart?: CartLink;
}

// ── Component ──────────────────────────────────────────────────────────────

export default function NewOrderModal({ onClose, initialCart }: NewOrderModalProps) {
  const owner = useIsOwner();
  // Un id por intento de pedido; se renueva al registrar.
  const requestId = useRef(crypto.randomUUID());
  const { showToast } = useToast();
  const queryClient   = useQueryClient();

  // Customer info
  const [guestName,  setGuestName]  = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [customerFound, setCustomerFound] = useState(false);
  const autoFilledRef = useRef(false);

  // Load draft from sessionStorage (set by EditProductPage for add-more-products flow)
  useEffect(() => {
    const draftJson = sessionStorage.getItem("order_draft");
    if (draftJson) {
      try {
        const draft = JSON.parse(draftJson);
        if (draft.guest_name)  setGuestName(draft.guest_name);
        if (draft.guest_phone) setGuestPhone(cleanPhoneInput(draft.guest_phone));
      } catch {}
      sessionStorage.removeItem("order_draft");
    }
  }, []);

  // Auto-fill the name from a matching profile / past sale when the phone is complete.
  useEffect(() => {
    const digits = guestPhone.replace(/\D/g, "");
    if (digits.length !== 8) { setCustomerFound(false); return; }
    let cancelled = false;
    lookupCustomerByPhone(digits).then((name) => {
      if (cancelled) return;
      if (!name) { setCustomerFound(false); return; }
      setCustomerFound(true);
      // Only fill when the field is empty or was previously auto-filled — never
      // clobber a name the admin typed by hand.
      setGuestName((prev) => (prev.trim() === "" || autoFilledRef.current) ? name : prev);
      autoFilledRef.current = true;
    });
    return () => { cancelled = true; };
  }, [guestPhone]);

  // Cart state
  const [cartItems,     setCartItems]     = useState<CartItem[]>([]);
  const [showPicker,    setShowPicker]    = useState(false);
  const [pickerSearch,  setPickerSearch]  = useState("");
  const [pickerProduct, setPickerProduct] = useState<ProductWithVariants | null>(null);

  // Shipping
  const shipping = useShippingForm(cartItems.some((item) => item.is_shoe));
  const { shippingMethod, shippingCost } = shipping;
  const [shippingErrors, setShippingErrors] = useState<Record<string, string>>({});

  // Payment
  const [initialPayment, setInitialPayment] = useState("");
  const [payStatus,      setPayStatus]      = useState<"pending" | "completed">("pending");

  // Delivery
  const [deliveryStatus, setDeliveryStatus] = useState<DeliveryStatus>("validating");

  // Note
  const [note, setNote] = useState("");

  const { data: products = [], isLoading: productsLoading } = useQuery({
    queryKey: QUERY_KEYS.PRODUCTS_WITH_VARIANTS,
    queryFn:  getProductsWithVariants,
    staleTime: 0,
  });

  const filteredProducts = useMemo(() => {
    const searchQuery = normalizeText(pickerSearch.trim());
    if (!searchQuery) return products;
    return products.filter((product) => normalizeText(product.name).includes(searchQuery));
  }, [products, pickerSearch]);

  // Precarga del carrito web, una sola vez y cuando ya está el stock en vivo:
  // así lo que se vendió mientras tanto se avisa en vez de fallar al guardar.
  const cartAppliedRef = useRef(false);
  useEffect(() => {
    if (!initialCart || cartAppliedRef.current || productsLoading) return;
    cartAppliedRef.current = true;

    const missing: string[] = [];
    const loaded: CartItem[] = [];
    for (const { variantId, qty } of initialCart.items) {
      const product = products.find((p) => p.variants.some((v) => v.id === variantId));
      const variant = product?.variants.find((v) => v.id === variantId);
      if (!product || !variant) { missing.push("una pieza ya vendida u oculta"); continue; }
      const quantity = Math.min(qty, variant.stock);
      if (quantity < qty) missing.push(`${product.name} talla ${variant.size} (quedan ${variant.stock})`);
      loaded.push({
        tempId:       `${variantId}-${Date.now()}`,
        product_id:   product.id,
        product_name: product.name,
        variant_id:   variant.id,
        variant_size: variant.size,
        quantity,
        sale_price:   discountedPrice(product.price_sale, product.discount_percentage),
        image_url:    product.image_url,
        maxStock:     variant.stock,
        is_shoe:      product.is_shoe,
      });
    }
    setCartItems(loaded);

    const { province, canton, district, carrier, payment } = initialCart;
    if (province) {
      shipping.selectProvince(province);
      if (canton) {
        shipping.selectCanton(canton);
        if (canton !== "Grecia") shipping.setDeliveryType("envio");
        if (district) {
          shipping.selectDistrict(district);
          shipping.setCarrierChoice(carrier ?? getDefaultCarrier(canton, district));
        }
      }
    }
    if (payment) setNote(`Pago: ${payment} · pedido desde la web`);

    if (missing.length) showToast(`Revisá: ${missing.join(", ")}`, "error");
    else showToast("Pedido cargado desde el carrito. Falta nombre y WhatsApp.", "success");
  }, [initialCart, products, productsLoading, shipping, showToast]);

  const itemsTotal = cartItems.reduce((total, item) => total + item.sale_price * item.quantity, 0);
  const orderTotal = itemsTotal + shippingCost;

  function addToCart(product: ProductWithVariants, variantId: string) {
    const variant = product.variants.find((variantEntry) => variantEntry.id === variantId);
    if (!variant) return;
    // La misma talla dos veces se suma a la línea existente: dos líneas de la
    // última unidad hacían fallar todo el pedido al guardar.
    const existing = cartItems.find((cartItem) => cartItem.variant_id === variant.id);
    if (existing) {
      if (existing.quantity >= variant.stock) {
        showToast(`Ya agregaste todo el stock de la talla ${variant.size} (${variant.stock}).`, "error");
      } else {
        setCartItems((prev) => prev.map((cartItem) =>
          cartItem.tempId === existing.tempId ? { ...cartItem, quantity: cartItem.quantity + 1, maxStock: variant.stock } : cartItem
        ));
      }
      setPickerProduct(null);
      setPickerSearch("");
      setShowPicker(false);
      return;
    }
    const tempId = `${Date.now()}-${Math.random()}`;
    setCartItems((prev) => [
      ...prev,
      {
        tempId,
        product_id:   product.id,
        product_name: product.name,
        variant_id:   variant.id,
        variant_size: variant.size,
        quantity:     1,
        sale_price:   discountedPrice(product.price_sale, product.discount_percentage),
        image_url:    product.image_url,
        maxStock:     variant.stock,
        is_shoe:      product.is_shoe,
      },
    ]);
    setPickerProduct(null);
    setPickerSearch("");
    setShowPicker(false);
  }

  function removeCartItem(tempId: string) {
    setCartItems((prev) => prev.filter((cartItem) => cartItem.tempId !== tempId));
  }

  // Cambiar de talla sin quitar y volver a buscar la pieza: pasa cuando se le
  // recomienda al cliente una talla más o menos.
  function changeCartItemSize(tempId: string, variantId: string) {
    const item = cartItems.find((cartItem) => cartItem.tempId === tempId);
    const product = item && products.find((prod) => prod.id === item.product_id);
    const variant = product?.variants.find((v) => v.id === variantId);
    if (!item || !variant || variant.id === item.variant_id) return;
    if (cartItems.some((cartItem) => cartItem.variant_id === variant.id)) {
      showToast(`La talla ${variant.size} ya está en el pedido: sumale cantidad a esa línea.`, "error");
      return;
    }
    setCartItems((prev) => prev.map((cartItem) =>
      cartItem.tempId === tempId
        ? { ...cartItem, variant_id: variant.id, variant_size: variant.size, maxStock: variant.stock,
            quantity: Math.min(cartItem.quantity, variant.stock) }
        : cartItem
    ));
  }

  function updateCartItem(tempId: string, field: "quantity" | "sale_price", value: number) {
    setCartItems((prev) =>
      prev.map((cartItem) => {
        if (cartItem.tempId !== tempId) return cartItem;
        if (field === "quantity") {
          const clamped = Math.max(1, Math.min(cartItem.maxStock, value));
          return { ...cartItem, quantity: clamped };
        }
        return { ...cartItem, [field]: value };
      })
    );
  }

  const submitMutation = useMutation({
    mutationFn: () => recordManualOrder({
      request_id: requestId.current,
      items: cartItems.map((cartItem) => ({
        product_id: cartItem.product_id,
        variant_id: cartItem.variant_id,
        quantity:   cartItem.quantity,
        sale_price: cartItem.sale_price,
      })),
      guest_name:      guestName.trim() || null,
      guest_phone:     guestPhone.trim() || null,
      status:          payStatus,
      // "Pago completo" cobra el total AL GUARDAR: antes se copiaba el total del
      // momento del clic y, si después se agregaba algo, quedaba un pago menor.
      initial_payment: payStatus === "completed" ? orderTotal : Number(initialPayment) || 0,
      shipping_method: shippingMethod,
      shipping_cost:   shippingCost,
      delivery_status: deliveryStatus,
      tracking_number: shipping.tracking,
      ...shipping.address,
      note:            note.trim() || null,
    }),
    onSuccess: () => {
      requestId.current = crypto.randomUUID();
      showToast("Compra registrada correctamente.", "success");
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PRODUCTS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PRODUCTS_WITH_VARIANTS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN_SALES });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN_ORDERS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.FINANCE });
      onClose();
    },
    onError: (err: Error) => {
      if (isStockError(err.message)) {
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PRODUCTS_WITH_VARIANTS });
        setStockError(err.message);
      } else {
        showToast(err.message, "error");
      }
    },
  });

  // ── Stock en vivo ──────────────────────────────────────────────────────
  // La lista de productos se recarga sola cuando cambia el stock (useLiveStock).
  // Una talla que se vendió desaparece de la lista: su stock vivo es 0.
  const liveStockOf = (variantId: string) => {
    for (const product of products) {
      const variant = product.variants.find((entry) => entry.id === variantId);
      if (variant) return variant.stock;
    }
    return 0;
  };
  const shortItems = productsLoading || submitMutation.isPending ? [] : cartItems.filter(
    (item) => liveStockOf(item.variant_id) < item.quantity
  );
  const shortKey = shortItems.map((item) => `${item.variant_id}:${liveStockOf(item.variant_id)}`).join("|");
  const [stockError, setStockError]       = useState<string | null>(null);
  const [dismissedShort, setDismissedShort] = useState("");
  const liveAlert = shortItems.length > 0 && dismissedShort !== shortKey
    ? shortItems.map((item) => {
        const left = liveStockOf(item.variant_id);
        return left === 0
          ? `${item.product_name} talla ${item.variant_size} se acaba de vender.`
          : `${item.product_name} talla ${item.variant_size}: ahora quedan ${left}.`;
      }).join(" ") + " Al cerrar este aviso se ajusta el pedido."
    : null;

  function closeStockAlert() {
    // Se quitan las que ya no hay y se baja la cantidad de las que quedan menos.
    setCartItems((prev) => prev.flatMap((item) => {
      const left = liveStockOf(item.variant_id);
      if (left >= item.quantity) return [item];
      return left === 0 ? [] : [{ ...item, quantity: left, maxStock: left }];
    }));
    setDismissedShort(shortKey);
    setStockError(null);
  }

  function handleSubmit() {
    if (cartItems.length === 0) {
      showToast("Agregá al menos un producto.", "error");
      return;
    }
    if (payStatus === "pending" && Number(initialPayment) > orderTotal) {
      showToast(`El abono no puede superar el total (₡${orderTotal.toLocaleString("en-US")}).`, "error");
      return;
    }
    const addressErrors = shipping.validate();
    setShippingErrors(addressErrors);
    if (Object.keys(addressErrors).length > 0) {
      showToast("Completá la dirección de envío.", "error");
      return;
    }
    submitMutation.mutate();
  }

  return (
    <motion.div
      key="backdrop-new"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/40 z-40 backdrop-blur-sm
                 flex items-center justify-center px-4"
      onClick={onClose}
    >
      {(stockError || liveAlert) && (
        <StockAlert
          title={stockError ? "No se pudo registrar el pedido" : "Cambió el stock"}
          message={stockError ?? liveAlert!}
          onClose={closeStockAlert}
        />
      )}
      <motion.div
        key="modal-new"
        initial={{ opacity: 0, scale: 0.97, y: 16 }}
        animate={{ opacity: 1, scale: 1,    y: 0  }}
        exit={{ opacity: 0,    scale: 0.97, y: 8  }}
        transition={{ type: "spring", stiffness: 340, damping: 30 }}
        className="w-full max-w-lg bg-white rounded-2xl shadow-xl flex flex-col
                   max-h-[94vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-ink-100">
          <div>
            <h2 className="font-semibold text-base text-brand-dark">
              Nueva compra
            </h2>
            <p className="text-xs text-ink-400 mt-0.5">
              Registrá uno o más productos para un cliente
            </p>
          </div>
          <button onClick={onClose} className="text-ink-300 hover:text-ink-500 transition-colors">
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex flex-col gap-5 px-5 py-5">

          {/* 1. Cliente — WhatsApp primero para poder autocompletar el nombre */}
          <section className="flex flex-col gap-3">
            <p className="text-xs font-medium text-ink-500 uppercase tracking-wider">
              Cliente
            </p>
            <div className="flex items-center rounded-xl border border-ink-200 overflow-hidden
                            focus-within:border-brand-primary focus-within:ring-1 focus-within:ring-brand-primary/20 transition">
              <span className="px-3 py-2.5 text-sm text-ink-400 bg-ink-50
                               border-r border-ink-200 shrink-0 select-none">+506</span>
              <input
                type="tel"
                value={guestPhone}
                onChange={(e) => setGuestPhone(cleanPhoneInput(e.target.value))}
                placeholder="WhatsApp (ej: 88887777)"
                maxLength={8}
                className="flex-1 px-3 py-2.5 text-sm text-brand-dark outline-none bg-white"
              />
            </div>
            <div className="flex flex-col gap-1">
              <input
                type="text"
                value={guestName}
                onChange={(e) => { autoFilledRef.current = false; setGuestName(e.target.value); }}
                placeholder="Nombre del cliente"
                className={inputCls}
              />
              {customerFound && (
                <span className="text-[11px] text-emerald-600">✓ Cliente encontrado</span>
              )}
            </div>
          </section>

          {/* 2. Productos */}
          <section className="flex flex-col gap-3">
            <p className="text-xs font-medium text-ink-500 uppercase tracking-wider">
              Productos
            </p>

            {/* Cart items */}
            {cartItems.length > 0 && (
              <div className="rounded-xl border border-ink-100 overflow-hidden divide-y divide-ink-50">
                {cartItems.map((item) => {
                  const product = products.find((prod) => prod.id === item.product_id);
                  // Tallas a las que se puede cambiar: con stock, y la actual siempre.
                  const sizeOptions = (product?.variants ?? []).filter(
                    (variant) => variant.id === item.variant_id || variant.stock > 0
                  );
                  const margin = owner && product?.price_purchase
                    ? ((item.sale_price - product.price_purchase) / product.price_purchase) * 100
                    : null;
                  const marginCls =
                    margin === null ? "" :
                    margin < 0  ? "text-red-500"   :
                    margin < 20 ? "text-amber-500" :
                    margin < 40 ? "text-blue-500"  : "text-green-600";
                  return (
                    <div key={item.tempId} className="flex flex-col gap-2.5 px-3 py-3">
                      {/* Renglón 1: la pieza */}
                      <div className="flex items-start gap-2.5">
                        <ProductThumb src={item.image_url} name={item.product_name} size="xs"
                                      className="w-10 h-10 rounded-btn border border-ink-100 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] font-medium text-ink-900 leading-snug line-clamp-2">
                            {item.product_name}
                          </p>
                          {sizeOptions.length > 1 ? (
                            <select
                              aria-label={`Talla de ${item.product_name}`}
                              value={item.variant_id}
                              onChange={(e) => changeCartItemSize(item.tempId, e.target.value)}
                              className="select-ink mt-1 h-8 max-w-full rounded-btn border border-ink-200 bg-white pl-2.5 text-[12px] text-ink-900 outline-none focus:border-ink-900"
                            >
                              {sizeOptions.map((variant) => (
                                <option key={variant.id} value={variant.id}>
                                  Talla {variant.size} · {variant.stock} disp.
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="inline-block mt-1 text-[11px] bg-ink-100 text-ink-600 px-2 py-0.5 rounded-chip font-medium">
                              {/^talla/i.test(item.variant_size) ? item.variant_size : `Talla ${item.variant_size}`}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeCartItem(item.tempId)}
                          aria-label={`Quitar ${item.product_name}`}
                          className="w-8 h-8 -mr-1 rounded-btn flex items-center justify-center text-ink-400 hover:text-red-500 hover:bg-ink-50 transition-colors shrink-0"
                        >
                          <X size={15} />
                        </button>
                      </div>

                      {/* Renglón 2: cantidad y precio. En celular arranca desde el borde
                          (sin la sangría de la foto) para que el precio no se salga. */}
                      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 sm:pl-[50px]">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateCartItem(item.tempId, "quantity", item.quantity - 1)}
                              disabled={item.quantity <= 1}
                              aria-label="Restar uno"
                              className="w-9 h-9 rounded-btn border border-ink-200 flex items-center justify-center
                                         text-ink-500 hover:border-ink-900 hover:text-ink-900 disabled:opacity-40 transition-colors"
                            >
                              <Minus size={13} />
                            </button>
                            <span className="w-6 text-center text-[14px] tnum text-ink-900">{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateCartItem(item.tempId, "quantity", item.quantity + 1)}
                              disabled={item.quantity >= item.maxStock}
                              aria-label="Sumar uno"
                              className="w-9 h-9 rounded-btn border border-ink-200 flex items-center justify-center
                                         text-ink-500 hover:border-ink-900 hover:text-ink-900 disabled:opacity-40 transition-colors"
                            >
                              <Plus size={13} />
                            </button>
                          </div>
                          {item.quantity >= item.maxStock && (
                            <span className="text-[11px] text-ink-500 whitespace-nowrap">
                              {item.maxStock === 1 ? "Única unidad" : `Máximo ${item.maxStock}`}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-col items-end gap-1 min-w-0">
                          <label className="flex items-center w-full max-w-[140px] h-9 rounded-btn border border-ink-200 focus-within:border-ink-900 px-2.5">
                            <span className="text-[13px] text-ink-400 mr-1 shrink-0">₡</span>
                            <MoneyInput
                              aria-label={`Precio de ${item.product_name}`}
                              value={String(item.sale_price)}
                              onChange={(raw) => updateCartItem(item.tempId, "sale_price", Number(raw) || 0)}
                              className="w-full min-w-0 text-right text-[14px] tnum outline-none bg-transparent"
                            />
                          </label>
                          {margin !== null && (
                            <p className={`text-[11px] font-semibold whitespace-nowrap ${marginCls}`}>margen {margin.toFixed(0)}%</p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Add product button */}
            <button
              type="button"
              onClick={() => setShowPicker((prev) => !prev)}
              className="flex items-center gap-2 py-2.5 rounded-xl border border-dashed border-ink-300
                         text-sm text-ink-400 hover:border-brand-primary hover:text-brand-primary
                         transition-colors justify-center"
            >
              <Plus size={14} strokeWidth={2.5} />
              Agregar producto
            </button>

            {/* Product picker */}
            <AnimatePresence>
              {showPicker && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="border border-ink-200 rounded-xl overflow-hidden">
                    {/* Search */}
                    <div className="relative border-b border-ink-100">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-300 pointer-events-none" />
                      <input
                        type="text"
                        value={pickerSearch}
                        onChange={(e) => { setPickerSearch(e.target.value); setPickerProduct(null); }}
                        placeholder="Buscar producto…"
                        autoFocus
                        className="w-full pl-9 pr-4 py-2.5 text-sm text-brand-dark
                                   placeholder:text-ink-300 outline-none bg-white"
                      />
                    </div>

                    {/* Products list or variant picker */}
                    {!pickerProduct ? (
                      <div className="max-h-48 overflow-y-auto divide-y divide-ink-50">
                        {productsLoading && (
                          <p className="py-6 text-center text-xs text-ink-300">
                            Cargando productos…
                          </p>
                        )}
                        {!productsLoading && filteredProducts.length === 0 && (
                          <p className="py-6 text-center text-xs text-ink-300">
                            No hay productos disponibles.
                          </p>
                        )}
                        {filteredProducts.map((product) => (
                          <button
                            key={product.id}
                            type="button"
                            onClick={() => setPickerProduct(product)}
                            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left
                                       hover:bg-ink-50 transition-colors"
                          >
                            <ProductThumb src={product.image_url} name={product.name} size="xs"
                                          className="w-8 h-8 rounded-lg border border-ink-100 shrink-0" />
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-medium text-brand-dark truncate">
                                {product.name}
                              </p>
                              {product.discount_percentage > 0 ? (
                                <p className="text-[10px] flex items-center gap-1.5">
                                  <span className="font-semibold text-red-500">
                                    ₡{discountedPrice(product.price_sale, product.discount_percentage).toLocaleString("en-US")}
                                  </span>
                                  <span className="text-ink-300 line-through">
                                    ₡{product.price_sale.toLocaleString("en-US")}
                                  </span>
                                  <span className="text-red-500">−{product.discount_percentage}%</span>
                                </p>
                              ) : (
                                <p className="text-[10px] text-ink-400">
                                  ₡{product.price_sale.toLocaleString("en-US")}
                                </p>
                              )}
                            </div>
                            <ChevronRight size={12} className="text-ink-300 shrink-0" />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="p-3">
                        <button
                          type="button"
                          onClick={() => setPickerProduct(null)}
                          className="flex items-center gap-1 text-xs text-ink-400
                                     hover:text-brand-primary transition-colors mb-2"
                        >
                          <ArrowLeft size={12} />
                          Volver
                        </button>
                        <p className="text-xs font-medium text-brand-dark mb-2 truncate">
                          {pickerProduct.name}
                        </p>
                        {pickerProduct.variants.length === 0 ? (
                          <p className="text-xs text-ink-300">Sin tallas disponibles.</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {pickerProduct.variants.map((variant) => (
                              <button
                                key={variant.id}
                                type="button"
                                onClick={() => addToCart(pickerProduct, variant.id)}
                                className="px-3 py-1.5 rounded-lg border border-ink-200 text-xs
                                           font-medium text-brand-dark hover:border-brand-primary hover:text-brand-primary
                                           hover:bg-brand-primary/5 transition-all"
                              >
                                {variant.size}
                                <span className="ml-1 text-[10px] text-ink-300">({variant.stock})</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>

          {/* 3. Envío */}
          <section className="flex flex-col gap-2">
            <p className="text-xs font-medium text-ink-500 uppercase tracking-wider">
              Envío
            </p>
            <ShippingFields form={shipping} errors={shippingErrors} />
          </section>

          {/* 4. Estado de pago */}
          <section className="flex flex-col gap-2">
            <p className="text-xs font-medium text-ink-500 uppercase tracking-wider">
              Estado de pago
            </p>
            <div className="flex gap-2">
              {(["pending", "completed"] as const).map((payStatusOption) => (
                <button
                  key={payStatusOption}
                  type="button"
                  onClick={() => {
                    setPayStatus(payStatusOption);
                    if (payStatusOption === "completed") setInitialPayment(orderTotal.toString());
                    else setInitialPayment("");
                  }}
                  className={cn(
                    "flex-1 py-2.5 rounded-xl border text-sm font-medium transition-all",
                    payStatus === payStatusOption
                      ? "border-brand-primary bg-brand-primary/5 text-brand-primary"
                      : "border-ink-200 text-ink-400 hover:border-ink-300"
                  )}
                >
                  {payStatusOption === "pending" ? "A pagos (pendiente)" : "Pago completo"}
                </button>
              ))}
            </div>

            {payStatus === "completed" && (
              <div className="flex items-center gap-2 rounded-xl bg-green-50 border border-green-100 px-3 py-2.5">
                <span className="text-green-600 text-xs">✓ Se registrará pago de</span>
                <span className="text-green-700 text-sm font-semibold">
                  ₡{orderTotal.toLocaleString("en-US")}
                </span>
              </div>
            )}
          </section>

          {/* 5. Abono inicial */}
          {payStatus === "pending" && (
            <section className="flex flex-col gap-2">
              <p className="text-xs font-medium text-ink-500 uppercase tracking-wider">
                Abono inicial (₡)
              </p>
              <MoneyInput
                value={initialPayment}
                onChange={(raw) => setInitialPayment(raw)}
                placeholder="0"
                className={inputCls}
              />
              {initialPayment && Number(initialPayment) > 0 && (
                <p className="text-[11px] text-ink-400">
                  Restará: ₡{Math.max(0, orderTotal - Number(initialPayment)).toLocaleString("en-US")}
                </p>
              )}
            </section>
          )}

          {/* 6. Estado de entrega */}
          <section className="flex flex-col gap-2">
            <p className="text-xs font-medium text-ink-500 uppercase tracking-wider">
              Estado de entrega
            </p>
            <select
              value={deliveryStatus}
              onChange={(e) => setDeliveryStatus(e.target.value as DeliveryStatus)}
              className={inputCls}
            >
              {DELIVERY_STATUSES.map((statusOption) => (
                <option key={statusOption.value} value={statusOption.value}>
                  {statusOption.label}
                </option>
              ))}
            </select>
          </section>

          {/* 7. Notas */}
          <section className="flex flex-col gap-2">
            <p className="text-xs font-medium text-ink-500 uppercase tracking-wider">
              Notas
              <span className="ml-1 text-ink-300 normal-case font-normal">(opcional)</span>
            </p>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Observaciones del pedido…"
              className={cn(inputCls, "resize-none")}
            />
          </section>
        </div>

        {/* Footer */}
        <div className="border-t border-ink-100 px-5 pt-3 pb-5">
          <div className="flex items-center justify-between mb-3 text-xs text-ink-400">
            <span>Subtotal productos</span>
            <span className="font-medium text-brand-dark">₡{itemsTotal.toLocaleString("en-US")}</span>
          </div>
          {shippingCost > 0 && (
            <div className="flex items-center justify-between mb-3 text-xs text-ink-400">
              <span>Envío</span>
              <span className="font-medium text-brand-dark">₡{shippingCost.toLocaleString("en-US")}</span>
            </div>
          )}
          <div className="flex items-center justify-between mb-4">
            <span className="font-semibold text-sm text-brand-dark">Total</span>
            <span className="font-semibold text-base text-brand-primary">
              ₡{orderTotal.toLocaleString("en-US")}
            </span>
          </div>

          <div className="flex gap-3">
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
              onClick={handleSubmit}
              disabled={submitMutation.isPending}
              className="flex-1 py-2.5 rounded-xl bg-brand-primary text-white text-sm
                         font-medium flex items-center justify-center gap-2
                         hover:bg-[#2e2e2e] transition-colors disabled:opacity-60"
            >
              {submitMutation.isPending
                ? <Loader2 size={14} className="animate-spin" />
                : <ShoppingBag size={14} strokeWidth={2} />
              }
              Registrar compra
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
