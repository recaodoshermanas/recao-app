-- Datos de partida de la campaña 2026-27 (4 dic 2026): tradicional 25 €, sabores 32 €.
-- Tope 1000 por tanda y 250 de última hora (3 días o menos); sin tope por sabor. Plazas por franja provisionales.
-- La web sigue cerrada hasta abrirla en el panel (roscon_config.venta_abierta).
insert into public.roscon_tandas (fecha_recogida, cierre_at) values
  ('2026-12-19', '2026-12-18 12:00 Europe/Madrid'),
  ('2026-12-26', '2026-12-25 12:00 Europe/Madrid'),
  ('2027-01-02', '2027-01-01 12:00 Europe/Madrid'),
  ('2027-01-05', '2027-01-04 12:00 Europe/Madrid')
on conflict (fecha_recogida) do nothing;

insert into public.roscon_sabores (nombre, orden, precio_cent) values
  ('Tradicional', 0, 2500), ('Lotus', 1, 3200), ('Pistacho', 2, 3200), ('Kinder', 3, 3200), ('Happy Hippo', 4, 3200),
  ('Choco negro', 5, 3200), ('Choco blanco', 6, 3200), ('Oreo', 7, 3200)
on conflict (nombre) do nothing;

insert into public.roscon_franjas (tanda_id, franja, orden, plazas)
select t.id, f.franja, f.orden, 80 from public.roscon_tandas t
cross join (values ('14-16', 1), ('16-18', 2), ('18-20', 3), ('20-23', 4)) f(franja, orden)
on conflict do nothing;

insert into public.roscon_cupos (tanda_id, sabor_id, cupo)
select t.id, s.id, null from public.roscon_tandas t cross join public.roscon_sabores s
on conflict do nothing;

-- Limpieza de reservas vencidas
select cron.unschedule(jobid) from cron.job where jobname = 'roscones-caducar';
select cron.schedule('roscones-caducar', '*/5 * * * *', 'select public.roscon_caducar();');
