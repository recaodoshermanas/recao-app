-- Roscones · funciones. Todas las horas en Europe/Madrid; los cierres se guardan como timestamptz.
-- Un pedido «ocupa» cupo y plaza si está pagado/entregado/no_recogido, o pendiente con la reserva aún viva.

create or replace function public.roscon_ocupa(p_estado text, p_reserva timestamptz)
returns boolean language sql stable as $$
  select p_estado in ('pagado','entregado','no_recogido') or (p_estado = 'pendiente' and p_reserva > now());
$$;

create or replace function public.roscon_tel(p text) returns text language sql immutable as $$
  select right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 9);
$$;

-- Lo que queda de una tanda (sin contar el pedido p_excluir):
--   sabores: {sabor_id: libres}  (null = sin tope propio; sabor sin fila = no se vende ese día)
--   franjas: {franja: plazas libres}
--   total:   roscones que aún caben ahora mismo (null = sin tope): el menor entre lo que queda del tope de la tanda
--            y, si estamos dentro de un tramo de última hora, lo que queda de ese tramo.
create or replace function public.roscon_ocup(p_tanda int, p_excluir uuid default null)
returns table (id uuid, franja text, ant int, uds int)
language sql stable security definer set search_path = public as $$
  select p.id, p.franja, t.fecha_recogida - (p.creado_en at time zone 'Europe/Madrid')::date,
         (select coalesce(sum(l.cantidad), 0)::int from roscon_pedido_lineas l where l.pedido_id = p.id)
  from roscon_pedidos p join roscon_tandas t on t.id = p.tanda_id
  where p.tanda_id = p_tanda and roscon_ocupa(p.estado, p.reserva_hasta) and p.id is distinct from p_excluir;
$$;

