import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, UserPlus, ShieldCheck } from "lucide-react";
import Header from "../../components/ui/Header";
import { useToast } from "../../components/ui/Toast";
import { useAuth } from "../../context/AuthContext";
import { getTeam, setCollaborator, type TeamMember } from "../../services/teamService";
import { QUERY_KEYS } from "../../constants/queryKeys";

const inputCls =
  "flex-1 min-w-0 h-11 rounded-btn border border-ink-200 bg-white px-3 text-sm text-ink-900 " +
  "placeholder:text-ink-300 outline-none focus:border-ink-900";

function MemberRow({
  member, isMe, onRemove, removing,
}: {
  member: TeamMember; isMe: boolean; onRemove?: () => void; removing?: boolean;
}) {
  // Quitar pide un segundo toque: sin diálogo del navegador y sin quitar por error.
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink-900 truncate">
          {member.name}{isMe && <span className="text-ink-400 font-normal"> (vos)</span>}
        </p>
        <p className="text-[12px] text-ink-400 truncate">{member.email}</p>
      </div>
      {member.role === "admin" ? (
        <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-ink-500">
          <ShieldCheck size={13} strokeWidth={2} /> Socio
        </span>
      ) : confirming ? (
        <div className="shrink-0 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="h-9 px-3 rounded-btn border border-ink-200 text-[12.5px] text-ink-600"
          >
            No
          </button>
          <button
            type="button"
            onClick={onRemove}
            disabled={removing}
            className="h-9 px-3 rounded-btn bg-red-600 text-white text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-60"
          >
            {removing && <Loader2 size={13} className="animate-spin" />}
            Sí, quitar
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="shrink-0 h-9 px-3 rounded-btn border border-ink-200 text-[12.5px] text-ink-700 hover:border-red-300 hover:text-red-600"
        >
          Quitar acceso
        </button>
      )}
    </div>
  );
}

export default function TeamPage() {
  const navigate      = useNavigate();
  const { user }      = useAuth();
  const { showToast } = useToast();
  const queryClient   = useQueryClient();
  const [email, setEmail] = useState("");

  const { data: team = [], isLoading } = useQuery({ queryKey: QUERY_KEYS.TEAM, queryFn: getTeam });
  const owners        = team.filter((m) => m.role === "admin");
  const collaborators = team.filter((m) => m.role === "staff");

  function refresh() {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TEAM });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.COLLABORATORS });
  }

  const addMutation = useMutation({
    mutationFn: (value: string) => setCollaborator(value, true),
    onSuccess: (name) => {
      refresh();
      setEmail("");
      showToast(`${name} ya es colaborador. Que cierre sesión y vuelva a entrar.`, "success");
    },
    onError: (err) => showToast((err as Error).message, "error"),
  });

  const removeMutation = useMutation({
    mutationFn: (value: string) => setCollaborator(value, false),
    onSuccess: (name) => {
      refresh();
      showToast(`${name} ya no tiene acceso al panel. Sus pagos quedan en el historial.`, "success");
    },
    onError: (err) => showToast((err as Error).message, "error"),
  });

  const trimmed  = email.trim();
  const validish = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);

  return (
    <>
      <Header />
      <main className="max-w-2xl mx-auto px-4 pt-8 pb-16 flex flex-col gap-6">
        <div>
          <button
            onClick={() => navigate(-1)}
            className="flex items-center gap-1.5 text-sm text-ink-400 hover:text-ink-900 transition-colors mb-3"
          >
            <ArrowLeft size={15} strokeWidth={2} />
            Volver
          </button>
          <h1 className="font-semibold text-ink-900 text-2xl">Equipo</h1>
          <p className="text-xs text-ink-400 mt-1">
            Los colaboradores usan todo el panel (vender, pedidos, productos, cobros, guías) pero no ven
            ganancias ni márgenes y no entran al reparto.
          </p>
        </div>

        {/* Agregar */}
        <form
          onSubmit={(e) => { e.preventDefault(); if (validish) addMutation.mutate(trimmed); }}
          className="rounded-card border border-ink-200 bg-white p-4 flex flex-col gap-2"
        >
          <label htmlFor="team-email" className="text-xs font-semibold uppercase tracking-wider text-ink-500">
            Agregar colaborador
          </label>
          <div className="flex gap-2">
            <input
              id="team-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="correo@ejemplo.com"
              className={inputCls}
            />
            <button
              type="submit"
              disabled={!validish || addMutation.isPending}
              className="shrink-0 h-11 px-4 rounded-btn bg-ink-900 text-bone text-sm font-medium flex items-center gap-2 disabled:opacity-50"
            >
              {addMutation.isPending ? <Loader2 size={15} className="animate-spin" /> : <UserPlus size={15} strokeWidth={2} />}
              Agregar
            </button>
          </div>
          <p className="text-[11.5px] text-ink-400">
            La persona tiene que haberse registrado antes en la tienda con ese correo.
          </p>
        </form>

        {/* Colaboradores */}
        <section className="rounded-card border border-ink-200 bg-white px-4 py-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-500 pt-2">
            Colaboradores {collaborators.length > 0 && `(${collaborators.length})`}
          </h2>
          {isLoading ? (
            <div className="h-14 my-2 rounded-btn bg-ink-50 animate-pulse" />
          ) : collaborators.length === 0 ? (
            <p className="text-[13px] text-ink-400 py-4">Todavía no hay colaboradores.</p>
          ) : (
            <div className="divide-y divide-ink-100">
              {collaborators.map((m) => (
                <MemberRow
                  key={m.id}
                  member={m}
                  isMe={m.id === user?.id}
                  removing={removeMutation.isPending && removeMutation.variables === m.email}
                  onRemove={() => removeMutation.mutate(m.email)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Socios */}
        <section className="rounded-card border border-ink-200 bg-white px-4 py-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-500 pt-2">Socios</h2>
          {isLoading ? (
            <div className="h-14 my-2 rounded-btn bg-ink-50 animate-pulse" />
          ) : (
            <div className="divide-y divide-ink-100">
              {owners.map((m) => <MemberRow key={m.id} member={m} isMe={m.id === user?.id} />)}
            </div>
          )}
          <p className="text-[11.5px] text-ink-400 pb-3">
            Ven todo y entran al reparto. Por seguridad, agregar o quitar un socio se hace aparte, no desde aquí.
          </p>
        </section>
      </main>
    </>
  );
}
