import { useLayoutEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { isCatalogReturn } from "../lib/catalogState";

/**
 * React Router no resetea el scroll al navegar: la posición de la página
 * anterior se arrastra a la siguiente. Saliendo de la home —que es larga— eso
 * dejaba al visitante caído en mitad del catálogo, o directo en el paginador
 * cuando la página destino era más corta y el navegador recortaba el scroll.
 *
 * Se salta al volver al catálogo desde un producto —botón "Volver" o atrás del
 * navegador—: ahí la gracia es caer justo donde estabas.
 */
export default function ScrollToTop() {
  const { pathname, search, state } = useLocation();
  const navigationType = useNavigationType();

  // useLayoutEffect y no useEffect: corre antes del paint, así no se alcanza a
  // ver un frame de la página nueva dibujada a media altura.
  // Solo depende de la URL: el regreso por "atrás" se decide leyendo
  // `catalog_state`, que el catálogo borra al montar. Si se evaluara en cada
  // render, el siguiente lo daría por falso y mandaría la vista arriba.
  useLayoutEffect(() => {
    if (isCatalogReturn(pathname, search, state, navigationType)) return;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, search]);

  return null;
}
