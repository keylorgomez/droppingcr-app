import { useState, useEffect } from "react";
import { AnimatePresence } from "motion/react";
import FitTypePicker from "../../components/products/FitTypePicker";
import SizeQuickAdd from "../../components/products/SizeQuickAdd";
import { duplicateSizes, normalizeSizeInput, productSizeKind, type ProductSizeKind } from "../../lib/sizes";
import { fitFromName, FOOTBALL_CATEGORY_SLUG, type FitType } from "../../lib/fitType";
import MoneyInput from "../../components/ui/MoneyInput";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, Plus, Trash2, Loader2, Tag,
} from "lucide-react";
import ImageUpload, { type ImageRow } from "../../components/ui/ImageUpload";
import MultiSelect from "../../components/ui/MultiSelect";
import {
  getCategories, getProductById,
  createProduct, updateProduct,
  type ProductInput,
} from "../../services/productService";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../components/ui/Toast";
import { QUERY_KEYS } from "../../constants/queryKeys";
import Header from "../../components/ui/Header";
import { cn } from "../../lib/utils";
import { discountedPrice } from "../../lib/formatters";
import { descriptionTemplate } from "../../lib/productCopy";
import { NEW_BADGE_DAYS } from "../../constants/domain";
import { isBackoffice, isOwner } from "../../lib/roles";

// ── Slug helper ────────────────────────────────────────────────────────────

