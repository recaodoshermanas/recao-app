// Roscones de Reyes · función pública de la web (elrecao.com/roscones). Sin JWT: la llama cualquiera.
// Acciones:
//   catalogo            → días, sabores y franjas disponibles (nunca el cupo total)
//   pagar               → reserva el pedido y crea la sesión de Stripe Checkout; devuelve { url }
//   pedido {session_id} → el pedido de esa sesión (para /roscones/listo); el session_id hace de llave
//   cancelar {pedido_id} → el cliente volvió atrás en Stripe: se suelta la reserva
//   configurar_stripe   → (solo con x-cron-key) crea el webhook en Stripe y guarda su secreto
// El precio lo pone siempre el servidor. Solo el webhook marca un pedido como pagado.
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const sb = createClient(URL_SB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const WEB = "https://elrecao.com";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-key", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });
class Fallo extends Error { status: number; constructor(m: string, s = 400) { super(m); this.status = s; } }

const EVENTOS = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed", "checkout.session.expired", "charge.refunded"];

async function stripe(path: string, params?: Record<string, string>, opts: { method?: string; idem?: string } = {}) {
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  if (!key) throw new Fallo("El pago online todavía no está activado. Puedes encargarlo en la tienda.", 503);
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (params) headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (opts.idem) headers["Idempotency-Key"] = opts.idem;
  const r = await fetch(`https://api.stripe.com/v1/${path}`, { method: opts.method || (params ? "POST" : "GET"), headers, body: params ? new URLSearchParams(params) : undefined });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("stripe", path, r.status, JSON.stringify(out)); throw new Fallo("No se ha podido abrir el pago. Inténtalo otra vez en un momento.", 502); }
  return out;
}

const fechaLarga = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Madrid" });
const franjaTxt = (f: string) => { const [a, b] = f.split("-"); return `de ${a}:00 a ${b}:00`; };
const errorSql = (e: { message?: string } | null) => (e?.message || "No se ha podido hacer").replace(/^.*?ERROR:\s*/, "");

// Modo prueba: elrecao.com/roscones?prueba=CLAVE deja encargar con la venta cerrada (los pedidos quedan marcados PRUEBA)
async function esPrueba(b: any) {
  if (!b?.prueba) return false;
  const { data } = await sb.from("roscon_secretos").select("valor").eq("clave", "clave_prueba").maybeSingle();
  return !!data?.valor && String(b.prueba) === data.valor;
}

async function catalogo(b: any) {
  const { data, error } = await sb.rpc("roscon_catalogo");
  if (error) throw new Fallo(errorSql(error), 500);
  if (await esPrueba(b)) return { ...data, abierta: true, prueba: true };
  return data;
}

async function pagar(b: any) {
  const tel = String(b.telefono || "").replace(/\D/g, "").slice(-9);
  const lineas = Array.isArray(b.lineas) ? b.lineas.filter((l: any) => Number(l?.cantidad) > 0).map((l: any) => ({ sabor_id: Number(l.sabor_id), cantidad: Number(l.cantidad) })) : [];

  // Un teléfono solo tiene un pago a medias: si vuelve a intentarlo, se suelta el anterior
  const { data: previos } = await sb.from("roscon_pedidos").select("id,stripe_session_id").eq("telefono", tel).eq("origen", "web").eq("estado", "pendiente");
  for (const p of previos || []) {
    await sb.from("roscon_pedidos").update({ estado: "anulado", cerrado_at: new Date().toISOString(), notas: "Sustituido por un pago nuevo" }).eq("id", p.id).eq("estado", "pendiente");
    if (p.stripe_session_id) stripe(`checkout/sessions/${p.stripe_session_id}/expire`, {}).catch(() => {});
  }

  const { data: r, error } = await sb.rpc("roscon_reservar", {
    p_tanda: Number(b.tanda_id), p_franja: String(b.franja || ""), p_nombre: String(b.nombre || ""), p_telefono: tel, p_lineas: lineas, p_origen: "web", p_prueba: await esPrueba(b),
  });
  if (error) throw new Fallo(errorSql(error));

  const p: Record<string, string> = {
    mode: "payment",
    locale: "es",
    client_reference_id: r.id,
    "metadata[pedido_id]": r.id,
    "payment_intent_data[metadata][pedido_id]": r.id,
    "payment_intent_data[description]": `Roscones de Reyes · recogida ${r.fecha_recogida} ${r.franja}`,
    expires_at: String(Math.floor(Date.now() / 1000) + 30 * 60 + 30),
    success_url: `${WEB}/roscones/listo?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${WEB}/roscones?cancelado=${r.id}`, // Stripe no sustituye {CHECKOUT_SESSION_ID} aquí: el id del pedido hace de llave
    "custom_text[submit][message]": `Recoges en Recao el ${fechaLarga(r.fecha_recogida)}, ${franjaTxt(r.franja)}. Al pagar te damos tu código de recogida.`,
  };
  r.lineas.forEach((l: any, i: number) => {
    p[`line_items[${i}][quantity]`] = String(l.cantidad);
    p[`line_items[${i}][price_data][currency]`] = "eur";
    p[`line_items[${i}][price_data][unit_amount]`] = String(l.precio_cent);
    p[`line_items[${i}][price_data][product_data][name]`] = `Roscón de Reyes · ${l.nombre}`;
  });
  let ses;
  try {
    ses = await stripe("checkout/sessions", p, { idem: `roscon-${r.id}` });
  } catch (e) {
    await sb.from("roscon_pedidos").update({ estado: "anulado", cerrado_at: new Date().toISOString(), notas: "No se pudo abrir Stripe" }).eq("id", r.id);
    throw e;
  }
  await sb.from("roscon_pedidos").update({ stripe_session_id: ses.id }).eq("id", r.id);
  return { url: ses.url };
}

