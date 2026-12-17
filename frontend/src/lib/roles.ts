import type { UserRole } from "../context/AuthContext";

type WithRole = { role: UserRole } | null | undefined;

/**
 * admin = dueño: ve todo, incluida la ganancia y el reparto.
 * staff = colaborador: opera el backoffice completo (vender, pedidos,
 *         productos, cobros, guías) pero no ve ganancias ni márgenes, y no
 *         cuenta en el reparto. Se le paga como gasto operativo.
 */
export const isBackoffice = (u: WithRole): boolean => u?.role === "admin" || u?.role === "staff";
export const isOwner      = (u: WithRole): boolean => u?.role === "admin";
