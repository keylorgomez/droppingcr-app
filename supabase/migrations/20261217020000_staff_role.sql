-- Colaborador (role = 'staff'): opera todo el backoffice, pero no ve Ganancias
-- ni el reparto y no cuenta como socio. Se le paga como gasto operativo.
--
--   is_admin_user(uid)  → admin o staff  (los ~40 chequeos operativos)
--   is_owner_user(uid)  → solo admin     (reparto, roles, colaboradores)

-- ── 1. Dueño ────────────────────────────────────────────────────────────────
create or replace function public.is_owner_user(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from profiles where id = uid and role = 'admin');
$$;

-- ── 2. Los chequeos operativos con "role = 'admin'" pasan a admin o staff ───
-- is_admin_user y las búsquedas por teléfono se crearon en parte a mano en el
-- dashboard; se reescriben desde su definición real en vez de adivinarla.
do $$
declare
  r   record;
  def text;
  pat constant text := 'role\s*=\s*''admin''(::[a-z_."]+)?';
begin
  for r in
    select p.oid
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosrc ~ pat
       -- Lista cerrada: una función que use role = 'admin' para elegir personas
       -- (avisar a admins, contar socios) no debe empezar a incluir staff.
       and p.proname in ('is_admin_user', 'lookup_customer_by_phone', 'lookup_customer_profile_by_phone')
  loop
    def := regexp_replace(pg_get_functiondef(r.oid), pat, 'role in (''admin'', ''staff'')', 'g');
    execute def;
  end loop;

  for r in
    select tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and (coalesce(qual, '') ~ pat or coalesce(with_check, '') ~ pat)
  loop
    if r.qual is not null then
      execute format('alter policy %I on public.%I using (%s)', r.policyname, r.tablename,
                     regexp_replace(r.qual, pat, 'role in (''admin'', ''staff'')', 'g'));
    end if;
    if r.with_check is not null then
      execute format('alter policy %I on public.%I with check (%s)', r.policyname, r.tablename,
                     regexp_replace(r.with_check, pat, 'role in (''admin'', ''staff'')', 'g'));
    end if;
  end loop;

  -- Si is_admin_user no quedó aceptando staff, se aborta todo: mejor que el
  -- colaborador quede sin acceso a medias.
  if (select prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'is_admin_user') !~ 'staff' then
    raise exception 'is_admin_user no reconoce staff; revisar su definición';
  end if;
end $$;

-- ── 3. Solo un dueño cambia roles (si no, un colaborador se haría admin) ────
create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;                              -- servidor / dashboard
  end if;

  if tg_op = 'INSERT' then
    if new.role is distinct from 'customer' and not public.is_owner_user(auth.uid()) then
      new.role := 'customer';
    end if;
    return new;
  end if;

  if new.role is distinct from old.role and not public.is_owner_user(auth.uid()) then
    raise exception 'No autorizado para cambiar el rol' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ── 4. Reparto: solo dueños lo ven, lo registran y participan ──────────────
create or replace function public.get_admin_profiles()
returns table (id uuid, first_name text, last_name text, email text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.first_name, p.last_name, u.email::text
  from profiles p
  join auth.users u on u.id = p.id
  where p.role = 'admin'
    and public.is_owner_user(auth.uid())
  order by p.first_name;
$$;

drop policy if exists admin_payouts_admin_select on public.admin_payouts;
drop policy if exists admin_payouts_admin_insert on public.admin_payouts;
create policy admin_payouts_admin_select on public.admin_payouts
  for select to authenticated using (public.is_owner_user((select auth.uid())));
create policy admin_payouts_admin_insert on public.admin_payouts
  for insert to authenticated with check (public.is_owner_user((select auth.uid())));

-- ── 5. Pagos a colaboradores = gasto operativo ligado a la persona ─────────
alter table public.expenses
  add column if not exists collaborator_id uuid references public.profiles(id) on delete set null;
create index if not exists expenses_collaborator_idx
  on public.expenses (collaborator_id) where collaborator_id is not null;

-- Gasto + pago en una sola transacción: queda saldado o no queda nada.
create or replace function public.pay_collaborator(
  p_collaborator uuid,
  p_amount       numeric,
  p_note         text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id   uuid;
  v_name text;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_owner_user(auth.uid()) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if p_amount is null or p_amount < 1 then
    raise exception 'Monto inválido';
  end if;

  select nullif(trim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '')
    into v_name
    from profiles where id = p_collaborator and role = 'staff';
  if not found then
    raise exception 'Esa persona no está registrada como colaborador';
  end if;

  insert into expenses (description, amount, category, kind, status, notes, created_by, collaborator_id)
  values ('Colaboración · ' || coalesce(v_name, 'colaborador'), p_amount, 'Colaboración',
          'operating', 'pending', v_note, auth.uid(), p_collaborator)
  returning id into v_id;

  insert into expense_payments (expense_id, amount, note, created_by)
  values (v_id, p_amount, v_note, auth.uid());

  update expenses set status = 'paid' where id = v_id;
  return v_id;
end;
$$;

create or replace function public.get_collaborators()
returns table (id uuid, first_name text, last_name text, email text,
               total_paid numeric, payments_count bigint, last_paid_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.first_name, p.last_name, u.email::text,
         coalesce(sum(ep.amount), 0)::numeric, count(ep.id), max(ep.paid_at)
    from profiles p
    join auth.users u on u.id = p.id
    left join expenses e        on e.collaborator_id = p.id
    left join expense_payments ep on ep.expense_id = e.id
   where p.role = 'staff'
     and public.is_owner_user(auth.uid())
   group by p.id, p.first_name, p.last_name, u.email
   order by p.first_name;
$$;

revoke execute on function public.is_owner_user(uuid)                 from public, anon;
revoke execute on function public.pay_collaborator(uuid, numeric, text) from public, anon;
revoke execute on function public.get_collaborators()                 from public, anon;
grant  execute on function public.is_owner_user(uuid)                 to authenticated;
grant  execute on function public.pay_collaborator(uuid, numeric, text) to authenticated;
grant  execute on function public.get_collaborators()                 to authenticated;
