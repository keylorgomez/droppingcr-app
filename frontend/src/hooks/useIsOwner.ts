import { useAuth } from "../context/AuthContext";
import { isOwner } from "../lib/roles";

/** Dueño = ve costos de negocio, márgenes y ganancia. El colaborador no. */
export function useIsOwner(): boolean {
  const { user } = useAuth();
  return isOwner(user);
}