async function pedido(b: any) {
  const sid = String(b.session_id || "");
  if (!/^cs_[A-Za-z0-9_]{10,}$/.test(sid)) throw new Fallo("Enlace no válido", 404);
  const { data: fila } = await sb.from("roscon_pedidos").select("id,estado").eq("stripe_session_id", sid).maybeSingle();
  if (!fila) throw new Fallo("No encontramos ese pedido", 404);
  if (!["pagado", "entregado", "no_recogido"].includes(fila.estado)) return { estado: fila.estado };
  const { data } = await sb.rpc("roscon_pedido_json", { p_pedido: fila.id });
  const { id: _i, aviso: _a, origen: _o, pago: _p, ticket_caja: _t, reserva_hasta: _r, recordado_at: _d, ...publico } = data || {};
  return publico;
}

async function cancelar(b: any) {
  const id = String(b.pedido_id || "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: true };
  const { data: fila } = await sb.from("roscon_pedidos").update({ estado: "anulado", cerrado_at: new Date().toISOString(), notas: "Volvió atrás en el pago" })
    .eq("id", id).eq("origen", "web").eq("estado", "pendiente").select("stripe_session_id").maybeSingle();
  if (fila?.stripe_session_id) stripe(`checkout/sessions/${fila.stripe_session_id}/expire`, {}).catch(() => {});
  return { ok: true };
}

async function configurarStripe(req: Request) {
  const { data: cfg } = await sb.from("app_config").select("valor").eq("clave", "cron_key").maybeSingle();
  if (!cfg?.valor || req.headers.get("x-cron-key") !== String(cfg.valor)) throw new Fallo("No autorizado", 401);
  const url = `${URL_SB}/functions/v1/stripe-webhook`;
  const lista = await stripe("webhook_endpoints?limit=100");
  for (const w of lista.data || []) if (w.url === url) await stripe(`webhook_endpoints/${w.id}`, undefined, { method: "DELETE" });
  const p: Record<string, string> = { url, description: "Recao · roscones de Reyes" };
  EVENTOS.forEach((e, i) => (p[`enabled_events[${i}]`] = e));
  const w = await stripe("webhook_endpoints", p);
  const { error } = await sb.from("roscon_secretos").upsert([
    { clave: "stripe_webhook_secret", valor: w.secret }, { clave: "stripe_webhook_id", valor: w.id },
  ]);
  if (error) throw new Fallo(error.message, 500);
  return { ok: true, webhook: w.id, modo: w.livemode ? "real" : "pruebas", eventos: EVENTOS };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    switch (b.accion) {
      case "catalogo": return json(await catalogo(b));
      case "pagar": return json(await pagar(b));
      case "pedido": return json(await pedido(b));
      case "cancelar": return json(await cancelar(b));
      case "configurar_stripe": return json(await configurarStripe(req));
      default: throw new Fallo("Acción no válida");
    }
  } catch (e) {
    const f = e as Fallo;
    if (!f.status) console.error(e);
    return json({ error: f.message || "Error" }, f.status || 500);
  }
});
