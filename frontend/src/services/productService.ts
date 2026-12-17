import { supabase } from "../lib/supabaseClient";
import { NEW_BADGE_DAYS, STALE_SOLD_OUT_DAYS } from "../constants/domain";
import type { FitType } from "../lib/fitType";
import { isShoeProduct, compareSizes } from "../lib/sizes";

// ── Types ──────────────────────────────────────────────────────────────────

export interface Category {
  id: string;
  name: string;
  slug: string;
}

export interface ProductImage {
  id: string;
  image_url: string;
  is_primary: boolean;
  display_order: number;
}

export interface ProductVariant {
  id: string;
  size: string;
  stock: number;
  is_reserved: boolean;
}

export interface ProductDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  price_purchase: number;
  price_sale: number;
  discount_percentage: number;
  is_active: boolean;
  is_new: boolean;
  is_featured: boolean;
  /** Versión de una camiseta de fútbol (opcional). */
  fit_type: FitType | null;
  /** Archivado: tenía ventas y se "eliminó". No sale en el catálogo. */
  archived_at: string | null;
  new_since: string | null;
  created_at: string;
  categories: Category[];
  images: ProductImage[];
  variants: ProductVariant[];
}

export interface CatalogProduct {
  id: string;
  name: string;
  slug: string;
  price_sale: number;
  discount_percentage: number;
  image_url: string;
  images: string[];
  category: string;
  categories: { name: string; slug: string }[];
  sizes: string[];
  is_new: boolean;
  is_featured: boolean;
  fit_type: FitType | null;
  is_sold_out: boolean;
  /** Queda una sola unidad en total: la tarjeta lo dice. */
  is_last_piece: boolean;
  /** Archivado (tenía ventas y se eliminó). Solo lo ve el admin. */
  is_archived: boolean;
  /** Agotado hace más de STALE_SOLD_OUT_DAYS. Solo lo ve el admin. */
  is_stale: boolean;
  /** Sale en el catálogo: ni archivado ni agotado hace mucho. */
  is_listed: boolean;
  is_reserved: boolean;
  is_active: boolean;
}

/**
 * Orden de la grilla, de más a menos vendible.
 *
 * Apartada va **antes** que agotada: las dos tienen stock 0, pero una apartada
 * sigue siendo una venta viva —puede caerse el apartado— y una agotada no.
 * Antes compartían posición y se veían igual, que era justo la confusión.
 *
 * Ojo con el orden de los `if`: `is_reserved` implica `is_sold_out`, así que
 * hay que preguntar por la apartada primero o nunca se distingue.
 */
export function catalogSortRank(product: CatalogProduct): number {
  if (product.is_reserved)             return 3;
  if (product.is_sold_out)             return 4;
  if (product.is_new)                  return 0;
  if (product.discount_percentage > 0) return 1;
  return 2;
}

/**
 * Lo que cuenta como oferta para la página de Descuentos y sus accesos: con
 * descuento **y** con stock. Una agotada rebajada es una oferta que no se puede
 * comprar, y quien entra a buscar ofertas solo encontraba frustración.
 */
export function isBuyableDeal(product: CatalogProduct): boolean {
  return product.discount_percentage > 0 && !product.is_sold_out;
}

export interface ProductInput {
  name: string;
  slug: string;
  description: string | null;
  price_purchase: number;
  price_sale: number;
  discount_percentage: number;
  is_active: boolean;
  is_new: boolean;
  is_featured: boolean;
  fit_type: FitType | null;
  new_since: string | null;
  category_ids: string[];
  images: { image_url: string; is_primary: boolean; display_order: number }[];
  variants: { size: string; stock: number }[];
}

// ── Raw Supabase row types (internal) ────────────────────────────────────

interface RawImageRow {
  image_url:     string;
  is_primary:    boolean;
  display_order: number;
}

interface RawProductRow {
  id:                  string;
  name:                string;
  slug:                string;
  price_sale:          number;
  discount_percentage: number;
  is_new:              boolean;
  new_since:           string | null;
  is_active:           boolean;
  is_featured:         boolean;
  fit_type:            FitType | null;
  archived_at:         string | null;
  sold_out_at:         string | null;
  product_images:      RawImageRow[];
  product_variants:    Array<{ stock: number; size: string; is_reserved: boolean }>;
  product_categories:  Array<{ categories: { name: string; slug: string } | null }>;
}

