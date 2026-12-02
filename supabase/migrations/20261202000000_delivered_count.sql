-- Prueba social en la tienda: "+350 pedidos entregados en todo CR".
--
-- El visitante no puede leer sales/orders (RLS), y está bien que siga así.
-- Esta función devuelve SOLO un número —ningún dato de cliente— por eso es la
-- única excepción a "revocar execute a anon": su trabajo es justo ese.
create or replace function public.public_delivered_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select (
    (select count(*) from sales  where delivery_status = 'delivered') +
    (select count(*) from orders where delivery_status = 'delivered') +
    (select count(*) from external_sales where coalesce(status, '') <> 'cancelled')
  )::integer;
$$;
revoke execute on function public.public_delivered_count() from public;
grant execute on function public.public_delivered_count() to anon, authenticated;
