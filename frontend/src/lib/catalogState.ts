import type { NavigationType } from "react-router-dom";

export const CATALOG_STATE_KEY = "catalog_state";

export interface SavedCatalogState {
  page?:          number;
  /** pathname + search: la categoría vive en el path, búsqueda y tallas en la query. */
  path?:          string;
  /** Solo search. Lo dejaban versiones viejas; se lee como respaldo. */
  query?:         string;
  scrollY?:       number;
  filter?:        string;
  search?:        string;
  selectedSizes?: string[];
  selectedFits?:  string[];
  sort?:          string;
}

export function readCatalogState(): SavedCatalogState | null {
  try {
    const raw = sessionStorage.getItem(CATALOG_STATE_KEY);
    return raw ? (JSON.parse(raw) as SavedCatalogState) : null;
  } catch {
    return null;
  }
}

/**
 * ¿Esta navegación es un regreso al catálogo desde un producto?
 * Vale el botón "Volver al catálogo" (`state.restoreScroll`) y también el
 * atrás del navegador/teléfono (POP), pero este último solo si cae en la
 * misma URL que se guardó: un POP a otra categoría no debe heredar su scroll.
 */
export function isCatalogReturn(
  pathname: string,
  search: string,
  state: unknown,
  navigationType: NavigationType,
): boolean {
  if ((state as { restoreScroll?: boolean } | null)?.restoreScroll === true) return true;
  if (navigationType !== "POP") return false;
  return readCatalogState()?.path === pathname + search;
}