interface RawProductWithVariantsRow {
  id:             string;
  name:           string;
  price_sale:     number;
  price_purchase: number;
  discount_percentage: number | null;
  product_images:   RawImageRow[];
  product_variants: Array<{ id: string; size: string; stock: number }>;
  product_categories?: Array<{ categories: { slug: string } | null }>;
}

// ── Helpers ────────────────────────────────────────────────────────────────

function flattenCategories(
  productCategories: Array<{ categories: Category | Category[] | null }>
): Category[] {
  return (productCategories ?? [])
    .map((pc) => pc.categories)
    .filter(Boolean) as Category[];
}

/** Whether the "NUEVO" badge should still show, given when it was activated. */
function isWithinNewBadgeWindow(isNew: boolean, newSince: string | null): boolean {
  if (!isNew || !newSince) return false;
  const elapsedMs = Date.now() - new Date(newSince).getTime();
  return elapsedMs < NEW_BADGE_DAYS * 24 * 60 * 60 * 1000;
}

// ── Queries ────────────────────────────────────────────────────────────────

export async function getProducts(includeHidden = false): Promise<CatalogProduct[]> {
  let query = supabase
    .from("products")
    .select(`
      id, name, slug, price_sale, discount_percentage, is_new, new_since, is_active, is_featured, fit_type,
      archived_at, sold_out_at,
      product_images ( image_url, is_primary, display_order ),
      product_variants ( stock, size, is_reserved ),
      product_categories ( categories ( name, slug ) )
    `)
    .order("created_at", { ascending: false });

  // El visitante no recibe lo archivado ni lo agotado hace más de 3 meses: así
  // el catálogo no se llena de páginas de agotados. El admin recibe todo.
  const staleCutoff = new Date(Date.now() - STALE_SOLD_OUT_DAYS * 24 * 60 * 60 * 1000).toISOString();
  if (!includeHidden) {
    query = query
      .eq("is_active", true)
      .is("archived_at", null)
      .or(`sold_out_at.is.null,sold_out_at.gt.${staleCutoff}`);
  }

  const { data, error } = await query;

  if (error) throw new Error(error.message);

  return (data as unknown as RawProductRow[]).map((p) => {
    // Primary image always first, then rest by display_order
    const images = [...(p.product_images ?? [])].sort((imgA, imgB) => {
      if (imgA.is_primary !== imgB.is_primary) return imgA.is_primary ? -1 : 1;
      return imgA.display_order - imgB.display_order;
    });

    const primaryImage = images[0];
    const totalStock   = (p.product_variants ?? []).reduce(
      (sum, variant) => sum + variant.stock, 0
    );
    const anyReserved = (p.product_variants ?? []).some((variant) => variant.is_reserved);
    // De menor a mayor (S · M · L · XL): en la base vienen en el orden en que
    // se cargaron, y la tarjeta mostraba "XL · L · M · S".
    const sizes: string[] = [
      ...new Set<string>(
        (p.product_variants ?? [])
          .filter((variant) => variant.stock > 0)
          .map((variant) => variant.size)
      ),
    ].sort(compareSizes);
    const productCategories = (p.product_categories ?? [])
      .map((pc) => pc.categories)
      .filter(Boolean)
      .map((cat) => ({ name: cat!.name, slug: cat!.slug }));

    const isArchived = p.archived_at !== null;
    const isStale    = totalStock === 0 && !anyReserved && p.sold_out_at !== null && p.sold_out_at < staleCutoff;

    return {
      id:                  p.id,
      name:                p.name,
      slug:                p.slug,
      price_sale:          p.price_sale,
      discount_percentage: p.discount_percentage,
      image_url:           primaryImage?.image_url ?? "",
      images:              images.map((img) => img.image_url),
      category:            productCategories[0]?.name ?? "",
      categories:          productCategories,
      sizes,
      is_new:              isWithinNewBadgeWindow(p.is_new ?? false, p.new_since),
      is_featured:         p.is_featured ?? false,
      // La versión solo aplica a fútbol.
      fit_type:            productCategories.some((cat) => cat.slug === "futbol") ? p.fit_type ?? null : null,
      is_sold_out:         totalStock === 0,
      is_last_piece:       totalStock === 1,
      is_reserved:         totalStock === 0 && anyReserved,
      is_archived:         isArchived,
      is_stale:            isStale,
      is_listed:           !isArchived && !isStale,
      is_active:           p.is_active ?? true,
    };
  });
}

