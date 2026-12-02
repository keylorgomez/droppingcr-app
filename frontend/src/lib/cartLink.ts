import type { Carrier } from "../config/shipping";

/**
 * El carrito del cliente viaja en el WhatsApp como un link al admin. Al
 * tocarlo, "Nuevo pedido" se abre con piezas, tallas y dirección ya cargadas:
 * antes había que volver a buscar cada pieza a mano a partir del mensaje.
 *
 * No hay tabla de por medio: el pedido va codificado en el link. Solo lleva
 * ids de variante y la zona, nada que no esté ya en el mensaje, y quien no es
 * admin no puede abrir `/admin/pedidos`.
 */
export const CART_LINK_PARAM = "carrito";

export interface CartLink {
  items:    { variantId: string; qty: number }[];
  province: string;
  canton:   string;
  district: string;
  carrier:  Carrier | null;
  payment:  string;
}

interface Packed {
  i: [string, number][];
  p?: string; c?: string; d?: string; k?: Carrier | null; m?: string;
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(code: string): string {
  const b64 = code.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(binary, (ch) => ch.charCodeAt(0)));
}

export function encodeCartLink(link: CartLink): string {
  const packed: Packed = {
    i: link.items.map((item) => [item.variantId, item.qty]),
    p: link.province || undefined,
    c: link.canton || undefined,
    d: link.district || undefined,
    k: link.carrier ?? undefined,
    m: link.payment || undefined,
  };
  return toBase64Url(JSON.stringify(packed));
}

export function decodeCartLink(code: string): CartLink | null {
  try {
    const packed = JSON.parse(fromBase64Url(code)) as Packed;
    if (!Array.isArray(packed.i)) return null;
    const items = packed.i
      .filter((entry) => typeof entry?.[0] === "string" && Number(entry[1]) > 0)
      .map(([variantId, qty]) => ({ variantId, qty: Math.floor(Number(qty)) }));
    if (!items.length) return null;
    return {
      items,
      province: packed.p ?? "",
      canton:   packed.c ?? "",
      district: packed.d ?? "",
      carrier:  packed.k === "mensajero" || packed.k === "correos" ? packed.k : null,
      payment:  packed.m ?? "",
    };
  } catch {
    return null;
  }
}
