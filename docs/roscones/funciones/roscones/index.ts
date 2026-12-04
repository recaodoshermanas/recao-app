// Roscones de Reyes · función pública de la web (elrecao.com/roscones). Sin JWT: la llama cualquiera.
// Acciones:
//   catalogo            → días, sabores y franjas disponibles (nunca el cupo total)
//   pagar               → reserva el pedido y crea la sesión de Stripe Checkout; devuelve { url }
//   pedido {session_id} → el pedido de esa sesión (para /roscones/listo); el session_id hace de llave
//   cancelar {pedido_id} → el cliente volvió atrás en Stripe: se suelta la reserva
//   sumar_puntos {session_id, token?} → suma los Puntos del Recao del encargo (socio por sesión de la web o por teléfono)
//   sumar_puntos_interno {pedido_id} → (x-cron-key) lo mismo, lo llama el webhook al cobrar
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
  const { data, error } = await sb.rpc("roscon_catalogo_web");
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
  // Socio con sesión abierta en la web: sus puntos van a su tarjeta aunque el teléfono del encargo sea otro
  const socio = await socioDeSesion(b.token);
  await sb.from("roscon_pedidos").update({ stripe_session_id: ses.id, ...(socio ? { puntos_cliente: socio } : {}) }).eq("id", r.id);
  return { url: ses.url };
}

async function pedido(b: any) {
  const sid = String(b.session_id || "");
  if (!/^cs_[A-Za-z0-9_]{10,}$/.test(sid)) throw new Fallo("Enlace no válido", 404);
  const { data: fila } = await sb.from("roscon_pedidos").select("id,estado").eq("stripe_session_id", sid).maybeSingle();
  if (!fila) throw new Fallo("No encontramos ese pedido", 404);
  if (!["pagado", "entregado", "no_recogido"].includes(fila.estado)) return { estado: fila.estado };
  const { data } = await sb.rpc("roscon_pedido_json", { p_pedido: fila.id });
  const { data: pt } = await sb.from("roscon_pedidos").select("puntos,puntos_estado").eq("id", fila.id).maybeSingle();
  if (data) { data.puntos = pt?.puntos ?? Math.round(data.total_cent / 100); data.puntos_estado = pt?.puntos_estado ?? null; }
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

// ───────── Puntos del Recao (LoyaltyDog) ─────────
// Los encargos de la web no pasan por el TPV: se suman aquí, 1 punto por euro (igual que en caja). Una sola vez por pedido.
const LD = "https://api.loyalty.dog";
let LDKEY = "", PROG = "";
async function ld(path: string, body?: unknown) {
  if (!LDKEY) { const { data } = await sb.from("app_config").select("valor").eq("clave", "loyaltydog_api_key").maybeSingle(); LDKEY = String(data?.valor || ""); }
  const r = await fetch(LD + path, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${LDKEY}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`LoyaltyDog ${r.status} ${t.slice(0, 200)}`);
  try { return JSON.parse(t); } catch { return null; }
}
async function prog() { if (!PROG) PROG = (await ld("/v2/loyalty/programs"))?.[0]?.id; return PROG; }
async function sha(s: string) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
async function socioDeSesion(token?: string) {
  if (!token || String(token).length < 20) return null;
  const { data } = await sb.from("cliente_sesiones").select("cliente_id,expira").eq("token_hash", await sha(String(token))).maybeSingle();
  return data && new Date(data.expira) > new Date() ? String(data.cliente_id) : null;
}

async function sumarPuntos(pedidoId: string, token?: string) {
  const { data: p } = await sb.from("roscon_pedidos").select("id,telefono,total_cent,puntos,puntos_estado,puntos_cliente,origen,estado").eq("id", pedidoId).maybeSingle();
  if (!p) throw new Fallo("Pedido no encontrado", 404);
  if (p.puntos_estado === "sumados") return { estado: "sumados", puntos: p.puntos, ya: true };
  const { data: tomado } = await sb.rpc("roscon_tomar_puntos", { p_pedido: pedidoId });
  if (!tomado) return { estado: p.puntos_estado || "no_aplica", puntos: p.puntos ?? null };
  const puntos = Math.round(p.total_cent / 100);
  try {
    let cliente = (await socioDeSesion(token)) || p.puntos_cliente || null;
    if (!cliente) { const { data: s } = await sb.rpc("ld_socio_por_tel", { t: p.telefono }); cliente = s?.[0]?.id ?? null; }
    if (!cliente) {
      await sb.from("roscon_pedidos").update({ puntos_estado: "sin_socio", puntos }).eq("id", pedidoId);
      return { estado: "sin_socio", puntos };
    }
    const P = await prog();
    await ld(`/v2/loyalty/programs/${P}/customers/${cliente}/points/add`, { points: puntos });
    let total: number | null = null;
    try { total = Number((await ld(`/v2/loyalty/programs/${P}/customers/${cliente}`))?.points ?? NaN); if (!isNaN(total)) await sb.from("ld_clientes").update({ puntos: total }).eq("id", cliente); else total = null; } catch { /* */ }
    await sb.from("roscon_pedidos").update({ puntos_estado: "sumados", puntos, puntos_cliente: cliente, puntos_at: new Date().toISOString(), puntos_error: null }).eq("id", pedidoId);
    return { estado: "sumados", puntos, total };
  } catch (e) {
    await sb.from("roscon_pedidos").update({ puntos_estado: "error", puntos, puntos_error: String((e as Error).message || e).slice(0, 300) }).eq("id", pedidoId);
    console.error("puntos", e);
    return { estado: "error", puntos };
  }
}

async function sumarPuntosWeb(b: any) {
  const sid = String(b.session_id || "");
  if (!/^cs_[A-Za-z0-9_]{10,}$/.test(sid)) throw new Fallo("Enlace no válido", 404);
  const { data: fila } = await sb.from("roscon_pedidos").select("id").eq("stripe_session_id", sid).maybeSingle();
  if (!fila) throw new Fallo("No encontramos ese pedido", 404);
  return await sumarPuntos(fila.id, b.token);
}

async function cronKeyOk(req: Request) {
  const { data: cfg } = await sb.from("app_config").select("valor").eq("clave", "cron_key").maybeSingle();
  return !!cfg?.valor && req.headers.get("x-cron-key") === String(cfg.valor);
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
      case "sumar_puntos": return json(await sumarPuntosWeb(b));
      case "sumar_puntos_interno": if (!(await cronKeyOk(req))) throw new Fallo("No autorizado", 401); return json(await sumarPuntos(String(b.pedido_id || "")));
      case "configurar_stripe": return json(await configurarStripe(req));
      default: throw new Fallo("Acción no válida");
    }
  } catch (e) {
    const f = e as Fallo;
    if (!f.status) console.error(e);
    return json({ error: f.message || "Error" }, f.status || 500);
  }
});
