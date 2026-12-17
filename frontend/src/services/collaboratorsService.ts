import { supabase } from "../lib/supabaseClient";

// Colaboradores (role = 'staff'): ayudan a veces y se les paga cuando se
// quiere, sin sueldo fijo. Cada pago es un gasto operativo ligado a la persona
// (expenses.collaborator_id), así baja la utilidad antes del reparto.

export interface Collaborator {
  id:             string;
  name:           string;
  email:          string;
  total_paid:     number;
  payments_count: number;
  last_paid_at:   string | null;
}

export interface CollaboratorPayment {
  id:              string;
  collaborator_id: string;
  /** Va con el pago: si a la persona se le quitó el acceso, igual se sabe a quién se le pagó. */
  collaborator_name: string;
  amount:          number;
  note:            string | null;
  paid_at:         string;
}

interface RawCollaboratorRow {
  id:             string;
  first_name:     string | null;
  last_name:      string | null;
  email:          string | null;
  total_paid:     number | string | null;
  payments_count: number | string | null;
  last_paid_at:   string | null;
}

interface RawCollaboratorPaymentRow {
  id:      string;
  amount:  number;
  note:    string | null;
  paid_at: string;
  expense: {
    collaborator_id: string;
    collaborator:    { first_name: string | null; last_name: string | null } | null;
  } | null;
}

export async function getCollaborators(): Promise<Collaborator[]> {
  const { data, error } = await supabase.rpc("get_collaborators");
  if (error) throw new Error(error.message);
  return ((data ?? []) as RawCollaboratorRow[]).map((c) => ({
    id:             c.id,
    name:           `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || (c.email ?? "Colaborador"),
    email:          c.email ?? "",
    total_paid:     Number(c.total_paid ?? 0),
    payments_count: Number(c.payments_count ?? 0),
    last_paid_at:   c.last_paid_at,
  }));
}

/** Gasto y pago en una sola transacción (RPC): queda saldado o no queda nada. */
export async function payCollaborator(collaboratorId: string, amount: number, note: string | null): Promise<void> {
  const { error } = await supabase.rpc("pay_collaborator", {
    p_collaborator: collaboratorId,
    p_amount:       amount,
    p_note:         note || null,
  });
  if (error) throw new Error(error.message);
}

/** Pagos a colaboradores; con `collaboratorId`, solo los de esa persona. */
export async function getCollaboratorPayments(collaboratorId?: string): Promise<CollaboratorPayment[]> {
  let query = supabase
    .from("expense_payments")
    .select("id, amount, note, paid_at, expense:expenses!inner ( collaborator_id, collaborator:profiles!collaborator_id ( first_name, last_name ) )")
    .not("expense.collaborator_id", "is", null)
    .order("paid_at", { ascending: false });
  if (collaboratorId) query = query.eq("expense.collaborator_id", collaboratorId);

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data as unknown as RawCollaboratorPaymentRow[]).map((p) => ({
    id:              p.id,
    collaborator_id: p.expense?.collaborator_id ?? "",
    collaborator_name:
      `${p.expense?.collaborator?.first_name ?? ""} ${p.expense?.collaborator?.last_name ?? ""}`.trim() || "Colaborador",
    amount:          p.amount,
    note:            p.note ?? null,
    paid_at:         p.paid_at,
  }));
}
