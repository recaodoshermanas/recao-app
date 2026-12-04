-- Roscones de Reyes · encargo con pago (web con Stripe, tienda con pago en caja)
-- Circuito: reserva → pagado (código RR-XXXX) → pedido a La Canela al cierre de la tanda → entregado / no recogido.
-- La web nunca lee estas tablas: pasa por la función «roscones» (clave de servicio).
-- La app de tienda y el panel leen con su sesión (RLS) y escriben solo con las funciones roscon_*.

create table if not exists public.roscon_config (
  id int primary key default 1 check (id = 1),
  venta_abierta boolean not null default false,   -- interruptor general de la web
  umbral_quedan int not null default 5,           -- la web enseña «quedan N» solo con N <= umbral
  reserva_web_min int not null default 35,        -- Stripe caduca a los 30 min; la reserva dura algo más
  reserva_tienda_min int not null default 15,
  whatsapp_canela text,                           -- teléfono de La Canela para el pedido (opcional)
  actualizado_en timestamptz not null default now()
);
insert into public.roscon_config (id) values (1) on conflict do nothing;

create table if not exists public.roscon_tandas (
  id serial primary key,
  fecha_recogida date not null unique,
  cierre_at timestamptz not null,                 -- hasta cuándo se puede encargar
  activa boolean not null default true,
  cupo_total int,                                 -- tope de roscones de la tanda (null = sin tope, solo por sabor)
  pedido_enviado_at timestamptz,                  -- cuándo se mandó el pedido a La Canela
  pedido_enviado_por text,
  pedido_enviado_texto text,
  recibido_at timestamptz,
  notas text
);

create table if not exists public.roscon_sabores (
  id serial primary key,
  nombre text not null unique,
  descripcion text,
  precio_cent int check (precio_cent is null or precio_cent > 0), -- null = aún sin precio, no se vende
  activo boolean not null default true,
  orden int not null default 0,
  epos_product_id bigint                          -- producto «Roscón de Reyes · sabor» en Epos (caja)
);

create table if not exists public.roscon_cupos (
  tanda_id int not null references public.roscon_tandas(id) on delete cascade,
  sabor_id int not null references public.roscon_sabores(id) on delete cascade,
  cupo int not null default 0 check (cupo >= 0),
  extra_venta int not null default 0 check (extra_venta >= 0), -- de más, para vender sin encargo
  primary key (tanda_id, sabor_id)
);

create table if not exists public.roscon_franjas (
  tanda_id int not null references public.roscon_tandas(id) on delete cascade,
  franja text not null,                           -- «14-16»
  orden int not null default 0,
  plazas int not null default 0 check (plazas >= 0), -- pedidos (no roscones) que caben
  primary key (tanda_id, franja)
);

create table if not exists public.roscon_pedidos (
  id uuid primary key default gen_random_uuid(),
  tanda_id int not null references public.roscon_tandas(id),
  franja text not null,
  nombre text not null,
  telefono text not null,                         -- 9 cifras
  estado text not null default 'pendiente'
    check (estado in ('pendiente','pagado','entregado','no_recogido','caducado','reembolsado','anulado')),
  origen text not null check (origen in ('web','tienda')),
  pago text not null check (pago in ('stripe','caja')),
  total_cent int not null,
  codigo text,
  reserva_hasta timestamptz,
  stripe_session_id text unique,
  stripe_payment_intent text,
  ticket_caja text,
  email text,                                     -- el que deje en Stripe, para el recibo
  aviso text,                                     -- p. ej. «pagado sin cupo»: lo revisa dirección
  creado_en timestamptz not null default now(),
  creado_por uuid,                                -- usuario de la app (encargos en tienda)
  creado_por_nombre text,
  pagado_at timestamptz,
  cobrado_por_nombre text,
  entregado_at timestamptz,
  entregado_por_nombre text,
  recoge_otro text,
  recordado_at timestamptz,
  cerrado_at timestamptz,                         -- no recogido / anulado
  cerrado_por_nombre text,
  notas text,
  foreign key (tanda_id, franja) references public.roscon_franjas(tanda_id, franja)
);
create unique index if not exists roscon_pedidos_codigo on public.roscon_pedidos(tanda_id, codigo) where codigo is not null;
create index if not exists roscon_pedidos_tanda on public.roscon_pedidos(tanda_id, estado);
create index if not exists roscon_pedidos_pi on public.roscon_pedidos(stripe_payment_intent);

create table if not exists public.roscon_pedido_lineas (
  pedido_id uuid not null references public.roscon_pedidos(id) on delete cascade,
  sabor_id int not null references public.roscon_sabores(id),
  cantidad int not null check (cantidad > 0 and cantidad <= 20),
  precio_cent int not null,
  primary key (pedido_id, sabor_id)
);

-- Eventos de Stripe ya procesados (idempotencia y rastro)
create table if not exists public.roscon_stripe_eventos (
  id text primary key,
  tipo text not null,
  pedido_id uuid,
  recibido_en timestamptz not null default now(),
  resultado text
);

-- RLS: plantilla y dirección leen; dirección/Producto edita configuración; pedidos solo con funciones
alter table public.roscon_config enable row level security;
alter table public.roscon_tandas enable row level security;
alter table public.roscon_sabores enable row level security;
alter table public.roscon_cupos enable row level security;
alter table public.roscon_franjas enable row level security;
alter table public.roscon_pedidos enable row level security;
alter table public.roscon_pedido_lineas enable row level security;
alter table public.roscon_stripe_eventos enable row level security;

do $$
declare t text;
begin
  foreach t in array array['roscon_config','roscon_tandas','roscon_sabores','roscon_cupos','roscon_franjas'] loop
    execute format('drop policy if exists leer on public.%I', t);
    execute format('create policy leer on public.%I for select to authenticated using (public.es_plantilla() or public.puede_area(''producto''))', t);
    execute format('drop policy if exists editar on public.%I', t);
    execute format('create policy editar on public.%I for all to authenticated using (public.puede_area(''producto'')) with check (public.puede_area(''producto''))', t);
  end loop;
  foreach t in array array['roscon_pedidos','roscon_pedido_lineas'] loop
    execute format('drop policy if exists leer on public.%I', t);
    execute format('create policy leer on public.%I for select to authenticated using (public.es_plantilla() or public.puede_area(''producto'',''finanzas''))', t);
  end loop;
end $$;

revoke all on public.roscon_config, public.roscon_tandas, public.roscon_sabores, public.roscon_cupos, public.roscon_franjas,
  public.roscon_pedidos, public.roscon_pedido_lineas, public.roscon_stripe_eventos from anon;

-- Foto del fabricante de cada premio (PNG sin fondo en /img/roscones/premios/ de la web)
alter table roscon_premios add column if not exists imagen text;

-- WhatsApp al cliente (encargo confirmado y «hoy recoges»); los manda la función roscones (wa_enviar), cron 'roscones-whatsapp' cada minuto
alter table roscon_pedidos
  add column if not exists wa_conf_estado text, add column if not exists wa_conf_at timestamptz,
  add column if not exists wa_rec_estado text, add column if not exists wa_rec_at timestamptz;
-- Fotos de los sabores (/img/roscones/sabores/*.webp en la web)
alter table roscon_sabores add column if not exists imagen text;