export async function getCategories(): Promise<Category[]> {
  const { data, error } = await supabase
    .from("categories")
    .select("id, name, slug")
    .order("name");

  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getProductBySlug(slug: string): Promise<ProductDetail> {
  const { data, error } = await supabase
    .from("products")
    .select(`
      id, name, slug, description,
      price_purchase, price_sale, discount_percentage,
      is_active, is_new, is_featured, fit_type, archived_at, new_since, created_at,
      images: product_images ( id, image_url, is_primary, display_order ),
      variants: product_variants ( id, size, stock, is_reserved ),
      product_categories ( categories ( id, name, slug ) )
    `)
    .eq("slug", slug)
    .eq("is_active", true)
    .single();

  if (error) throw new Error(error.message);
  if (!data)  throw new Error(`Producto "${slug}" no encontrado.`);

  const images = [...(data.images ?? [])].sort(
    (a, b) => a.display_order - b.display_order
  );

  return {
    ...data,
    is_new:     isWithinNewBadgeWindow(data.is_new, data.new_since),
    images,
    categories: flattenCategories(data.product_categories ?? []),
  } as ProductDetail;
}

export async function getProductById(id: string): Promise<ProductDetail> {
  const { data, error } = await supabase
    .from("products")
    .select(`
      id, name, slug, description,
      price_purchase, price_sale, discount_percentage,
      is_active, is_new, is_featured, fit_type, archived_at, new_since, created_at,
      images: product_images ( id, image_url, is_primary, display_order ),
      variants: product_variants ( id, size, stock, is_reserved ),
      product_categories ( categories ( id, name, slug ) )
    `)
    .eq("id", id)
    .single();

  if (error) throw new Error(error.message);
  if (!data)  throw new Error("Producto no encontrado.");

  const images = [...(data.images ?? [])].sort(
    (a, b) => a.display_order - b.display_order
  );

  return {
    ...data,
    is_new:     isWithinNewBadgeWindow(data.is_new, data.new_since),
    images,
    categories: flattenCategories(data.product_categories ?? []),
  } as ProductDetail;
}

// ── Inventory-focused update (preserves variant IDs for sale tracking) ─────

export interface InventoryUpdate {
  name:                string;
  description:         string | null;
  price_purchase:      number;
  price_sale:          number;
  discount_percentage: number;
  is_active:           boolean;
  is_new:              boolean;
  is_featured:         boolean;
  fit_type:            FitType | null;
  new_since:           string | null;
  category_ids: string[];
  /** `loaded_stock`: el stock que había cuando se abrió el formulario. */
  variants: { id?: string; size: string; stock: number; loaded_stock?: number }[];
  images:   { image_url: string; is_primary: boolean; display_order: number }[];
}

export async function updateProductInventory(
  productId: string,
  data: InventoryUpdate
): Promise<void> {
  if (data.is_featured) await clearFeatured(productId);

  const { error } = await supabase
    .from("products")
    .update({
      name:                data.name,
      description:         data.description,
      price_purchase:      data.price_purchase,
      price_sale:          data.price_sale,
      discount_percentage: data.discount_percentage,
      is_active:           data.is_active,
      is_new:              data.is_new,
      is_featured:         data.is_featured,
      fit_type:            data.fit_type,
      new_since:           data.new_since,
    })
    .eq("id", productId);

  if (error) throw new Error(error.message);

  // Sync categories: wipe + re-insert
  await supabase.from("product_categories").delete().eq("product_id", productId);
  if (data.category_ids.length) {
    const { error: catError } = await supabase
      .from("product_categories")
      .insert(data.category_ids.map((cid) => ({ product_id: productId, category_id: cid })));
    if (catError) throw new Error(catError.message);
  }

  // Sync images: wipe + re-insert
  await supabase.from("product_images").delete().eq("product_id", productId);
  if (data.images.length) {
    const { error: imgError } = await supabase
      .from("product_images")
      .insert(data.images.map((img) => ({ ...img, product_id: productId })));
    if (imgError) throw new Error(imgError.message);
  }

  const conflicts: string[] = [];
  for (const v of data.variants) {
    if (v.id) {
      // Stock sin tocar en el formulario: no se escribe. Así una venta que
      // entró mientras se editaba el nombre o las fotos no se "deshace".
      const touched = v.loaded_stock === undefined || v.stock !== v.loaded_stock;
      let query = supabase
        .from("product_variants")
        .update(touched ? { size: v.size, stock: v.stock } : { size: v.size })
        .eq("id", v.id);
      // Si se cambió, solo vale si nadie lo movió mientras tanto.
      if (touched && v.loaded_stock !== undefined) query = query.eq("stock", v.loaded_stock);
      const { data: updated, error: variantError } = await query.select("id");
      if (variantError) throw new Error(variantError.message);
      if (!updated?.length) conflicts.push(v.size);
    } else {
      const { error: variantError } = await supabase
        .from("product_variants")
        .insert({ product_id: productId, size: v.size, stock: v.stock });
      if (variantError) throw new Error(variantError.message);
    }
  }

  if (conflicts.length) {
    throw new Error(
      `El stock de la talla ${conflicts.join(", ")} cambió mientras editabas (se vendió o apartó). ` +
      "Lo demás se guardó; revisá el stock actual y volvé a ajustarlo."
    );
  }
}

/**
 * "Eliminar": si el producto nunca se vendió se borra; si tiene ventas se
 * archiva (sale del catálogo y el historial de ventas queda intacto).
 */
export async function deleteProduct(productId: string): Promise<"deleted" | "archived"> {
  const { data, error } = await supabase.rpc("delete_or_archive_product", { p_id: productId });
  if (error) throw new Error(error.message);
  return data === "archived" ? "archived" : "deleted";
}

/** Vuelve a poner en el catálogo un producto archivado. */
export async function restoreProduct(productId: string): Promise<void> {
  const { error } = await supabase.rpc("restore_product", { p_id: productId });
  if (error) throw new Error(error.message);
}

export async function deleteVariant(variantId: string): Promise<void> {
  const { error } = await supabase
    .from("product_variants")
    .delete()
    .eq("id", variantId);
  if (error) throw new Error(error.message);
}

// ── Products with variants (for admin order creation) ─────────────────────

export interface ProductWithVariants {
  id: string;
  name: string;
  /** Precio de lista. El que se cobra sale de `discountedPrice()`. */
  price_sale: number;
  discount_percentage: number;
  price_purchase: number;
  image_url: string;
  variants: { id: string; size: string; stock: number }[];
  /** Tenis: el envío solo puede ser por Correos. */
  is_shoe: boolean;
}

export async function getProductsWithVariants(): Promise<ProductWithVariants[]> {
  const { data, error } = await supabase
    .from("products")
    .select(`
      id, name, price_sale, price_purchase, discount_percentage,
      product_images ( image_url, is_primary, display_order ),
      product_variants ( id, size, stock ),
      product_categories ( categories ( slug ) )
    `)
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);

  return ((data ?? []) as unknown as RawProductWithVariantsRow[])
    .map((p) => {
      const images = [...(p.product_images ?? [])].sort((imgA, imgB) => {
        if (imgA.is_primary !== imgB.is_primary) return imgA.is_primary ? -1 : 1;
        return imgA.display_order - imgB.display_order;
      });
      return {
        id:             p.id,
        name:           p.name,
        price_sale:     p.price_sale,
        discount_percentage: p.discount_percentage ?? 0,
        price_purchase: p.price_purchase ?? 0,
        image_url:      images[0]?.image_url ?? "",
        is_shoe:        isShoeProduct((p.product_categories ?? []).map((pc) => pc.categories?.slug ?? "")),
        variants:       (p.product_variants ?? [])
          .filter((variant) => variant.stock > 0)
          .map((variant) => ({ id: variant.id, size: variant.size, stock: variant.stock })),
      };
    })
    .filter((p) => p.variants.length > 0); // excluir productos agotados
}

