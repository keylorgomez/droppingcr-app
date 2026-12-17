-- Rol "staff" (colaborador). Va solo en esta migración: si profiles.role es un
-- enum, el valor nuevo no se puede usar en la misma transacción que lo crea.
do $$
declare
  v_type text;
  v_udt  text;
  c      record;
begin
  select data_type, udt_name into v_type, v_udt
    from information_schema.columns
   where table_schema = 'public' and table_name = 'profiles' and column_name = 'role';

  if v_type = 'USER-DEFINED' then
    execute format('alter type public.%I add value if not exists %L', v_udt, 'staff');
  else
    for c in
      select conname from pg_constraint
       where conrelid = 'public.profiles'::regclass and contype = 'c'
         and pg_get_constraintdef(oid) ilike '%role%'
    loop
      execute format('alter table public.profiles drop constraint %I', c.conname);
    end loop;
    alter table public.profiles
      add constraint profiles_role_check check (role in ('admin', 'staff', 'customer'));
  end if;
end $$;