create or replace function public.roscon_libre(p_tanda int, p_excluir uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t roscon_tandas; cfg roscon_config; hoy date := (now() at time zone 'Europe/Madrid')::date; v_ant int;
  tr jsonb; usado_tanda int; usado_tramo int; resto int; total int; tramo_activo jsonb; sab jsonb; fra jsonb;
begin
  select * into t from roscon_tandas where roscon_tandas.id = p_tanda;
  select * into cfg from roscon_config where roscon_config.id = 1;
  v_ant := t.fecha_recogida - hoy;

  select coalesce(sum(o.uds), 0) into usado_tanda from roscon_ocup(p_tanda, p_excluir) o;
  total := case when t.cupo_total is null then null else t.cupo_total - usado_tanda end;
  for tr in select * from jsonb_array_elements(coalesce(cfg.tramos, '[]'::jsonb)) loop
    if v_ant <= (tr->>'dias')::int then
      select coalesce(sum(o.uds), 0) into usado_tramo from roscon_ocup(p_tanda, p_excluir) o where o.ant <= (tr->>'dias')::int;
      resto := (tr->>'max')::int - usado_tramo;
      if total is null or resto < total then total := resto; tramo_activo := tr || jsonb_build_object('usado', usado_tramo); end if;
    end if;
  end loop;

  select coalesce(jsonb_object_agg(c.sabor_id::text, case when c.cupo is null then null else c.cupo - coalesce(u.uds, 0) end), '{}'::jsonb)
    into sab
    from roscon_cupos c
    left join (select l.sabor_id, sum(l.cantidad)::int uds from roscon_ocup(p_tanda, p_excluir) o
               join roscon_pedido_lineas l on l.pedido_id = o.id group by l.sabor_id) u on u.sabor_id = c.sabor_id
    where c.tanda_id = p_tanda;
  select coalesce(jsonb_object_agg(f.franja, f.plazas - (select count(*) from roscon_ocup(p_tanda, p_excluir) o where o.franja = f.franja)), '{}'::jsonb)
    into fra from roscon_franjas f where f.tanda_id = p_tanda;

  return jsonb_build_object('sabores', sab, 'franjas', fra, 'total', total, 'usado', usado_tanda,
    'antelacion', v_ant, 'tramo', tramo_activo);
end $$;

create or replace function public.roscon_nuevo_codigo(p_tanda int) returns text
language plpgsql volatile security definer set search_path = public as $$
declare a text := 'ACDEFGHJKMNPRTUVWXY3479'; c text; i int;
begin
  loop
    c := 'RR-';
    for i in 1..4 loop c := c || substr(a, 1 + floor(random() * length(a))::int, 1); end loop;
    exit when not exists (select 1 from roscon_pedidos where tanda_id = p_tanda and codigo = c);
  end loop;
  return c;
end $$;

-- Reserva: valida, bloquea la tanda y crea el pedido pendiente. Lo usan la función de la web y la app de tienda.
create or replace function public.roscon_reservar(
  p_tanda int, p_franja text, p_nombre text, p_telefono text, p_lineas jsonb,
  p_origen text, p_creado_por uuid default null, p_creado_por_nombre text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t roscon_tandas; cfg roscon_config; libre jsonb; tel text := roscon_tel(p_telefono); nom text := btrim(coalesce(p_nombre, ''));
  l jsonb; s roscon_sabores; cant int; total int := 0; uds int := 0; pid uuid; minutos int; vistos int[] := '{}';
  quedan int; lineas jsonb := '[]'::jsonb;
begin
  if p_origen not in ('web','tienda') then raise exception 'Origen no válido'; end if;
  if length(nom) < 2 or nom !~ '[[:alpha:]].*[[:alpha:]]' then raise exception 'Escribe el nombre de quien recoge'; end if;
  if length(nom) > 60 then raise exception 'El nombre es demasiado largo'; end if;
  if tel !~ '^[6789][0-9]{8}$' then raise exception 'El teléfono tiene que tener 9 cifras'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'Elige al menos un roscón'; end if;

  select * into cfg from roscon_config where id = 1;
  select * into t from roscon_tandas where id = p_tanda for update;   -- una reserva detrás de otra en cada tanda
  if not found or not t.activa then raise exception 'Ese día no está disponible'; end if;
  if p_origen = 'web' and not cfg.venta_abierta then raise exception 'Los encargos todavía no están abiertos'; end if;
  if now() >= t.cierre_at then raise exception 'Este día ya está cerrado. Elige otro día'; end if;

  libre := roscon_libre(p_tanda);
  if not (libre->'franjas') ? p_franja then raise exception 'Esa franja no existe'; end if;
  if (libre->'franjas'->>p_franja)::int <= 0 then raise exception 'La franja de % se ha llenado. Elige otra', replace(p_franja, '-', ' a '); end if;

  for l in select * from jsonb_array_elements(p_lineas) loop
    cant := (l->>'cantidad')::int;
    if cant is null or cant < 1 or cant > 20 then raise exception 'Cantidad no válida'; end if;
    select * into s from roscon_sabores where id = (l->>'sabor_id')::int;
    if not found or not s.activo or s.precio_cent is null then raise exception 'Ese sabor no está disponible'; end if;
    if s.id = any(vistos) then raise exception 'Sabor repetido'; end if;
    vistos := vistos || s.id;
    if not (libre->'sabores') ? s.id::text then raise exception '% no está disponible ese día', s.nombre; end if;
    quedan := (libre->'sabores'->>s.id::text)::int;  -- null = sin tope propio
    if quedan is not null and quedan <= 0 then raise exception 'Se acaba de agotar %', s.nombre; end if;
    if quedan is not null and cant > quedan then raise exception 'De % solo quedan %', s.nombre, quedan; end if;
    total := total + cant * s.precio_cent; uds := uds + cant;
    lineas := lineas || jsonb_build_object('sabor_id', s.id, 'nombre', s.nombre, 'cantidad', cant, 'precio_cent', s.precio_cent);
  end loop;
  if (libre->>'total') is not null and uds > (libre->>'total')::int then
    if (libre->>'total')::int <= 0 then raise exception 'Para ese día ya no aceptamos más encargos. Prueba otro día'; end if;
    raise exception 'Para ese día solo podemos aceptar % roscones más', (libre->>'total')::int;
  end if;

  minutos := case when p_origen = 'web' then cfg.reserva_web_min else cfg.reserva_tienda_min end;
  insert into roscon_pedidos (tanda_id, franja, nombre, telefono, origen, pago, total_cent, reserva_hasta, creado_por, creado_por_nombre)
  values (p_tanda, p_franja, nom, tel, p_origen, case when p_origen = 'web' then 'stripe' else 'caja' end, total,
          now() + make_interval(mins => minutos), p_creado_por, p_creado_por_nombre)
  returning id into pid;
  insert into roscon_pedido_lineas (pedido_id, sabor_id, cantidad, precio_cent)
  select pid, (x->>'sabor_id')::int, (x->>'cantidad')::int, (x->>'precio_cent')::int from jsonb_array_elements(lineas) x;

  return jsonb_build_object('id', pid, 'total_cent', total, 'lineas', lineas, 'fecha_recogida', t.fecha_recogida,
    'franja', p_franja, 'reserva_hasta', now() + make_interval(mins => minutos));
end $$;

-- Pasa un pedido a pagado y le da código. Idempotente.
-- p_estricto (tienda): si la reserva venció y ya no hay sitio, da error en vez de aceptarlo con aviso.
create or replace function public.roscon_marcar_pagado(
  p_pedido uuid, p_payment_intent text default null, p_email text default null,
  p_cobrado_por text default null, p_ticket text default null, p_estricto boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p roscon_pedidos; tid int; libre jsonb; falta text; r record; v_aviso text;
begin
  select tanda_id into tid from roscon_pedidos where id = p_pedido;
  if tid is null then raise exception 'Pedido no encontrado'; end if;
  perform 1 from roscon_tandas where id = tid for update;
  select * into p from roscon_pedidos where id = p_pedido for update;

  if p.estado in ('pagado','entregado','no_recogido') then
    return jsonb_build_object('id', p.id, 'codigo', p.codigo, 'estado', p.estado, 'ya', true);
  end if;
  if p.estado in ('reembolsado','anulado') then
    return jsonb_build_object('id', p.id, 'estado', p.estado, 'ya', true);
  end if;

  -- reserva vencida (o ya caducada): ¿sigue habiendo sitio?
  if p.estado = 'caducado' or p.reserva_hasta <= now() then
    libre := roscon_libre(p.tanda_id, p.id);
    if (libre->'franjas'->>p.franja)::int <= 0 then falta := 'la franja ' || p.franja; end if;
    for r in select l.cantidad, s.nombre, s.id from roscon_pedido_lineas l join roscon_sabores s on s.id = l.sabor_id where l.pedido_id = p.id loop
      if not (libre->'sabores') ? r.id::text or (libre->'sabores'->>r.id::text)::int < r.cantidad then falta := coalesce(falta || ', ', '') || r.nombre; end if;
    end loop;
    if (libre->>'total') is not null and (select sum(cantidad) from roscon_pedido_lineas where pedido_id = p.id) > (libre->>'total')::int then
      falta := coalesce(falta || ', ', '') || 'el total del día';
    end if;
    if falta is not null then
      if p_estricto then raise exception 'Se pasó el tiempo de la reserva y ya no queda sitio (%). Hay que devolver el cobro', falta; end if;
      v_aviso := 'Pagado sin cupo (' || falta || '): decidir si se sirve o se devuelve';
    end if;
  end if;

  update roscon_pedidos set estado = 'pagado', codigo = roscon_nuevo_codigo(tanda_id), pagado_at = now(),
    stripe_payment_intent = coalesce(p_payment_intent, stripe_payment_intent), email = coalesce(p_email, email),
    cobrado_por_nombre = p_cobrado_por, ticket_caja = p_ticket, aviso = coalesce(v_aviso, roscon_pedidos.aviso)
  where id = p.id returning * into p;
  return jsonb_build_object('id', p.id, 'codigo', p.codigo, 'estado', p.estado, 'aviso', p.aviso);
end $$;

-- Caducar reservas vencidas (cron cada 5 min). Solo por orden: la cuenta de lo libre ya las ignora.
create or replace function public.roscon_caducar() returns int
language sql security definer set search_path = public as $$
  with x as (update roscon_pedidos set estado = 'caducado' where estado = 'pendiente' and reserva_hasta < now() - interval '2 minutes' returning 1)
  select count(*)::int from x;
$$;

-- Catálogo para la web: nunca saca el cupo total, solo «quedan N» cuando es poco.
create or replace function public.roscon_catalogo() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cfg roscon_config; t roscon_tandas; libre jsonb; tandas jsonb := '[]'::jsonb; sab jsonb; fra jsonb; tot int; abierta boolean;
begin
  select * into cfg from roscon_config where id = 1;
  for t in select * from roscon_tandas where activa and fecha_recogida >= (now() at time zone 'Europe/Madrid')::date order by fecha_recogida loop
    libre := roscon_libre(t.id);
    tot := (libre->>'total')::int;
    abierta := now() < t.cierre_at;
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'nombre', s.nombre, 'descripcion', s.descripcion, 'precio_cent', s.precio_cent,
        'quedan', case when q.n <= 0 or not abierta then 0 when q.n <= cfg.umbral_quedan then q.n end,
        'agotado', q.n <= 0 or not abierta) order by s.orden, s.id), '[]'::jsonb)
      into sab
      from roscon_sabores s join roscon_cupos c on c.sabor_id = s.id and c.tanda_id = t.id
      cross join lateral (select least(coalesce((libre->'sabores'->>s.id::text)::int, 2147483647), coalesce(tot, 2147483647)) n) q
      where s.activo and s.precio_cent is not null and (c.cupo is null or c.cupo > 0);
    select coalesce(jsonb_agg(jsonb_build_object('franja', f.franja, 'llena', coalesce((libre->'franjas'->>f.franja)::int, 0) <= 0) order by f.orden), '[]'::jsonb)
      into fra from roscon_franjas f where f.tanda_id = t.id and f.plazas > 0;
    tandas := tandas || jsonb_build_object('id', t.id, 'fecha', t.fecha_recogida, 'cierre_at', t.cierre_at,
      'abierta', abierta, 'agotada', abierta and ((tot is not null and tot <= 0) or not exists (select 1 from jsonb_array_elements(sab) x where not (x->>'agotado')::boolean)),
      'sabores', sab, 'franjas', fra);
  end loop;
  return jsonb_build_object('abierta', cfg.venta_abierta, 'tandas', tandas);
