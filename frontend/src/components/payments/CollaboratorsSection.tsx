import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HandCoins, Loader2, X } from "lucide-react";
import MoneyInput from "../ui/MoneyInput";
import { useToast } from "../ui/Toast";
import {
  getCollaborators, getCollaboratorPayments, payCollaborator, type Collaborator,
} from "../../services/collaboratorsService";
import { QUERY_KEYS } from "../../constants/queryKeys";
import { fmt, formatDate } from "../../lib/formatters";

const inputCls =
  "w-full h-11 rounded-btn border border-ink-200 bg-white px-3 text-sm text-ink-900 " +
  "placeholder:text-ink-300 outline-none focus:border-ink-900";

function PayModal({ collaborator, onClose }: { collaborator: Collaborator; onClose: () => void }) {
  const queryClient   = useQueryClient();
  const { showToast } = useToast();
  const [amount, setAmount] = useState("");
  const [note,   setNote]   = useState("");
  const parsed = Number(amount) || 0;

  const mutation = useMutation({
    mutationFn: () => payCollaborator(collaborator.id, parsed, note.trim() || null),
    onSuccess: () => {
      // Es un gasto operativo: cambia utilidad, caja, gastos y movimientos.
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.FINANCE });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EXPENSES });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EXPENSE_PAYMENTS_LOG });
      showToast(`Pago de ${fmt(parsed)} a ${collaborator.name} registrado`, "success");
      onClose();
    },
    onError: (err) => showToast((err as Error).message, "error"),
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink-950/55 backdrop-blur-sm px-4 pb-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <form
        onSubmit={(e) => { e.preventDefault(); if (parsed > 0) mutation.mutate(); }}
        className="w-full max-w-md bg-bone rounded-card shadow-lift p-5 flex flex-col gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-ink-900 text-base">Pagar a {collaborator.name}</h2>
            <p className="text-[12px] text-ink-500 mt-0.5">
              Queda como gasto operativo: baja la utilidad antes de repartir.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="text-ink-400 hover:text-ink-900">
            <X size={20} />
          </button>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-ink-500 uppercase tracking-wider">Monto (₡)</span>
          <MoneyInput value={amount} onChange={setAmount} placeholder="0" className={`${inputCls} tnum`} required />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-ink-500 uppercase tracking-wider">
            ¿Por qué? <span className="normal-case text-ink-400">(opcional)</span>
          </span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ej: ayudó el sábado empacando pedidos"
            className={inputCls}
          />
        </label>

        <button
          type="submit"
          disabled={mutation.isPending || parsed <= 0}
          className="h-11 rounded-btn bg-ink-900 text-bone text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {mutation.isPending && <Loader2 size={15} className="animate-spin" />}
          Registrar pago{parsed > 0 ? ` de ${fmt(parsed)}` : ""}
        </button>
      </form>
    </div>
  );
}

/**
 * Colaboradores en Ganancias: no entran al reparto, se les paga cuando se
 * quiere. Solo se muestra si hay alguno.
 */
export default function CollaboratorsSection() {
  const [paying, setPaying] = useState<Collaborator | null>(null);

  const { data: collaborators = [] } = useQuery({
    queryKey: QUERY_KEYS.COLLABORATORS,
    queryFn:  getCollaborators,
  });
  const { data: payments = [] } = useQuery({
    queryKey: QUERY_KEYS.COLLABORATOR_PAYMENTS("all"),
    queryFn:  () => getCollaboratorPayments(),
    enabled:  collaborators.length > 0,
  });

  if (collaborators.length === 0) return null;

  return (
    <section className="rounded-card border border-ink-200 bg-white p-4 mb-6 flex flex-col gap-3">
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-500 flex items-center gap-1.5">
          <HandCoins size={14} strokeWidth={2} /> Colaboradores
        </h2>
        <p className="text-[12px] text-ink-400 mt-1">
          Ayudan a veces y no entran al reparto. Lo que se les paga va a gastos operativos.{" "}
          <Link to="/admin/equipo" className="underline underline-offset-2 text-ink-600 hover:text-ink-900">Agregar o quitar</Link>
        </p>
      </div>

      <div className="flex flex-col divide-y divide-ink-100">
        {collaborators.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink-900 truncate">{c.name}</p>
              <p className="text-[11.5px] text-ink-400 tnum">
                {c.payments_count === 0
                  ? "Sin pagos todavía"
                  : `${fmt(c.total_paid)} en ${c.payments_count} ${c.payments_count === 1 ? "pago" : "pagos"} · último ${formatDate(c.last_paid_at!)}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPaying(c)}
              className="shrink-0 h-9 px-3 rounded-btn bg-ink-900 text-bone text-[13px] font-medium"
            >
              Pagar
            </button>
          </div>
        ))}
      </div>

      {payments.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-[12.5px] text-ink-600 hover:text-ink-900 select-none">
            Historial de pagos ({payments.length})
          </summary>
          <div className="mt-2 flex flex-col divide-y divide-ink-50">
            {payments.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 py-2 text-[12.5px]">
                <div className="min-w-0">
                  <p className="text-ink-700 truncate">
                    {p.collaborator_name} · {formatDate(p.paid_at)}
                  </p>
                  {p.note && <p className="text-ink-400 truncate">{p.note}</p>}
                </div>
                <span className="font-semibold text-ink-900 tnum shrink-0">{fmt(p.amount)}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      {paying && <PayModal collaborator={paying} onClose={() => setPaying(null)} />}
    </section>
  );
}