function slugify(str: string): string {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

// ── Form row types ─────────────────────────────────────────────────────────

interface VariantRow { _key: string; size: string; stock: string }

let keyCounter = 0;
const newKey = () => String(++keyCounter);

// ── Section card ───────────────────────────────────────────────────────────

function SectionCard({
  title, children, id, hasError = false,
}: {
  title: string; children: React.ReactNode; id?: string; hasError?: boolean;
}) {
  return (
    <div
      id={id}
      className={cn(
        "bg-white rounded-2xl border p-6 flex flex-col gap-4 scroll-mt-24 transition-colors",
        hasError ? "border-red-300" : "border-ink-100"
      )}
    >
      <h2 className={cn(
        "font-semibold text-sm uppercase tracking-wider",
        hasError ? "text-red-500" : "text-brand-dark"
      )}>
        {title}
      </h2>
      {children}
    </div>
  );
}

// ── Field ──────────────────────────────────────────────────────────────────

function Field({
  id, label, error, children,
}: {
  id?: string; label: string; error?: string; children: React.ReactNode;
}) {
  return (
    <div id={id} className="flex flex-col gap-1 scroll-mt-24">
      <label className={cn(
        "text-xs font-medium uppercase tracking-wider",
        error ? "text-red-500" : "text-ink-500"
      )}>
        {label}
      </label>
      {children}
      {error && (
        <span className="text-[11px] text-red-500 flex items-center gap-1">
          {error}
        </span>
      )}
    </div>
  );
}

function inputCls(hasError = false) {
  return cn(
    "w-full rounded-xl border px-4 py-2.5 text-sm text-brand-dark",
    "placeholder:text-ink-300 outline-none transition",
    hasError
      ? "border-red-400 bg-red-50/40 focus:border-red-400 focus:ring-1 focus:ring-red-300/30"
      : "border-ink-200 focus:border-brand-primary focus:ring-1 focus:ring-brand-primary/20"
  );
}


// ── Variants section ───────────────────────────────────────────────────────

function VariantsSection({
  rows, onChange, error, sizeKind,
}: {
  rows: VariantRow[];
  onChange: (rows: VariantRow[]) => void;
  error?: string;
  /** Tipo de tallas según la categoría (ropa, calzado, talla única). */
  sizeKind: ProductSizeKind;
}) {
  function addRow(size = "") {
    onChange([...rows, { _key: newKey(), size, stock: "1" }]);
  }

  function updateRow(key: string, field: keyof Omit<VariantRow, "_key">, value: string) {
    onChange(rows.map((r) => (r._key === key ? { ...r, [field]: value } : r)));
  }

  function removeRow(key: string) {
    onChange(rows.filter((r) => r._key !== key));
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Tallas listas para agregar, según el tipo de producto */}
      <SizeQuickAdd
        suggestedKind={sizeKind}
        existing={rows.map((r) => r.size)}
        onAdd={(size) => addRow(size)}
      />

      {/* Rows */}
      {rows.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-[1fr_100px_36px] gap-2 px-1">
            <span className="text-[10px] text-ink-400 uppercase tracking-wider">Talla</span>
            <span className="text-[10px] text-ink-400 uppercase tracking-wider">Stock</span>
            <span />
          </div>
          {rows.map((row) => (
            <div key={row._key} className="grid grid-cols-[1fr_100px_36px] gap-2 items-center">
              <input
                type="text"
                value={row.size}
                onChange={(e) => updateRow(row._key, "size", e.target.value)}
                // Al salir del campo queda en el formato de la tienda: "2xl" → "XXL".
                onBlur={(e) => updateRow(row._key, "size", normalizeSizeInput(e.target.value, sizeKind === "calzado"))}
                placeholder={sizeKind === "calzado" ? "Ej: 42 EUR / 9 US" : "Ej: M, XL, Talla Única"}
                className={inputCls()}
              />
              <input
                type="number"
                min={0}
                value={row.stock}
                onChange={(e) => updateRow(row._key, "stock", e.target.value)}
                className={inputCls()}
              />
              <button
                type="button"
                onClick={() => removeRow(row._key)}
                className="h-10 w-9 flex items-center justify-center rounded-xl text-ink-300
                           hover:text-red-400 hover:bg-red-50 transition-colors"
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
      )}

      {rows.length === 0 && (
        <p className="text-xs text-ink-400 text-center py-3 border border-dashed
                      border-ink-200 rounded-xl">
          Agrega al menos una talla
        </p>
      )}

      <button
        type="button"
        onClick={() => addRow()}
        className="flex items-center gap-2 text-xs text-brand-primary
                   hover:text-[#2e2e2e] transition-colors self-start"
      >
        <Plus size={14} /> Agregar talla personalizada
      </button>

      {error && <span className="text-[11px] text-red-500">{error}</span>}
    </div>
  );
}


// ── Page ───────────────────────────────────────────────────────────────────

export default function ProductFormPage() {
  const { id }       = useParams<{ id?: string }>();
  const isEdit       = Boolean(id);
  // Duplicar: /admin/products/new?from=<id> arranca con los datos de otra pieza.
  const [searchParams] = useSearchParams();
  const sourceId     = !isEdit ? searchParams.get("from") : null;
  const navigate     = useNavigate();
  const { showToast } = useToast();
  const { user, isLoading: authLoading } = useAuth();
  const queryClient  = useQueryClient();

  // ── Redirect non-admins ────────────────────────────────────────────────
  useEffect(() => {
    if (!authLoading && (!user || !isBackoffice(user))) navigate("/", { replace: true });
  }, [user, authLoading, navigate]);

  // ── Remote data ────────────────────────────────────────────────────────
  const { data: categories = [], isLoading: catsLoading } = useQuery({
    queryKey: QUERY_KEYS.CATEGORIES,
    queryFn:  getCategories,
  });

  const { data: existingProduct, isLoading: productLoading } = useQuery({
    queryKey: QUERY_KEYS.PRODUCT(id!),
    queryFn:  () => getProductById(id!),
    enabled:  isEdit,
  });

  const { data: sourceProduct, isLoading: sourceLoading } = useQuery({
    queryKey: QUERY_KEYS.PRODUCT(sourceId ?? ""),
    queryFn:  () => getProductById(sourceId!),
    enabled:  !!sourceId,
  });

  // ── Form state ─────────────────────────────────────────────────────────
  const [name,        setName]        = useState("");
  const [slug,        setSlug]        = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [pricePurchase, setPricePurchase] = useState("");
  const [priceSale,     setPriceSale]     = useState("");
  const [discount,      setDiscount]      = useState("0");
  const [isActive,      setIsActive]      = useState(true);
  const [isNew,         setIsNew]         = useState(false);
  const [isFeatured,    setIsFeatured]    = useState(false);
  const [newSince,      setNewSince]      = useState<string | null>(null);
  const [categoryIds,   setCategoryIds]   = useState<string[]>([]);
  const [fitType,       setFitType]       = useState<FitType | null>(null);
  const [fitTouched,    setFitTouched]    = useState(false);
  const [variants,      setVariants]      = useState<VariantRow[]>([]);
  const [images,        setImages]        = useState<ImageRow[]>([]);
  const [errors,        setErrors]        = useState<Record<string, string>>({});

  // ── Populate form in edit mode ─────────────────────────────────────────
  useEffect(() => {
    if (!existingProduct) return;
    const p = existingProduct;
    setName(p.name);
    setSlug(p.slug);
    setSlugTouched(true);
    setDescription(p.description ?? "");
    setPricePurchase(String(p.price_purchase));
    setPriceSale(String(p.price_sale));
    setDiscount(String(p.discount_percentage));
    setIsActive(p.is_active);
    setIsNew(p.is_new);
    setNewSince(p.new_since);
    setCategoryIds(p.categories.map((c) => c.id));
    setFitType(p.fit_type ?? null);
    setFitTouched(true);
    setVariants(p.variants.map((v) => ({
      _key: newKey(), size: v.size, stock: String(v.stock),
    })));
    setImages(p.images.map((img) => ({
      _key: newKey(), image_url: img.image_url, is_primary: img.is_primary,
    })));
  }, [existingProduct]);

  // ── Duplicar ───────────────────────────────────────────────────────────
  // Copia lo que se repite entre camisetas del mismo modelo (precios,
  // categorías, versión, descripción, tallas). Las fotos no: son de la otra
  // pieza. El nombre queda para cambiar y el slug se rehace solo.
  useEffect(() => {
    if (!sourceProduct) return;
    const p = sourceProduct;
    setName(p.name);
    setSlug(slugify(p.name));
    setSlugTouched(false);
    setDescription(p.description ?? "");
    setPricePurchase(String(p.price_purchase));
    setPriceSale(String(p.price_sale));
    setDiscount(String(p.discount_percentage));
    setCategoryIds(p.categories.map((c) => c.id));
    setFitType(p.fit_type ?? null);
    setFitTouched(true);
    setVariants(p.variants.map((v) => ({ _key: newKey(), size: v.size, stock: "1" })));
  }, [sourceProduct]);

  // ── Versión (Player / Fan / Retro), solo en fútbol ─────────────────────
  const isFootball = categories.some(
    (category) => category.slug === FOOTBALL_CATEGORY_SLUG && categoryIds.includes(category.id),
  );
  const nameFit = fitFromName(name);
  const isShoeProduct = productSizeKind(
    categories.filter((c) => categoryIds.includes(c.id)).map((c) => c.slug),
  ) === "calzado";
  // Producto nuevo: si el nombre ya dice la versión, se marca sola (se puede
  // quitar). Al editar se respeta lo guardado.
  useEffect(() => {
    if (!fitTouched && isFootball) setFitType(nameFit);
  }, [fitTouched, isFootball, nameFit]);
  function chooseFit(value: FitType | null) {
    setFitTouched(true);
    setFitType(value);
  }

  // ── Auto-slug from name ────────────────────────────────────────────────
  function handleNameChange(v: string) {
    setName(v);
    if (!slugTouched) setSlug(slugify(v));
  }

  // ── Validation ─────────────────────────────────────────────────────────
  function validate(): boolean {
    const e: Record<string, string> = {};
    if (!name.trim())                e.name          = "El nombre es requerido.";
    if (!slug.trim())                e.slug          = "El slug es requerido.";
    if (slug.trim() && !/^[a-z0-9-]+$/.test(slug))
                                     e.slug          = "Solo letras minúsculas, números y guiones.";
    if (!pricePurchase || Number(pricePurchase) <= 0)
                                     e.pricePurchase = "Ingresa un precio de compra válido.";
    if (!priceSale || Number(priceSale) <= 0)
                                     e.priceSale     = "Ingresa un precio de venta válido.";
    if (categoryIds.length === 0)    e.categories    = "Selecciona al menos una categoría.";
    if (variants.length === 0)       e.variants      = "Agrega al menos una talla.";
    const repeated = duplicateSizes(variants.map((v) => v.size));
    if (repeated.length)             e.variants      = `Talla repetida: ${repeated.join(", ")}. Dejá una sola y sumá el stock.`;
    variants.forEach((v, i) => {
      if (!v.size.trim())            e[`variant_size_${i}`]  = "La talla es requerida.";
      if (Number(v.stock) < 0)       e[`variant_stock_${i}`] = "Stock no puede ser negativo.";
    });
    if (images.length === 0)         e.images = "Agrega al menos una imagen.";
    if (images.length > 0 && !images.some((img) => img.is_primary))
                                     e.images = "Marca una imagen como principal.";

    setErrors(e);

    // Scroll to the first invalid field
    const fieldOrder = ["name", "slug", "pricePurchase", "priceSale", "categories", "variants", "images"];
    const firstKey   = fieldOrder.find((k) =>
      e[k] !== undefined || Object.keys(e).some((ek) => ek.startsWith(k))
    );
    if (firstKey) {
      requestAnimationFrame(() => {
        document.getElementById(`field-${firstKey}`)?.scrollIntoView({
          behavior: "smooth",
          block:    "center",
        });
      });
    }

    return Object.keys(e).length === 0;
  }

  // ── Mutation ───────────────────────────────────────────────────────────
  const mutation = useMutation({
    mutationFn: async (input: ProductInput): Promise<void> => {
      if (isEdit) await updateProduct(id!, input);
      else await createProduct(input);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PRODUCTS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PRODUCTS_WITH_VARIANTS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN_PRODUCTS });
      showToast(
        isEdit ? "Producto actualizado." : "Producto creado exitosamente.",
        "success"
      );
      navigate("/admin/products");
    },
    onError: (err: Error) => {
      showToast(err.message, "error");
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;

    const input: ProductInput = {
      name:                name.trim(),
      slug:                slug.trim(),
      description:         description.trim() || null,
      price_purchase:      Number(pricePurchase),
      price_sale:          Number(priceSale),
      discount_percentage: Number(discount) || 0,
      is_active:           isActive,
      is_new:              isNew,
      is_featured:         isFeatured,
      fit_type:            isFootball ? fitType : null,
      new_since:           newSince,
      category_ids:        categoryIds,
      images: images.map((img, i) => ({
        image_url:     img.image_url.trim(),
        is_primary:    img.is_primary,
        display_order: i,
      })),
      variants: variants.map((v) => ({
        size:  normalizeSizeInput(v.size, isShoeProduct),
        stock: Number(v.stock),
      })),
    };

    mutation.mutate(input);
  }

  // ── Loading / access guard ─────────────────────────────────────────────
  const pageLoading = authLoading || catsLoading || (isEdit && productLoading) || (!!sourceId && sourceLoading);

  if (pageLoading) {
    return (
      <>
        <Header />
        <main className="max-w-2xl mx-auto px-4 py-10">
          <div className="animate-pulse space-y-4">
            <div className="h-6 bg-ink-100 rounded-lg w-1/3" />
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-32 bg-ink-100 rounded-2xl" />
            ))}
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <Header />
      <main className="max-w-2xl mx-auto px-4 py-8 pb-16">

        {/* Back + title */}
        <button
          onClick={() => navigate("/admin/products")}
          className="flex items-center gap-1.5 text-xs text-ink-400
                     hover:text-brand-primary transition-colors mb-6 -ml-0.5"
        >
          <ArrowLeft size={15} strokeWidth={1.8} />
          Volver al catálogo
        </button>

        <h1 className="font-semibold text-xl text-brand-dark mb-1">
          {isEdit ? "Editar producto" : sourceId ? "Duplicar producto" : "Nuevo producto"}
        </h1>
        <p className="text-xs text-ink-400 mb-8">
          {isEdit
            ? "Modifica la información del producto."
            : sourceId
              ? "Copiamos precios, categorías, versión, descripción y tallas (1 de cada una). Cambiá el nombre, el stock y subí las fotos."
              : "Completa los datos para agregar un producto al catálogo."}
        </p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">

          {/* ── Información básica ──────────────────────────────────── */}
          <SectionCard title="Información básica" hasError={!!(errors.name || errors.slug)}>
            <Field id="field-name" label="Nombre del producto" error={errors.name}>
              <input
                type="text"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Ej: Hoodie Dropping Vintage"
                className={inputCls(!!errors.name)}
              />
            </Field>

            <Field id="field-slug" label="Slug (URL)" error={errors.slug}>
              <input
                type="text"
                value={slug}
                onChange={(e) => { setSlugTouched(true); setSlug(e.target.value); }}
                placeholder="hoodie-dropping-vintage"
                className={inputCls(!!errors.slug)}
              />
              <span className="text-[11px] text-ink-400 mt-0.5">
                Generado automáticamente. Solo minúsculas, números y guiones.
              </span>
            </Field>

            <Field label="Descripción">
              {!description.trim() && (
                <button
                  type="button"
                  onClick={() => setDescription(descriptionTemplate({ isFootball, sizes: variants.map((v) => v.size) }))}
                  className="self-start text-[12px] text-ink-900 underline underline-offset-2 mb-1"
                >
                  Usar plantilla (temporada, material, medidas, estado)
                </button>
              )}
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={6}
                placeholder="Describe el producto, materiales, fit, etc."
                className={cn(inputCls(), "resize-none")}
              />
            </Field>

            <div className="flex items-center justify-between rounded-xl border border-ink-200 px-4 py-3">
              <div>
                <p className="text-sm text-brand-dark">Visible en catálogo</p>
                <p className="text-[11px] text-ink-400">Activa o desactiva la visibilidad</p>
              </div>
              <button
                type="button"
                onClick={() => setIsActive((v) => !v)}
                className={cn(
                  "w-11 h-6 rounded-full transition-colors relative flex items-center shrink-0",
                  isActive ? "bg-brand-primary" : "bg-ink-200"
                )}
              >
                <span
                  className={cn(
                    "absolute w-5 h-5 bg-white rounded-full shadow transition-transform",
                    isActive ? "translate-x-5" : "translate-x-0.5"
                  )}
                />
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-ink-200 px-4 py-3">
              <div>
                <p className="text-sm text-brand-dark">Marcar como Nuevo</p>
                <p className="text-[11px] text-ink-400">Muestra el badge "NUEVO" en la tarjeta (se quita solo a los {NEW_BADGE_DAYS} días)</p>
              </div>
              <button
                type="button"
                onClick={() => setIsNew((v) => {
                  const next = !v;
                  setNewSince(next ? new Date().toISOString() : null);
                  return next;
                })}
                className={cn(
                  "w-11 h-6 rounded-full transition-colors relative flex items-center shrink-0",
                  isNew ? "bg-emerald-500" : "bg-ink-200"
                )}
              >
                <span
                  className={cn(
                    "absolute w-5 h-5 bg-white rounded-full shadow transition-transform",
                    isNew ? "translate-x-5" : "translate-x-0.5"
                  )}
                />
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-ink-200 px-4 py-3">
              <div>
                <p className="text-sm text-brand-dark">Destacar en la home</p>
                <p className="text-[11px] text-ink-400">Ocupa la sección "01 / Pieza destacada". Solo una pieza a la vez: activarla acá se la quita a la anterior.</p>
              </div>
              <button
                type="button"
                onClick={() => setIsFeatured((v) => !v)}
                className={cn(
                  "w-11 h-6 rounded-full transition-colors relative flex items-center shrink-0",
                  isFeatured ? "bg-ink-900" : "bg-ink-200"
                )}
              >
                <span
                  className={cn(
                    "absolute w-5 h-5 bg-white rounded-full shadow transition-transform",
                    isFeatured ? "translate-x-5" : "translate-x-0.5"
                  )}
                />
              </button>
            </div>
          </SectionCard>

          {/* ── Precios ────────────────────────────────────────────── */}
          <SectionCard title="Precios" hasError={!!(errors.pricePurchase || errors.priceSale)}>
            <div className="grid grid-cols-2 gap-3">
              <Field id="field-pricePurchase" label="Precio costo (₡)" error={errors.pricePurchase}>
                <MoneyInput
                  value={pricePurchase}
                  onChange={(raw) => setPricePurchase(raw)}
                  placeholder="0.00"
                  className={inputCls(!!errors.pricePurchase)}
                />
              </Field>
              <Field id="field-priceSale" label="Precio venta (₡)" error={errors.priceSale}>
                <MoneyInput
                  value={priceSale}
                  onChange={(raw) => setPriceSale(raw)}
                  placeholder="0.00"
                  className={inputCls(!!errors.priceSale)}
                />
              </Field>
            </div>
            <Field label="Descuento (%)">
              <input
                type="number"
                min={0}
                max={100}
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                placeholder="0"
                className={inputCls()}
              />
            </Field>

            {/* ── Margen de ganancia ───────────────────────────────── */}
            {(() => {
              const cost        = Number(pricePurchase);
              const sale        = Number(priceSale);
              const disc        = Number(discount) || 0;
              if (!isOwner(user) || !cost || !sale) return null;

              const effectiveSale   = discountedPrice(sale, disc);
              const profit          = sale - cost;
              const profitPct       = Math.round((profit / cost) * 100);
              const effectiveProfit = effectiveSale - cost;
              const effectivePct    = Math.round((effectiveProfit / cost) * 100);
              const hasDiscount     = disc > 0;

              const band = (pct: number) =>
                pct <= 0
                  ? { label: "Pérdida",   cls: "bg-red-50   border-red-200   text-red-600"   }
                  : pct <= 15
                  ? { label: "Bajo",      cls: "bg-amber-50 border-amber-200 text-amber-700" }
                  : pct <= 40
                  ? { label: "Bueno",     cls: "bg-green-50 border-green-200 text-green-700" }
                  : { label: "Excelente", cls: "bg-green-50 border-green-200 text-green-700" };

              const main = band(profitPct);
              const eff  = band(effectivePct);

              return (
                <div className={cn(
                  "rounded-xl border px-4 py-3 flex flex-col gap-2 transition-colors",
                  main.cls
                )}>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wider opacity-70">
                      Margen de ganancia
                    </span>
                    <span className={cn(
                      "text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full",
                      main.cls
                    )}>
                      {main.label}
                    </span>
                  </div>

                  <div className="flex items-baseline gap-2">
                    <span className="font-bold text-xl leading-none">
                      {profitPct > 0 ? "+" : ""}{profitPct}%
                    </span>
                    <span className="text-sm font-medium">
                      ₡{profit.toLocaleString("en-US")} por unidad
                    </span>
                  </div>

                  {hasDiscount && (
                    <div className={cn(
                      "rounded-lg border px-3 py-2 flex items-center justify-between",
                      eff.cls
                    )}>
                      <span className="text-[11px]">
                        Con {disc}% descuento aplicado:
                      </span>
                      <span className="text-[11px] font-semibold">
                        {effectivePct > 0 ? "+" : ""}{effectivePct}% · ₡{effectiveProfit.toLocaleString("en-US")}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}
          </SectionCard>

          {/* ── Categorías ─────────────────────────────────────────── */}
          <SectionCard title="Categorías" id="field-categories" hasError={!!errors.categories}>
            <div className="flex items-start gap-2">
              <Tag size={15} className="text-brand-accent mt-3 shrink-0" />
              <div className="flex-1 flex flex-col gap-2">
                {!catsLoading && categories.length === 0 ? (
                  <p className="text-sm text-ink-400 py-2.5 px-4 rounded-xl
                                border border-dashed border-ink-200 text-center">
                    No hay categorías disponibles
                  </p>
                ) : (
                  <MultiSelect
                    options={categories}
                    selected={categoryIds}
                    onChange={setCategoryIds}
                    placeholder="Selecciona una o más categorías…"
                    error={errors.categories}
                  />
                )}
                <AnimatePresence initial={false}>
                  {isFootball && (
                    <FitTypePicker key="fit" value={fitType} onChange={chooseFit} suggested={nameFit} />
                  )}
                </AnimatePresence>
                <button
                  type="button"
                  onClick={() => navigate("/admin/categories")}
                  className="self-start text-xs text-brand-primary
                             hover:text-[#2e2e2e] transition-colors flex items-center gap-1"
                >
                  <Plus size={12} />
                  Añadir nueva categoría
                </button>
              </div>
            </div>
          </SectionCard>

          {/* ── Variantes ──────────────────────────────────────────── */}
          <SectionCard title="Tallas y stock" id="field-variants" hasError={!!errors.variants}>
            <VariantsSection
              rows={variants}
              onChange={setVariants}
              error={errors.variants}
              sizeKind={productSizeKind(categories.filter((c) => categoryIds.includes(c.id)).map((c) => c.slug))}
            />
          </SectionCard>

          {/* ── Imágenes ───────────────────────────────────────────── */}
          <SectionCard title="Imágenes" id="field-images" hasError={!!errors.images}>
            <ImageUpload
              images={images}
              onChange={setImages}
              error={errors.images}
            />
          </SectionCard>

          {/* ── Actions ────────────────────────────────────────────── */}
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate("/admin/products")}
              className="flex-1 py-3 rounded-xl border border-ink-200 text-sm
                         text-ink-500 hover:border-ink-300 hover:text-brand-dark transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className="flex-1 py-3 rounded-xl bg-brand-primary text-white text-sm
                         font-medium flex items-center justify-center gap-2
                         hover:bg-[#2e2e2e] transition-colors disabled:opacity-60"
            >
              {mutation.isPending && <Loader2 size={15} className="animate-spin" />}
              {isEdit ? "Guardar cambios" : "Crear producto"}
            </button>
          </div>

        </form>
      </main>
    </>
  );
}