/**
 * Deja una sola pieza destacada. El índice parcial `products_single_featured`
 * rechaza una segunda, así que hay que apagar la anterior antes de encender la
 * nueva; `exceptId` evita un update redundante sobre la misma fila.
 */
async function clearFeatured(exceptId?: string): Promise<void> {
  let query = supabase.from("products").update({ is_featured: false }).eq("is_featured", true);
  if (exceptId) query = query.neq("id", exceptId);
  const { error } = await query;
  if (error) throw new Error(error.message);
}

// ── Mutations ──────────────────────────────────────────────────────────────

export async function createProduct(input: ProductInput): Promise<string> {
  if (input.is_featured) await clearFeatured();

  const { data: product, error: productError } = await supabase
    .from("products")
    .insert({
      name:                input.name,
      slug:                input.slug,
      description:         input.description,
      price_purchase:      input.price_purchase,
      price_sale:          input.price_sale,
      discount_percentage: input.discount_percentage,
      is_active:           input.is_active,
      is_new:              input.is_new,
      is_featured:         input.is_featured,
      fit_type:            input.fit_type,
      new_since:           input.new_since,
    })
    .select("id")
    .single();

  if (productError) throw new Error(productError.message);
  const productId = product.id;

  if (input.category_ids.length) {
    const { error } = await supabase
      .from("product_categories")
      .insert(input.category_ids.map((cid) => ({ product_id: productId, category_id: cid })));
    if (error) throw new Error(error.message);
  }

  if (input.images.length) {
    const { error } = await supabase
      .from("product_images")
      .insert(input.images.map((img) => ({ ...img, product_id: productId })));
    if (error) throw new Error(error.message);
  }

  if (input.variants.length) {
    const { error } = await supabase
      .from("product_variants")
      .insert(input.variants.map((v) => ({ ...v, product_id: productId })));
    if (error) throw new Error(error.message);
  }

  return productId;
}