end $$;

-- Datos de un pedido para enseñar al cliente (por id interno; la función de la web lo busca por sesión de Stripe)
create or replace function public.roscon_pedido_json(p_pedido uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'estado', p.estado, 'codigo', p.codigo, 'nombre', p.nombre,
    'telefono4', right(p.telefono, 4), 'fecha', t.fecha_recogida, 'franja', p.franja, 'total_cent', p.total_cent,
    'origen', p.origen, 'pago', p.pago, 'aviso', p.aviso, 'creado_en', p.creado_en, 'pagado_at', p.pagado_at,
    'entregado_at', p.entregado_at, 'recoge_otro', p.recoge_otro, 'ticket_caja', p.ticket_caja, 'reserva_hasta', p.reserva_hasta,
    'recordado_at', p.recordado_at,
    'lineas', (select jsonb_agg(jsonb_build_object('sabor_id', s.id, 'nombre', s.nombre, 'cantidad', l.cantidad, 'precio_cent', l.precio_cent) order by s.orden, s.id)
               from roscon_pedido_lineas l join roscon_sabores s on s.id = l.sabor_id where l.pedido_id = p.id))
  from roscon_pedidos p join roscon_tandas t on t.id = p.tanda_id where p.id = p_pedido;
$$;

-- ───────── App de tienda ─────────

