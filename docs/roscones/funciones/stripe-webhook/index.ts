// Webhook de Stripe para los roscones. Sin JWT: la seguridad es la firma de Stripe.
// Es lo único que marca un pedido de la web como pagado. Idempotente: Stripe puede repetir eventos.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ok = (msg = "ok") => new Response(JSON.stringify({ received: true, msg }), { headers: { "Content-Type": "application/json" } });

let secretoCache: string | null = null;
async function secreto() {
  if (Deno.env.get("STRIPE_WEBHOOK_SECRET")) return Deno.env.get("STRIPE_WEBHOOK_SECRET")!;
  if (secretoCache) return secretoCache;
  const { data } = await sb.from("roscon_secretos").select("valor").eq("clave", "stripe_webhook_secret").maybeSingle();
  secretoCache = data?.valor ?? null;
  return secretoCache;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
function igual(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

async function firmaValida(cuerpo: string, cabecera: string | null, sec: string) {
  if (!cabecera) return false;
  const partes = cabecera.split(",").map((x) => x.split("="));
  const t = partes.find(([k]) => k === "t")?.[1];
  const firmas = partes.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !firmas.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const clave = await crypto.subtle.importKey("raw", new TextEncoder().encode(sec), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const esperada = hex(await crypto.subtle.sign("HMAC", clave, new TextEncoder().encode(`${t}.${cuerpo}`)));
  return firmas.some((f) => igual(f, esperada));
}

// Puntos del Recao del encargo: los suma la función «roscones» (si el teléfono es de un socio). Si falla, no frena el cobro.
async function sumarPuntos(pedidoId: string) {
  try {
    const { data: cfg } = await sb.from("app_config").select("valor").eq("clave", "cron_key").maybeSingle();
    await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/roscones`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-cron-key": String(cfg?.valor ?? "") },
      body: JSON.stringify({ accion: "sumar_puntos_interno", pedido_id: pedidoId }), signal: AbortSignal.timeout(8000),
    });
  } catch (e) { console.error("puntos", e); }
}

async function procesar(ev: any): Promise<{ pedido?: string; resultado: string }> {
  const o = ev.data?.object || {};
  switch (ev.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const pid = o.metadata?.pedido_id || o.client_reference_id;
      if (!pid) return { resultado: "sin pedido" };
      if (o.payment_status !== "paid") return { pedido: pid, resultado: `esperando pago (${o.payment_status})` };
      const { data, error } = await sb.rpc("roscon_marcar_pagado", {
        p_pedido: pid, p_payment_intent: typeof o.payment_intent === "string" ? o.payment_intent : o.payment_intent?.id ?? null,
        p_email: o.customer_details?.email ?? null,
      });
      if (error) throw new Error(error.message);
      await sumarPuntos(pid);
      return { pedido: pid, resultado: `pagado ${data?.codigo ?? ""}${data?.aviso ? " · " + data.aviso : ""}` };
    }
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const pid = o.metadata?.pedido_id || o.client_reference_id;
      if (!pid) return { resultado: "sin pedido" };
      await sb.from("roscon_pedidos").update({ estado: "caducado" }).eq("id", pid).eq("estado", "pendiente");
      return { pedido: pid, resultado: "caducado" };
    }
    case "charge.refunded": {
      const pi = typeof o.payment_intent === "string" ? o.payment_intent : o.payment_intent?.id;
      if (!pi) return { resultado: "sin payment_intent" };
      const total = o.amount_refunded >= o.amount;
      const cambio = total
        ? { estado: "reembolsado", cerrado_at: new Date().toISOString(), cerrado_por_nombre: "Stripe" }
        : { aviso: `Devolución parcial en Stripe: ${(o.amount_refunded / 100).toFixed(2)} €` };
      const { data } = await sb.from("roscon_pedidos").update(cambio).eq("stripe_payment_intent", pi)
        .in("estado", ["pagado", "entregado", "no_recogido"]).select("id").maybeSingle();
      return { pedido: data?.id, resultado: total ? "reembolsado" : "devolución parcial" };
    }
    default:
      return { resultado: "ignorado" };
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  const cuerpo = await req.text(); // en crudo: la firma va sobre el texto exacto
  const sec = await secreto();
  if (!sec || !(await firmaValida(cuerpo, req.headers.get("stripe-signature"), sec))) {
    return new Response("firma no válida", { status: 400 });
  }
  const ev = JSON.parse(cuerpo);
  const { data: ya } = await sb.from("roscon_stripe_eventos").select("id").eq("id", ev.id).maybeSingle();
  if (ya) return ok("repetido");
  try {
    const r = await procesar(ev);
    await sb.from("roscon_stripe_eventos").upsert({ id: ev.id, tipo: ev.type, pedido_id: r.pedido ?? null, resultado: r.resultado });
    return ok(r.resultado);
  } catch (e) {
    console.error("webhook", ev.type, e);
    return new Response("error", { status: 500 }); // Stripe lo reintenta
  }
});