export async function updateProduct(id: string, input: ProductInput): Promise<void> {
  if (input.is_featured) await clearFeatured(id);

  const { error: productError } = await supabase
    .from("products")
    .update({
      name:                input.name,
      slug:                input.slug,
      description:         input.description,
      price_purchase:      input.price_purchase,
      price_sale:          input.price_sale,
      discount_percentage: input.discount_percentage,
      is_active:           input.is_active,
      is_new:              input.is_new,
      is_featured:         input.is_featured,
      fit_type:            input.fit_type,
      new_since:           input.new_since,
    })
    .eq("id", id);

  if (productError) throw new Error(productError.message);

  // Sync categories: wipe + re-insert
  await supabase.from("product_categories").delete().eq("product_id", id);
  if (input.category_ids.length) {
    const { error } = await supabase
      .from("product_categories")
      .insert(input.category_ids.map((cid) => ({ product_id: id, category_id: cid })));
    if (error) throw new Error(error.message);
  }

  // Sync images: wipe + re-insert
  await supabase.from("product_images").delete().eq("product_id", id);
  if (input.images.length) {
    const { error } = await supabase
      .from("product_images")
      .insert(input.images.map((img) => ({ ...img, product_id: id })));
    if (error) throw new Error(error.message);
  }

  // Sync variants: wipe + re-insert
  await supabase.from("product_variants").delete().eq("product_id", id);
  if (input.variants.length) {
    const { error } = await supabase
      .from("product_variants")
      .insert(input.variants.map((v) => ({ ...v, product_id: id })));
    if (error) throw new Error(error.message);
  }
}

// ── Tabla de productos del admin ───────────────────────────────────────────

export interface AdminProductRow {
  id: string;
  name: string;
  slug: string;
  price_sale: number;
  price_purchase: number;
  discount_percentage: number;
  is_active: boolean;
  /** El check de "Nuevo" (puede estar puesto pero ya vencido). */
  is_new: boolean;
  /** Hasta cuándo se muestra el badge; null si no está activo. */
  new_until: string | null;
  is_archived: boolean;
  image_url: string;
  categories: { name: string; slug: string }[];
  total_stock: number;
  is_reserved: boolean;
  created_at: string;
}

