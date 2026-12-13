import { useMemo, useState, type KeyboardEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Package, PackagePlus, Pencil, Search, X, RotateCw, ShoppingBag, Copy } from "lucide-react";
import SaleModal from "../../components/products/SaleModal";
import { isShoeProduct } from "../../lib/sizes";
import Header from "../../components/ui/Header";
import { useToast } from "../../components/ui/Toast";
import {
  getAdminProducts, getProductById, updateProductsQuick, applyFinalPrice, discountForFinalPrice, restoreProduct,
  type AdminProductRow, type ProductQuickPatch,
} from "../../services/productService";
import { QUERY_KEYS } from "../../constants/queryKeys";
import { NEW_BADGE_DAYS } from "../../constants/domain";
import { es } from "../../locales/es";
import { cloudinaryUrl } from "../../lib/cloudinary";
import { discountedPrice, matchesSearch } from "../../lib/formatters";
import { cn } from "../../lib/utils";

const T = es.adminProducts;

type StatusFilter = "todos" | "visibles" | "ocultos" | "agotados" | "descuento" | "agotados-descuento" | "nuevos" | "archivados";

const STATUS_FILTERS: { key: StatusFilter; label: string; test: (p: AdminProductRow) => boolean }[] = [
  { key: "todos",              label: "Todos",                 test: (p) => !p.is_archived },
  { key: "visibles",           label: "Visibles",              test: (p) => !p.is_archived && p.is_active },
  { key: "ocultos",            label: "Ocultos",               test: (p) => !p.is_archived && !p.is_active },
  { key: "agotados",           label: "Agotados",              test: (p) => !p.is_archived && p.total_stock === 0 },
  { key: "descuento",          label: "Con descuento",         test: (p) => !p.is_archived && p.discount_percentage > 0 },
  { key: "agotados-descuento", label: "Agotados con descuento", test: (p) => !p.is_archived && p.total_stock === 0 && p.discount_percentage > 0 },
  { key: "nuevos",             label: "Nuevos",                test: (p) => !p.is_archived && isNewActive(p) },
  { key: "archivados",         label: "Archivados",            test: (p) => p.is_archived },
];

function isNewActive(product: AdminProductRow): boolean {
  return !!product.new_until && new Date(product.new_until).getTime() > Date.now();
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("es-CR", { day: "numeric", month: "short" });
}

function colones(n: number): string {
  return `₡${n.toLocaleString("en-US")}`;
}

/** Número editable en la fila: guarda al salir del campo o con Enter, Esc deshace. */
function InlineNumber({
  value, onCommit, prefix, suffix, max, label, className,
}: {
  value: number;
  onCommit: (next: number) => void;
  prefix?: string;
  suffix?: string;
  max?: number;
  label: string;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    if (draft === null) return;
    const next = Number(draft.replace(/[^\d]/g, ""));
    setDraft(null);
    if (!Number.isFinite(next) || next === value) return;
    if (max !== undefined && next > max) return;
    onCommit(next);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") event.currentTarget.blur();
    if (event.key === "Escape") { setDraft(null); event.currentTarget.blur(); }
  }

  return (
    <label className={cn(
      "flex items-center gap-1 rounded-btn border border-transparent px-2 h-9 tnum text-[13px] text-ink-900",
      "hover:border-ink-200 focus-within:border-ink-900 transition-colors",
      className
    )}>
      {prefix && <span className="text-ink-400">{prefix}</span>}
      <input
        aria-label={label}
        inputMode="numeric"
        value={draft ?? value.toLocaleString("en-US")}
        onFocus={(e) => { setDraft(String(value)); requestAnimationFrame(() => e.target.select()); }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={handleKey}
        className="w-full min-w-0 bg-transparent outline-none tnum"
      />
      {suffix && <span className="text-ink-400">{suffix}</span>}
    </label>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
        checked ? "bg-ink-900" : "bg-ink-200"
      )}
    >
      <span className={cn(
        "inline-block h-4 w-4 rounded-full bg-bone shadow transition-transform duration-200 ease-drop",
        checked ? "translate-x-[18px]" : "translate-x-0.5"
      )} />
    </button>
  );
}

