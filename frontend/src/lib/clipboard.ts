/**
 * Copia texto al portapapeles. `navigator.clipboard` solo existe en contextos
 * seguros; en http local o WebViews viejos cae al truco del textarea.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* cae al método viejo */ }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** Teléfono para pegar en Correos, el mensajero o un contacto: "8836-4879". */
export function phoneForCopy(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const local  = digits.length === 11 && digits.startsWith("506") ? digits.slice(3) : digits;
  return local.length === 8 ? `${local.slice(0, 4)}-${local.slice(4)}` : raw.trim();
}