create or replace function public.roscon_yo() returns usuarios
language sql stable security definer set search_path = public as $$
  select * from usuarios where auth_id = auth.uid() and activo limit 1;
$$;

create or replace function public.roscon_tienda_crear(p_tanda int, p_franja text, p_nombre text, p_telefono text, p_lineas jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u usuarios := roscon_yo(); r jsonb;
begin
  if u.id is null or not (es_plantilla() or puede_area('producto')) then raise exception 'Sin permiso'; end if;
  r := roscon_reservar(p_tanda, p_franja, p_nombre, p_telefono, p_lineas, 'tienda', u.id, u.nombre);
  return roscon_pedido_json((r->>'id')::uuid);
end $$;

create or replace function public.roscon_tienda_cobrado(p_pedido uuid, p_ticket text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u usuarios := roscon_yo(); p roscon_pedidos;
begin
  if u.id is null or not (es_plantilla() or puede_area('producto')) then raise exception 'Sin permiso'; end if;
  select * into p from roscon_pedidos where id = p_pedido;
  if p.origen <> 'tienda' then raise exception 'Este encargo no es de tienda'; end if;
  if nullif(btrim(coalesce(p_ticket, '')), '') is null then raise exception 'Apunta el número del ticket'; end if;
  perform roscon_marcar_pagado(p_pedido, null, null, u.nombre, btrim(p_ticket), true);
  return roscon_pedido_json(p_pedido);
end $$;

-- El cliente se va sin pagar: se suelta la reserva al momento
create or replace function public.roscon_tienda_soltar(p_pedido uuid) returns void
language plpgsql security definer set search_path = public as $$
declare u usuarios := roscon_yo();
begin
  if u.id is null or not (es_plantilla() or puede_area('producto')) then raise exception 'Sin permiso'; end if;
  update roscon_pedidos set estado = 'anulado', cerrado_at = now(), cerrado_por_nombre = u.nombre, notas = 'Se fue sin pagar'
  where id = p_pedido and origen = 'tienda' and estado in ('pendiente','caducado');
end $$;

-- Lista del mostrador de una tanda: encargos firmes + los de tienda pendientes de caja, y totales por sabor
create or replace function public.roscon_mostrador(p_tanda int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (es_plantilla() or puede_area('producto')) then raise exception 'Sin permiso'; end if;
  return jsonb_build_object(
    'tanda', (select to_jsonb(t) from roscon_tandas t where id = p_tanda),
    'pedidos', coalesce((select jsonb_agg(roscon_pedido_json(p.id) order by f.orden, p.codigo nulls last, p.creado_en)
                from roscon_pedidos p join roscon_franjas f on f.tanda_id = p.tanda_id and f.franja = p.franja
                where p.tanda_id = p_tanda and (p.estado in ('pagado','entregado','no_recogido')
                       or (p.origen = 'tienda' and p.estado = 'pendiente' and p.reserva_hasta > now() - interval '1 hour'))), '[]'::jsonb),
    'sabores', coalesce((select jsonb_agg(jsonb_build_object('sabor_id', s.id, 'nombre', s.nombre,
                  'encargados', coalesce(x.uds, 0), 'entregados', coalesce(x.ent, 0), 'extra_venta', c.extra_venta) order by s.orden, s.id)
                from roscon_cupos c join roscon_sabores s on s.id = c.sabor_id
                left join (select l.sabor_id, sum(l.cantidad)::int uds, sum(l.cantidad) filter (where p.estado = 'entregado')::int ent
                           from roscon_pedidos p join roscon_pedido_lineas l on l.pedido_id = p.id
                           where p.tanda_id = p_tanda and p.estado in ('pagado','entregado','no_recogido') group by l.sabor_id) x on x.sabor_id = s.id
                where c.tanda_id = p_tanda and (c.cupo is null or c.cupo > 0 or coalesce(x.uds, 0) > 0)), '[]'::jsonb)
  );
end $$;

create or replace function public.roscon_entregar(p_pedido uuid, p_recoge_otro text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u usuarios := roscon_yo(); n int;
begin
  if u.id is null or not (es_plantilla() or puede_area('producto')) then raise exception 'Sin permiso'; end if;
  update roscon_pedidos set estado = 'entregado', entregado_at = now(), entregado_por_nombre = u.nombre,
    recoge_otro = nullif(btrim(coalesce(p_recoge_otro, '')), '')
  where id = p_pedido and estado in ('pagado','no_recogido');
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Este encargo no se puede entregar (¿ya está entregado?)'; end if;
  return roscon_pedido_json(p_pedido);
end $$;

-- Deshacer una entrega o un «no recogido» marcado por error (vuelve a pagado)
create or replace function public.roscon_deshacer(p_pedido uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u usuarios := roscon_yo();
begin
  if u.id is null or not (es_plantilla() or puede_area('producto')) then raise exception 'Sin permiso'; end if;
  update roscon_pedidos set estado = 'pagado', entregado_at = null, entregado_por_nombre = null, recoge_otro = null,
    cerrado_at = null, cerrado_por_nombre = null
  where id = p_pedido and estado in ('entregado','no_recogido');
  return roscon_pedido_json(p_pedido);
end $$;

create or replace function public.roscon_no_recogido(p_pedido uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u usuarios := roscon_yo();
begin
  if u.id is null or not (es_plantilla() or puede_area('producto')) then raise exception 'Sin permiso'; end if;
  update roscon_pedidos set estado = 'no_recogido', cerrado_at = now(), cerrado_por_nombre = u.nombre
  where id = p_pedido and estado = 'pagado';
  return roscon_pedido_json(p_pedido);
end $$;

create or replace function public.roscon_recordado(p_pedido uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (es_plantilla() or puede_area('producto')) then raise exception 'Sin permiso'; end if;
  update roscon_pedidos set recordado_at = now() where id = p_pedido;
end $$;

-- ───────── Panel (Producto) ─────────

create or replace function public.roscon_resumen() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (puede_area('producto') or puede_ver('producto')) then raise exception 'Sin permiso'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'tanda', to_jsonb(t),
      'cerrada', now() >= t.cierre_at,
      'libre', roscon_libre(t.id),
      'envios', (select coalesce(jsonb_agg(to_jsonb(e) order by e.enviado_en), '[]'::jsonb) from roscon_envios e where e.tanda_id = t.id),
      'sabores', (select coalesce(jsonb_agg(jsonb_build_object('sabor_id', s.id, 'nombre', s.nombre, 'cupo', c.cupo, 'extra_venta', c.extra_venta,
                    'encargados', coalesce(x.uds, 0), 'web', coalesce(x.web, 0), 'tienda', coalesce(x.tienda, 0), 'reservados', coalesce(x.res, 0)) order by s.orden, s.id), '[]'::jsonb)
                  from roscon_cupos c join roscon_sabores s on s.id = c.sabor_id
                  left join (select l.sabor_id,
                               sum(l.cantidad) filter (where p.estado in ('pagado','entregado','no_recogido'))::int uds,
                               sum(l.cantidad) filter (where p.estado in ('pagado','entregado','no_recogido') and p.origen = 'web')::int web,
                               sum(l.cantidad) filter (where p.estado in ('pagado','entregado','no_recogido') and p.origen = 'tienda')::int tienda,
                               sum(l.cantidad) filter (where p.estado = 'pendiente' and p.reserva_hasta > now())::int res
                             from roscon_pedidos p join roscon_pedido_lineas l on l.pedido_id = p.id where p.tanda_id = t.id group by l.sabor_id) x on x.sabor_id = s.id
                  where c.tanda_id = t.id),
      'franjas', (select coalesce(jsonb_agg(jsonb_build_object('franja', f.franja, 'plazas', f.plazas,
                    'pedidos', (select count(*) from roscon_pedidos p where p.tanda_id = t.id and p.franja = f.franja and roscon_ocupa(p.estado, p.reserva_hasta))) order by f.orden), '[]'::jsonb)
                  from roscon_franjas f where f.tanda_id = t.id),
      'pedidos', (select count(*) from roscon_pedidos p where p.tanda_id = t.id and p.estado in ('pagado','entregado','no_recogido')),
      'entregados', (select count(*) from roscon_pedidos p where p.tanda_id = t.id and p.estado = 'entregado'),
      'no_recogidos', (select count(*) from roscon_pedidos p where p.tanda_id = t.id and p.estado = 'no_recogido'),
      'cobrado_web_cent', (select coalesce(sum(total_cent), 0) from roscon_pedidos p where p.tanda_id = t.id and p.pago = 'stripe' and p.estado in ('pagado','entregado','no_recogido')),
      'cobrado_caja_cent', (select coalesce(sum(total_cent), 0) from roscon_pedidos p where p.tanda_id = t.id and p.pago = 'caja' and p.estado in ('pagado','entregado','no_recogido')),
      'avisos', (select coalesce(jsonb_agg(roscon_pedido_json(p.id)), '[]'::jsonb) from roscon_pedidos p where p.tanda_id = t.id and p.aviso is not null and p.estado in ('pagado','entregado'))
    ) order by t.fecha_recogida) from roscon_tandas t), '[]'::jsonb);
end $$;

-- Registra lo que se manda a La Canela. Guarda los totales del momento (encargado firme + extra de venta)
-- para que el siguiente envío diga solo lo que falta.
create or replace function public.roscon_registrar_envio(p_tanda int, p_tipo text, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare u usuarios := roscon_yo();
begin
  if u.id is null or not (puede_area('producto') or puede_pedir()) then raise exception 'Sin permiso'; end if;
  insert into roscon_envios (tanda_id, tipo, totales, texto, enviado_por)
  select p_tanda, p_tipo, coalesce(jsonb_object_agg(x.sabor_id::text, x.uds), '{}'::jsonb), p_texto, u.nombre
  from (select c.sabor_id, c.extra_venta + coalesce((select sum(l.cantidad) from roscon_pedidos p join roscon_pedido_lineas l on l.pedido_id = p.id
           where p.tanda_id = p_tanda and p.estado in ('pagado','entregado','no_recogido') and l.sabor_id = c.sabor_id), 0)::int uds
        from roscon_cupos c where c.tanda_id = p_tanda) x where x.uds > 0;
end $$;

-- Dirección: anular (tras devolver en caja o en Stripe), quitar un aviso, o cambiar de día/franja con sitio
create or replace function public.roscon_anular(p_pedido uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare u usuarios := roscon_yo();
begin
  if u.id is null or not puede_area('producto') then raise exception 'Sin permiso'; end if;
  update roscon_pedidos set estado = 'anulado', cerrado_at = now(), cerrado_por_nombre = u.nombre, notas = p_motivo, aviso = null
  where id = p_pedido and estado not in ('reembolsado','anulado');
end $$;

create or replace function public.roscon_quitar_aviso(p_pedido uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not puede_area('producto') then raise exception 'Sin permiso'; end if;
  update roscon_pedidos set aviso = null where id = p_pedido;
end $$;

create or replace function public.roscon_cambiar(p_pedido uuid, p_tanda int, p_franja text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p roscon_pedidos; libre jsonb; r record; t roscon_tandas;
begin
  if not puede_area('producto') then raise exception 'Sin permiso'; end if;
  select * into t from roscon_tandas where id = p_tanda for update;
  if not found then raise exception 'Ese día no existe'; end if;
  select * into p from roscon_pedidos where id = p_pedido for update;
  if p.estado <> 'pagado' then raise exception 'Solo se cambian encargos pagados y sin entregar'; end if;
  libre := roscon_libre(p_tanda, p.id);
  if coalesce((libre->'franjas'->>p_franja)::int, 0) <= 0 then raise exception 'No queda sitio en esa franja'; end if;
  for r in select l.cantidad, s.nombre, s.id from roscon_pedido_lineas l join roscon_sabores s on s.id = l.sabor_id where l.pedido_id = p.id loop
    if not (libre->'sabores') ? r.id::text or (libre->'sabores'->>r.id::text)::int < r.cantidad then raise exception 'No queda % para ese día', r.nombre; end if;
  end loop;
  if (libre->>'total') is not null and (select sum(cantidad) from roscon_pedido_lineas where pedido_id = p.id) > (libre->>'total')::int then
    raise exception 'Ese día ya no admite tantos roscones';
  end if;
  update roscon_pedidos set tanda_id = p_tanda, franja = p_franja,
    codigo = case when p_tanda = p.tanda_id then codigo else roscon_nuevo_codigo(p_tanda) end
  where id = p.id;
  return roscon_pedido_json(p.id);
end $$;

-- Permisos: las internas solo para el servidor; las de tienda y panel, para usuarios con sesión
revoke all on function public.roscon_ocup(int, uuid), public.roscon_libre(int, uuid), public.roscon_nuevo_codigo(int),
  public.roscon_reservar(int, text, text, text, jsonb, text, uuid, text),
  public.roscon_marcar_pagado(uuid, text, text, text, text, boolean), public.roscon_caducar(),
  public.roscon_catalogo(), public.roscon_pedido_json(uuid), public.roscon_yo() from public, anon, authenticated;
grant execute on function public.roscon_ocup(int, uuid), public.roscon_libre(int, uuid), public.roscon_nuevo_codigo(int),
  public.roscon_reservar(int, text, text, text, jsonb, text, uuid, text),
  public.roscon_marcar_pagado(uuid, text, text, text, text, boolean), public.roscon_caducar(),
  public.roscon_catalogo(), public.roscon_pedido_json(uuid) to service_role;

revoke all on function public.roscon_tienda_crear(int, text, text, text, jsonb), public.roscon_tienda_cobrado(uuid, text),
  public.roscon_tienda_soltar(uuid), public.roscon_mostrador(int), public.roscon_entregar(uuid, text), public.roscon_deshacer(uuid),
  public.roscon_no_recogido(uuid), public.roscon_recordado(uuid), public.roscon_resumen(), public.roscon_registrar_envio(int, text, text),
  public.roscon_anular(uuid, text), public.roscon_quitar_aviso(uuid), public.roscon_cambiar(uuid, int, text) from public, anon;
grant execute on function public.roscon_tienda_crear(int, text, text, text, jsonb), public.roscon_tienda_cobrado(uuid, text),
  public.roscon_tienda_soltar(uuid), public.roscon_mostrador(int), public.roscon_entregar(uuid, text), public.roscon_deshacer(uuid),
  public.roscon_no_recogido(uuid), public.roscon_recordado(uuid), public.roscon_resumen(), public.roscon_registrar_envio(int, text, text),
  public.roscon_anular(uuid, text), public.roscon_quitar_aviso(uuid), public.roscon_cambiar(uuid, int, text) to authenticated;
