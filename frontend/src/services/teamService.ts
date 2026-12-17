import { supabase } from "../lib/supabaseClient";

export interface TeamMember {
  id:    string;
  name:  string;
  email: string;
  role:  "admin" | "staff";
}

interface RawTeamRow {
  id:         string;
  first_name: string | null;
  last_name:  string | null;
  email:      string | null;
  role:       string;
}

export async function getTeam(): Promise<TeamMember[]> {
  const { data, error } = await supabase.rpc("get_team");
  if (error) throw new Error(error.message);
  return ((data ?? []) as RawTeamRow[]).map((m) => ({
    id:    m.id,
    name:  `${m.first_name ?? ""} ${m.last_name ?? ""}`.trim() || (m.email ?? "Sin nombre"),
    email: m.email ?? "",
    role:  m.role === "admin" ? "admin" : "staff",
  }));
}

/**
 * Da o quita el rol de colaborador a la cuenta con ese correo (tiene que estar
 * registrada). Los socios no se tocan: la base lo rechaza. Devuelve el nombre.
 */
export async function setCollaborator(email: string, active: boolean): Promise<string> {
  const { data, error } = await supabase.rpc("set_collaborator", { p_email: email, p_active: active });
  if (error) throw new Error(error.message);
  return data as string;
}
