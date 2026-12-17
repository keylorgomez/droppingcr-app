// Centralized React Query key registry.
// All useQuery / invalidateQueries calls must reference these constants.

export const QUERY_KEYS = {
  // ── Products ──────────────────────────────────────────────────────────────
  PRODUCTS:                ["products"]                    as const,
  PRODUCT:                 (idOrSlug: string) =>           ["product", idOrSlug]  as const,
  CATEGORIES:              ["categories"]                  as const,
  CATEGORIES_ADMIN:        ["categories-admin"]            as const,
  PRODUCTS_WITH_VARIANTS:  ["products-admin"]              as const,
  ADMIN_PRODUCTS:          ["admin-products-table"]        as const,
  DELIVERED_COUNT:         ["delivered-count"]             as const,
  /** Prefijo de todas las fichas: invalida cualquier PRODUCT(idOrSlug). */
  PRODUCT_ALL:             ["product"]                     as const,

  // ── Orders & Sales (admin) ────────────────────────────────────────────────
  ADMIN_SALES:          ["admin-sales"]            as const,
  ADMIN_ORDERS:         ["admin-orders"]           as const,

  // ── Debts ─────────────────────────────────────────────────────────────────
  GROUPED_DEBTS:        ["grouped-debts"]          as const,

  // ── Payments & Refunds ────────────────────────────────────────────────────
  PAYMENTS_LOG:         ["payments-log"]           as const,
  EXPENSE_PAYMENTS_LOG: ["expense-payments-log"]   as const,
  PAYMENTS_LOG_FULL:    ["payments-log-full"]      as const,
  REFUNDS_LOG:          ["refunds-log"]            as const,
  EXTERNAL_SALES_LOG:   ["external-sales-log"]     as const,
  SPECIAL_ORDERS:       ["special-orders"]         as const,
  SALE_PAYMENTS:        (saleId: string)  => ["sale-payments",  saleId]  as const,
  ORDER_PAYMENTS:       (orderId: string) => ["order-payments", orderId] as const,

  // ── Expenses ──────────────────────────────────────────────────────────────
  EXPENSES:             ["expenses"]               as const,

  // ── Payouts ───────────────────────────────────────────────────────────────
  ADMIN_PAYOUTS:        ["admin-payouts"]          as const,
  ADMIN_USERS:          ["admin-users"]            as const,
  TOTAL_DISTRIBUTED:    ["finance", "distributed"] as const,
  COLLABORATORS:        ["finance", "collaborators"] as const,
  TEAM:                 ["finance", "team"]        as const,
  COLLABORATOR_PAYMENTS: (collaboratorId: string) => ["finance", "collaborator-payments", collaboratorId] as const,

  // ── Dashboard / finanzas ──────────────────────────────────────────────────
  // Todo cuelga de "finance": invalidar FINANCE refresca dashboard y ganancias.
  FINANCE:              ["finance"]                as const,
  FINANCE_SUMMARY:      (period: string) =>        ["finance", "summary", period] as const,
  DASH_AREA:            (period: string) =>        ["finance", "area",    period] as const,
  STALE_INVENTORY:      ["finance", "stale"]       as const,
  DASH_TOP:             (period: string) =>        ["finance", "top",     period] as const,
  DASH_PIE:             (period: string) =>        ["finance", "pie",     period] as const,

  // ── User ──────────────────────────────────────────────────────────────────
  MY_ORDERS:            (userId: string) =>        ["my-orders",  userId] as const,
  MY_SPECIAL_ORDERS:    (userId: string) =>        ["my-orders",  userId, "encargos"] as const,
  MY_PAYOUTS:           (userId: string) =>        ["my-payouts", userId] as const,
} as const;