function StockCell({ product }: { product: AdminProductRow }) {
  if (product.is_reserved) {
    return <span className="rounded-chip bg-reserved text-ink-900 px-1.5 py-0.5 text-[11px] font-medium">Apartada</span>;
  }
  if (product.total_stock === 0) {
    return <span className="rounded-chip border border-ink-900 text-ink-900 px-1.5 py-0.5 text-[11px] font-medium">Agotado</span>;
  }
  return <span className="tnum text-[13px] text-ink-900">{product.total_stock} u.</span>;
}

function TableSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="h-16 rounded-card bg-ink-100 animate-pulse" />
      ))}
    </div>
  );
}

interface ProductsPageState {
  /** Llegar desde el Panel con un grupo ya elegido (p. ej. las piezas quietas). */
  onlyIds?: string[];
  onlyLabel?: string;
}

export default function ProductsPage() {
  const location = useLocation();
  const incoming = (location.state ?? null) as ProductsPageState | null;
  const [onlyIds, setOnlyIds] = useState<Set<string> | null>(() => (incoming?.onlyIds?.length ? new Set(incoming.onlyIds) : null));
  const onlyLabel = incoming?.onlyLabel ?? "Selección";
  const [search, setSearch]             = useState("");
  const [status, setStatus]             = useState<StatusFilter>("todos");
  const [category, setCategory]         = useState("");
  // Si viene un grupo desde el Panel, llega ya seleccionado para rebajarlo.
  const [selected, setSelected]         = useState<Set<string>>(() => new Set(incoming?.onlyIds ?? []));
  const [bulkDiscount, setBulkDiscount] = useState("");
  const [bulkFinal, setBulkFinal]       = useState("");
  const [sellingId, setSellingId]       = useState<string | null>(null);

  const navigate      = useNavigate();
  const queryClient   = useQueryClient();
  const { showToast } = useToast();

  const { data: products = [], isLoading, isError } = useQuery({
    queryKey: QUERY_KEYS.ADMIN_PRODUCTS,
    queryFn:  getAdminProducts,
  });

  // La venta necesita las variantes con stock en vivo: se piden al abrirla.
  const { data: sellingProduct, isFetching: loadingSale } = useQuery({
    queryKey: QUERY_KEYS.PRODUCT(sellingId ?? ""),
    queryFn:  () => getProductById(sellingId!),
    enabled:  !!sellingId,
    staleTime: 0,
  });

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN_PRODUCTS });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PRODUCTS });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PRODUCT_ALL });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PRODUCTS_WITH_VARIANTS });
  }

  // Optimista: con 100+ filas, esperar al servidor en cada switch se siente roto.
  const quickMutation = useMutation({
    mutationFn: ({ ids, patch }: { ids: string[]; patch: ProductQuickPatch }) => updateProductsQuick(ids, patch),
    onMutate: async ({ ids, patch }) => {
      await queryClient.cancelQueries({ queryKey: QUERY_KEYS.ADMIN_PRODUCTS });
      const previous = queryClient.getQueryData<AdminProductRow[]>(QUERY_KEYS.ADMIN_PRODUCTS);
      const idSet = new Set(ids);
      const badgeUntil = new Date(Date.now() + NEW_BADGE_DAYS * 24 * 60 * 60 * 1000).toISOString();
      queryClient.setQueryData<AdminProductRow[]>(QUERY_KEYS.ADMIN_PRODUCTS, (rows = []) =>
        rows.map((row) => {
          if (!idSet.has(row.id)) return row;
          const next = { ...row, ...patch };
          if (patch.is_new === true)  next.new_until = badgeUntil;
          if (patch.is_new === false) next.new_until = null;
          return next;
        })
      );
      return { previous };
    },
    onError: (err, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(QUERY_KEYS.ADMIN_PRODUCTS, context.previous);
      showToast((err as Error).message, "error");
    },
    onSuccess: (_data, { ids }) => {
      if (ids.length > 1) showToast(`${T.saved} (${ids.length})`, "success");
    },
    onSettled: invalidate,
  });

  const finalPriceMutation = useMutation({
    mutationFn: ({ items, price }: { items: { id: string; price_sale: number }[]; price: number }) =>
      applyFinalPrice(items, price),
    onSuccess: (skipped, { items }) => {
      const changed = items.length - skipped;
      showToast(
        skipped
          ? `${changed} actualizado${changed === 1 ? "" : "s"}; ${skipped} ya costaba${skipped === 1 ? "" : "n"} eso o menos`
          : `${T.saved} (${changed})`,
        "success"
      );
      setBulkFinal("");
    },
    onError: (err) => showToast((err as Error).message, "error"),
    onSettled: invalidate,
  });

  const restoreMutation = useMutation({
    mutationFn: restoreProduct,
    onSuccess: () => showToast("Restaurado: vuelve a salir en el catálogo", "success"),
    onError: (err) => showToast((err as Error).message, "error"),
    onSettled: invalidate,
  });

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    products.forEach((p) => p.categories.forEach((c) => map.set(c.slug, c.name)));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [products]);

  const counts = useMemo(
    () => Object.fromEntries(STATUS_FILTERS.map((f) => [f.key, products.filter(f.test).length])) as Record<StatusFilter, number>,
    [products]
  );

  const visible = useMemo(() => {
    const statusTest = STATUS_FILTERS.find((f) => f.key === status)!.test;
    return products.filter((p) =>
      (!onlyIds || onlyIds.has(p.id)) &&
      statusTest(p) &&
      (!category || p.categories.some((c) => c.slug === category)) &&
      (!search.trim() || matchesSearch(p.name, search))
    );
  }, [products, status, category, search, onlyIds]);

  const selectedRows   = visible.filter((p) => selected.has(p.id));
  const allSelected    = visible.length > 0 && selectedRows.length === visible.length;
  const busy           = quickMutation.isPending || finalPriceMutation.isPending;

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(visible.map((p) => p.id)));
  }

  function patchOne(id: string, patch: ProductQuickPatch) {
    quickMutation.mutate({ ids: [id], patch });
  }

  function patchSelected(patch: ProductQuickPatch) {
    // Mostrar un archivado no lo devuelve a la tienda (sigue con archived_at):
    // eso es "Restaurar", así que la visibilidad masiva los salta.
    const rows = patch.is_active !== undefined ? selectedRows.filter((p) => !p.is_archived) : selectedRows;
    if (!rows.length) return;
    quickMutation.mutate({ ids: rows.map((p) => p.id), patch });
  }

  function applyBulkDiscount() {
    const pct = Number(bulkDiscount);
    if (!Number.isInteger(pct) || pct < 1 || pct > 99) {
      showToast("El descuento va de 1 a 99%", "error");
      return;
    }
    patchSelected({ discount_percentage: pct });
    setBulkDiscount("");
  }

  function applyBulkFinal() {
    const price = Number(bulkFinal.replace(/[^\d]/g, ""));
    if (!price) {
      showToast("Escribí el precio final", "error");
      return;
    }
    finalPriceMutation.mutate({ items: selectedRows.map((p) => ({ id: p.id, price_sale: p.price_sale })), price });
  }

  const bulkFinalPreview = (() => {
    const price = Number(bulkFinal.replace(/[^\d]/g, ""));
    if (!price || !selectedRows.length) return null;
    const results = selectedRows
      .filter((p) => p.price_sale > price)
      .map((p) => discountedPrice(p.price_sale, discountForFinalPrice(p.price_sale, price)));
    if (!results.length) return "Ninguna cuesta más que eso";
    const min = Math.min(...results), max = Math.max(...results);
    return min === max ? `Quedan en ${colones(min)}` : `Quedan entre ${colones(min)} y ${colones(max)} (el % es entero)`;
  })();

  return (
    <>
      <Header />
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 py-8 pb-40">

        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2.5 mb-1">
              <Package size={18} strokeWidth={1.8} className="text-ink-900" />
              <h1 className="font-semibold text-xl text-ink-900">{T.title}</h1>
            </div>
            <p className="text-[13px] text-ink-500 max-w-xl">{T.subtitle}</p>
          </div>
          <Link to="/admin/products/new" className="btn-ink h-10 px-4">
            <PackagePlus size={16} strokeWidth={2} />
            Nuevo producto
          </Link>
        </div>

        {/* ── Filtros ─────────────────────────────────────────────── */}
        <div className="flex flex-col gap-3 mb-5">
          <div className="flex flex-col sm:flex-row gap-2">
            <label className="flex items-center gap-2 flex-1 rounded-btn border border-ink-200 px-3 h-10 focus-within:border-ink-900 transition-colors">
              <Search size={16} strokeWidth={2} className="text-ink-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={T.searchPlaceholder}
                className="flex-1 min-w-0 bg-transparent outline-none text-sm text-ink-900 placeholder:text-ink-400"
              />
              {search && (
                <button onClick={() => setSearch("")} aria-label="Limpiar búsqueda" className="text-ink-400 hover:text-ink-900">
                  <X size={16} strokeWidth={2} />
                </button>
              )}
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-btn border border-ink-200 px-3 h-10 text-sm text-ink-900 bg-bone outline-none focus:border-ink-900"
            >
              <option value="">Todas las categorías</option>
              {categories.map(([slug, name]) => <option key={slug} value={slug}>{name}</option>)}
            </select>
          </div>

          {onlyIds && (
            <div className="flex items-center gap-2 text-[13px] text-ink-900">
              <span className="rounded-btn bg-ink-900 text-bone px-3 h-8 inline-flex items-center gap-2">
                {onlyLabel} · {onlyIds.size}
                <button onClick={() => { setOnlyIds(null); setSelected(new Set()); }} aria-label="Ver todos los productos">
                  <X size={14} strokeWidth={2} />
                </button>
              </span>
              <span className="text-ink-500">Ya están seleccionadas: elegí el descuento abajo.</span>
            </div>
          )}

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => { setStatus(f.key); setSelected(new Set()); }}
                className={cn(
                  "shrink-0 rounded-btn border px-3 h-8 text-[12.5px] transition-colors",
                  status === f.key
                    ? "bg-ink-900 border-ink-900 text-bone"
                    : "border-ink-200 text-ink-600 hover:border-ink-900 hover:text-ink-900"
                )}
              >
                {f.label} <span className="tnum opacity-70">{counts[f.key] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>

        {/* ── Tabla ───────────────────────────────────────────────── */}
        {isLoading ? (
          <TableSkeleton />
        ) : isError ? (
          <p className="text-sm text-red-600">No se pudo cargar el inventario.</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-ink-500 py-16 text-center">{T.empty}</p>
        ) : (
          <div className="rounded-card border border-ink-200 bg-white overflow-hidden">
            <div className="hidden lg:grid grid-cols-[36px_48px_minmax(0,1fr)_90px_120px_90px_110px_130px_70px_120px] gap-3 items-center
                            px-4 h-10 border-b border-ink-200 text-[11px] uppercase tracking-wide text-ink-500">
              <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Seleccionar todos" className="accent-ink-900" />
              <span />
              <span>Producto</span>
              <span>Stock</span>
              <span>Precio lista</span>
              <span>Desc.</span>
              <span>Final</span>
              <span>Nuevo</span>
              <span>Visible</span>
              <span />
            </div>

            <ul className="divide-y divide-ink-100">
              {visible.map((p) => {
                const final    = discountedPrice(p.price_sale, p.discount_percentage);
                const newOn    = isNewActive(p);
                const expired  = p.is_new && !newOn;
                const isPicked = selected.has(p.id);
                return (
                  <li
                    key={p.id}
                    className={cn(
                      "grid grid-cols-[28px_48px_minmax(0,1fr)] lg:grid-cols-[36px_48px_minmax(0,1fr)_90px_120px_90px_110px_130px_70px_120px]",
                      "gap-x-3 gap-y-2 items-center px-4 py-3",
                      isPicked && "bg-ink-50"
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={isPicked}
                      onChange={() => toggleOne(p.id)}
                      aria-label={`Seleccionar ${p.name}`}
                      className="accent-ink-900"
                    />
                    <div className="w-12 h-12 rounded-btn bg-ink-100 overflow-hidden">
                      {p.image_url && (
                        <img src={cloudinaryUrl(p.image_url, "thumb")} alt="" loading="lazy" className={cn("w-full h-full object-cover", !p.is_active && "opacity-50")} />
                      )}
                    </div>
                    <div className="min-w-0">
                      <Link to={`/admin/products/${p.id}/edit`} className="block text-[13.5px] font-medium text-ink-900 truncate hover:underline">
                        {p.name}
                      </Link>
                      <p className="text-[12px] text-ink-500 truncate">
                        {p.categories.map((c) => c.name).join(" · ") || "Sin categoría"}
                        {!p.is_active && " · Oculto"}
                        {p.is_archived && " · Archivado"}
                      </p>
                    </div>

                    {/* En celular las celdas bajan a una segunda fila bajo el nombre */}
                    <div className="col-span-3 lg:col-span-1 lg:contents">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 lg:contents pl-[100px] lg:pl-0">
                        <div><StockCell product={p} /></div>

                        <InlineNumber
                          label={`Precio de ${p.name}`}
                          value={p.price_sale}
                          prefix="₡"
                          onCommit={(next) => next > 0 && patchOne(p.id, { price_sale: next })}
                          className="w-28 lg:w-auto"
                        />

                        <InlineNumber
                          label={`Descuento de ${p.name}`}
                          value={p.discount_percentage}
                          suffix="%"
                          max={99}
                          onCommit={(next) => patchOne(p.id, { discount_percentage: next })}
                          className={cn("w-20 lg:w-auto", p.discount_percentage > 0 && p.total_stock === 0 && "border-ink-900")}
                        />

                        <span className={cn("tnum text-[13px]", p.discount_percentage > 0 ? "text-sale font-medium" : "text-ink-500")}>
                          {colones(final)}
                        </span>

                        <div className="flex items-center gap-2">
                          <Switch
                            checked={newOn}
                            label={`Nuevo: ${p.name}`}
                            onChange={(next) => patchOne(p.id, { is_new: next })}
                          />
                          {newOn && p.new_until && (
                            <span className="flex items-center gap-1 text-[11.5px] text-ink-500">
                              vence {shortDate(p.new_until)}
                              <button
                                onClick={() => patchOne(p.id, { is_new: true })}
                                title={`Renovar ${NEW_BADGE_DAYS} días desde hoy`}
                                aria-label={`Renovar Nuevo de ${p.name}`}
                                className="text-ink-400 hover:text-ink-900"
                              >
                                <RotateCw size={13} strokeWidth={2} />
                              </button>
                            </span>
                          )}
                          {expired && <span className="text-[11.5px] text-ink-400">vencido</span>}
                        </div>

                        {p.is_archived ? (
                          <button
                            disabled={restoreMutation.isPending}
                            onClick={() => restoreMutation.mutate(p.id)}
                            className="h-8 px-2 rounded-btn border border-ink-200 text-[11.5px] text-ink-900 hover:border-ink-900 disabled:opacity-50"
                          >
                            Restaurar
                          </button>
                        ) : (
                          <Switch
                            checked={p.is_active}
                            label={`Visible: ${p.name}`}
                            onChange={(next) => patchOne(p.id, { is_active: next })}
                          />
                        )}

                        <div className="flex items-center">
                          {p.total_stock > 0 && !p.is_archived && (
                            <button
                              onClick={() => setSellingId(p.id)}
                              disabled={loadingSale && sellingId === p.id}
                              aria-label={`Vender ${p.name}`}
                              title="Registrar venta"
                              className="w-9 h-9 rounded-btn flex items-center justify-center text-ink-500 hover:text-ink-900 hover:bg-ink-50 disabled:opacity-50"
                            >
                              <ShoppingBag size={15} strokeWidth={2} />
                            </button>
                          )}
                          <button
                            onClick={() => navigate(`/admin/products/new?from=${p.id}`)}
                            aria-label={`Duplicar ${p.name}`}
                            title="Duplicar"
                            className="w-9 h-9 rounded-btn flex items-center justify-center text-ink-500 hover:text-ink-900 hover:bg-ink-50"
                          >
                            <Copy size={15} strokeWidth={2} />
                          </button>
                          <button
                            onClick={() => navigate(`/admin/products/${p.id}/edit`)}
                            aria-label={`Editar ${p.name}`}
                            title="Editar"
                            className="w-9 h-9 rounded-btn flex items-center justify-center text-ink-500 hover:text-ink-900 hover:bg-ink-50"
                          >
                            <Pencil size={15} strokeWidth={2} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </main>

      {sellingId && sellingProduct && sellingProduct.id === sellingId && (
        <SaleModal
          productId={sellingProduct.id}
          priceSale={sellingProduct.price_sale}
          pricePurchase={sellingProduct.price_purchase}
          discountPercentage={sellingProduct.discount_percentage ?? 0}
          variants={sellingProduct.variants}
          correosOnly={isShoeProduct(sellingProduct.categories.map((category) => category.slug))}
          onClose={() => setSellingId(null)}
          onSuccess={() => {
            setSellingId(null);
            invalidate();
          }}
        />
      )}

      {/* ── Acciones masivas ──────────────────────────────────────── */}
      {selectedRows.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 bg-ink-950 text-bone px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <div className="max-w-[1400px] mx-auto flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium mr-2 tnum">
              {selectedRows.length} seleccionado{selectedRows.length === 1 ? "" : "s"}
            </span>

            <div className="flex items-center gap-1">
              <input
                value={bulkDiscount}
                onChange={(e) => setBulkDiscount(e.target.value.replace(/[^\d]/g, ""))}
                onKeyDown={(e) => e.key === "Enter" && applyBulkDiscount()}
                placeholder="%"
                inputMode="numeric"
                aria-label="Porcentaje de descuento"
                className="w-14 h-9 rounded-btn bg-ink-800 px-2 text-sm tnum outline-none focus:ring-1 focus:ring-bone"
              />
              <button disabled={busy} onClick={applyBulkDiscount} className="h-9 px-3 rounded-btn border border-ink-600 text-[12.5px] hover:bg-ink-800 disabled:opacity-50">
                {T.bulkDiscount}
              </button>
            </div>

            <div className="flex items-center gap-1">
              <input
                value={bulkFinal}
                onChange={(e) => setBulkFinal(e.target.value.replace(/[^\d]/g, ""))}
                onKeyDown={(e) => e.key === "Enter" && applyBulkFinal()}
                placeholder="₡ final"
                inputMode="numeric"
                aria-label="Precio final"
                className="w-24 h-9 rounded-btn bg-ink-800 px-2 text-sm tnum outline-none focus:ring-1 focus:ring-bone"
              />
              <button disabled={busy} onClick={applyBulkFinal} className="h-9 px-3 rounded-btn border border-ink-600 text-[12.5px] hover:bg-ink-800 disabled:opacity-50">
                {T.bulkFinalPrice}
              </button>
              {bulkFinalPreview && <span className="text-[11.5px] text-ink-400 ml-1">{bulkFinalPreview}</span>}
            </div>

            <span className="hidden sm:block h-6 w-px bg-ink-700 mx-1" />

            {([
              [T.bulkClearDiscount, { discount_percentage: 0 }],
              [T.bulkMarkNew,       { is_new: true }],
              [T.bulkUnmarkNew,     { is_new: false }],
              [T.bulkHide,          { is_active: false }],
              [T.bulkShow,          { is_active: true }],
            ] as const).map(([label, patch]) => (
              <button
                key={label}
                disabled={busy}
                onClick={() => patchSelected(patch)}
                className="h-9 px-3 rounded-btn border border-ink-600 text-[12.5px] hover:bg-ink-800 disabled:opacity-50"
              >
                {label}
              </button>
            ))}

            <button
              onClick={() => setSelected(new Set())}
              aria-label="Quitar selección"
              className="ml-auto w-9 h-9 rounded-btn flex items-center justify-center hover:bg-ink-800"
            >
              <X size={16} strokeWidth={2} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
