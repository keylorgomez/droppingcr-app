import { useState, type MouseEvent } from "react";
import { Check, Copy } from "lucide-react";
import { copyText } from "../../lib/clipboard";
import { useToast } from "./Toast";
import { cn } from "../../lib/utils";

/**
 * Copiar con un toque. Detiene la propagación: casi siempre vive dentro de una
 * fila clickeable y copiar no debe abrir el detalle.
 */
export default function CopyButton({
  text, label, toastText, className, size = 14,
}: {
  text: string;
  /** Para lectores de pantalla y el tooltip: "Copiar teléfono". */
  label: string;
  /** Mensaje del toast; por defecto "Copiado". */
  toastText?: string;
  className?: string;
  size?: number;
}) {
  const [done, setDone] = useState(false);
  const { showToast } = useToast();

  async function handleClick(event: MouseEvent) {
    event.stopPropagation();
    event.preventDefault();
    const ok = await copyText(text);
    if (!ok) { showToast("No se pudo copiar", "error"); return; }
    setDone(true);
    showToast(toastText ?? "Copiado", "success");
    setTimeout(() => setDone(false), 1500);
  }

  return (
    <span
      role="button"
      tabIndex={0}
      aria-label={label}
      title={label}
      onClick={handleClick}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") handleClick(e as unknown as MouseEvent); }}
      className={cn(
        "inline-flex items-center justify-center w-7 h-7 rounded-btn text-ink-400 hover:text-ink-900 hover:bg-ink-100 transition-colors cursor-pointer shrink-0",
        className
      )}
    >
      {done ? <Check size={size} strokeWidth={2.2} /> : <Copy size={size} strokeWidth={2} />}
    </span>
  );
}
