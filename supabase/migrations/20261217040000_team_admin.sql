-- Equipo (/admin/equipo): un dueño agrega o quita colaboradores por correo.
-- Los socios (admin) no se tocan desde la app: quitar a un dueño por error
-- dejaría el negocio sin quien vea la plata.

create or replace function public.get_team()
returns table (id uuid, first_name text, last_name text, email text, role text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.first_name, p.last_name, u.email::text, p.role::text
    from profiles p
    join auth.users u on u.id = p.id
   where p.role::text in ('admin', 'staff')
     and public.is_owner_user(auth.uid())
   order by (p.role::text = 'admin') desc, p.first_name;
$$;

create or replace function public.set_collaborator(p_email text, p_active boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id   uuid;
  v_role text;
  v_name text;
begin
  if not public.is_owner_user(auth.uid()) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  select u.id, p.role::text,
         coalesce(nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), u.email::text)
    into v_id, v_role, v_name
    from auth.users u
    join profiles p on p.id = u.id
   where lower(u.email) = lower(trim(p_email));

  if v_id is null then
    raise exception 'No hay una cuenta con ese correo. Pedile que se registre primero en la tienda.';
  end if;
  if v_role = 'admin' then
    raise exception '% es socio (admin); eso no se cambia desde aquí.', v_name;
  end if;

  update profiles
     set role = case when p_active then 'staff' else 'customer' end
   where id = v_id;

  return v_name;
end;
$$;

revoke execute on function public.get_team()                    from public, anon;
revoke execute on function public.set_collaborator(text, boolean) from public, anon;
grant  execute on function public.get_team()                    to authenticated;
grant  execute on function public.set_collaborator(text, boolean) to authenticated;