interface RawAdminProductRow {
  id: string;
  name: string;
  slug: string;
  price_sale: number;
  price_purchase: number | null;
  discount_percentage: number | null;
  is_active: boolean | null;
  is_new: boolean | null;
  new_since: string | null;
  archived_at: string | null;
  created_at: string;
  product_images: RawImageRow[];
  product_variants: Array<{ stock: number; is_reserved: boolean }>;
  product_categories: Array<{ categories: { name: string; slug: string } | null }>;
}

/** Todo el inventario, oculto y archivado incluido: es la única vista donde se edita lo que no sale en la tienda. */
export async function getAdminProducts(): Promise<AdminProductRow[]> {
  const { data, error } = await supabase
    .from("products")
    .select(`
      id, name, slug, price_sale, price_purchase, discount_percentage, is_active, is_new, new_since,
      archived_at, created_at,
      product_images ( image_url, is_primary, display_order ),
      product_variants ( stock, is_reserved ),
      product_categories ( categories ( name, slug ) )
    `)
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);

  const badgeMs = NEW_BADGE_DAYS * 24 * 60 * 60 * 1000;
  return (data as unknown as RawAdminProductRow[]).map((p) => {
    const images = [...(p.product_images ?? [])].sort((imgA, imgB) => {
      if (imgA.is_primary !== imgB.is_primary) return imgA.is_primary ? -1 : 1;
      return imgA.display_order - imgB.display_order;
    });
    const totalStock = (p.product_variants ?? []).reduce((sum, v) => sum + v.stock, 0);
    const newUntil = p.is_new && p.new_since
      ? new Date(new Date(p.new_since).getTime() + badgeMs).toISOString()
      : null;
    return {
      id:                  p.id,
      name:                p.name,
      slug:                p.slug,
      price_sale:          p.price_sale,
      price_purchase:      p.price_purchase ?? 0,
      discount_percentage: p.discount_percentage ?? 0,
      is_active:           p.is_active ?? true,
      is_new:              p.is_new ?? false,
      new_until:           newUntil,
      is_archived:         p.archived_at !== null,
      image_url:           images[0]?.image_url ?? "",
      categories:          (p.product_categories ?? [])
        .map((pc) => pc.categories)
        .filter((cat): cat is { name: string; slug: string } => cat !== null),
      total_stock:         totalStock,
      is_reserved:         totalStock === 0 && (p.product_variants ?? []).some((v) => v.is_reserved),
      created_at:          p.created_at,
    };
  });
}

export interface ProductQuickPatch {
  price_sale?: number;
  discount_percentage?: number;
  is_active?: boolean;
  /** true enciende el badge desde hoy (también sirve para renovarlo). */
  is_new?: boolean;
}

/** Edición rápida de uno o varios productos sin pasar por el formulario completo. */
export async function updateProductsQuick(ids: string[], patch: ProductQuickPatch): Promise<void> {
  if (!ids.length) return;
  const update: Record<string, unknown> = { ...patch };
  if (patch.is_new === true) update.new_since = new Date().toISOString();
  const { error } = await supabase.from("products").update(update).in("id", ids);
  if (error) throw new Error(error.message);
}

/** Porcentaje entero que deja el precio de lista lo más cerca posible del precio final pedido. */
export function discountForFinalPrice(priceSale: number, finalPrice: number): number {
  if (priceSale <= 0 || finalPrice >= priceSale) return 0;
  return Math.min(99, Math.max(0, Math.round((1 - finalPrice / priceSale) * 100)));
}

/**
 * "Dejar en ₡10,000": calcula el % de cada pieza a partir de su precio de
 * lista. Las que ya cuestan eso o menos se saltan en vez de subirles el precio.
 * Devuelve cuántas se saltaron.
 */
export async function applyFinalPrice(
  items: { id: string; price_sale: number }[],
  finalPrice: number
): Promise<number> {
  const byDiscount = new Map<number, string[]>();
  let skipped = 0;
  for (const item of items) {
    const discount = discountForFinalPrice(item.price_sale, finalPrice);
    if (discount === 0) { skipped++; continue; }
    byDiscount.set(discount, [...(byDiscount.get(discount) ?? []), item.id]);
  }
  for (const [discount, ids] of byDiscount) {
    await updateProductsQuick(ids, { discount_percentage: discount });
  }
  return skipped;
}
