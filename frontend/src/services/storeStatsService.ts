import { supabase } from "../lib/supabaseClient";

/**
 * Pedidos entregados en total, para la prueba social de la tienda. Devuelve
 * null si la función todavía no existe en la base (migración sin aplicar) o
 * falla: la tienda simplemente no muestra el dato.
 */
export async function getDeliveredCount(): Promise<number | null> {
  const { data, error } = await supabase.rpc("public_delivered_count");
  if (error || typeof data !== "number") return null;
  return data;
}

/** 356 → "+350": redondeado hacia abajo para no prometer de más. */
export function deliveredLabel(count: number | null | undefined): string | null {
  if (!count || count < 50) return null;
  const step = count >= 1000 ? 100 : 50;
  return `+${(Math.floor(count / step) * step).toLocaleString("en-US")}`;
}
