// Producto · Roscones de Reyes: cómo va cada día de recogida, pedido a La Canela (avance + final), avisos y ajustes.
// La capacidad es dinámica: tope por día + tope de última hora (lo encargado con pocos días de antelación).
// El mostrador es la misma pantalla que usa la tienda (src/views/roscones/RosconesTienda.jsx).
import { useCallback, useEffect, useState } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { Cargando, avisar, confirmar, Pestanas, fechaCorta } from "../ui.jsx";
import { eur } from "../fmt.js";
import { RosconesTienda } from "../../../src/views/roscones/RosconesTienda.jsx";

const msg = (e) => { const t = String(e?.message || e || ""); const m = /"message"\s*:\s*"([^"]+)"/.exec(t); return m ? m[1] : t || "No se ha podido"; };
const WEB = "https://elrecao.com/roscones";
const diaLargo = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
const diaCorto = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "numeric" });
const hora = (ts) => new Date(ts).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const aLocal = (ts) => { const d = new Date(ts); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const pill = (bg, fg, t) => <span style={{ fontSize: 11, fontWeight: 800, padding: "2px 9px", borderRadius: 999, background: bg, color: fg, whiteSpace: "nowrap" }}>{t}</span>;

export function Roscones() {
  const [tab, setTab] = useState("dias");
  return (
    <>
      <div className="card mt">
        <div className="head"><div><h2>Roscones de Reyes</h2><p className="sub">Encargos de la web (pago con Stripe) y de la tienda (pago en caja). Desde aquí se controla cuánto se acepta, se manda el pedido a La Canela y se resuelven los avisos.</p></div></div>
        <Pestanas valor={tab} onChange={setTab} opciones={[{ id: "dias", label: "Días y pedido a La Canela" }, { id: "mostrador", label: "Mostrador" }, { id: "ajustes", label: "Precios y límites" }]} etiqueta="Roscones" />
      </div>
      {tab === "dias" && <Dias />}
      {tab === "mostrador" && <div className="card mt"><RosconesTienda /></div>}
      {tab === "ajustes" && <Ajustes />}
    </>
  );
}

// ───────── Días ─────────
function Dias() {
  const [datos, setDatos] = useState(null);
  const [cfg, setCfg] = useState(null);
  const cargar = useCallback(async () => {
    try {
      const [r, c] = await Promise.all([sb.rpc("roscon_resumen"), sb.select("roscon_config", "select=*")]);
      setDatos(r || []); setCfg(c[0]);
    } catch (e) { avisar(msg(e), "mal"); setDatos((x) => x || []); }
  }, []);
  useEffect(() => { cargar(); const t = setInterval(cargar, 60000); return () => clearInterval(t); }, [cargar]);
  if (!datos || !cfg) return <Cargando />;

  const abrirVenta = async (v) => {
    if (!(await confirmar(v ? "¿Abrir los encargos en la web? A partir de ahora cualquiera puede encargar y pagar." : "¿Cerrar los encargos en la web? Los ya pagados se mantienen."))) return;
    try { await sb.update("roscon_config", "id=eq.1", { venta_abierta: v, actualizado_en: new Date().toISOString() }); avisar(v ? "Encargos abiertos en la web" : "Encargos cerrados en la web"); cargar(); } catch (e) { avisar(msg(e), "mal"); }
  };
  const totalWeb = datos.reduce((s, d) => s + d.cobrado_web_cent, 0), totalCaja = datos.reduce((s, d) => s + d.cobrado_caja_cent, 0);
  const avisos = datos.flatMap((d) => d.avisos.map((a) => ({ ...a, fecha: d.tanda.fecha_recogida })));

  return (
    <>
      <div className="card mt" style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}><b>Web</b>{cfg.venta_abierta ? pill("#E4F2E4", "#2E6B2E", "Abierta") : pill("#F0ECE2", "#5E5444", "Cerrada")}</div>
          <p className="sub" style={{ margin: "4px 0 0" }}>Cobrado: {eur(totalWeb / 100, 2)} en la web (lo controla Finanzas) · {eur(totalCaja / 100, 2)} en caja.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <a className="btn-l" href={WEB} target="_blank" rel="noopener">Ver la página</a>
          <button className={cfg.venta_abierta ? "btn-l" : "btn"} onClick={() => abrirVenta(!cfg.venta_abierta)}>{cfg.venta_abierta ? "Cerrar encargos en la web" : "Abrir encargos en la web"}</button>
        </div>
      </div>

      {avisos.length > 0 && (
        <div className="card mt" style={{ borderColor: "#E5A79B" }}>
          <div className="head"><div><h2>Avisos ({avisos.length})</h2><p className="sub">Pagos que llegaron sin sitio o devoluciones parciales. Decide si se sirve o se devuelve (la devolución de la web se hace en Stripe; la de tienda, en caja).</p></div></div>
          {avisos.map((a) => <Aviso key={a.id} a={a} onCambio={cargar} />)}
        </div>
      )}

      {datos.map((d) => <Dia key={d.tanda.id} d={d} cfg={cfg} onCambio={cargar} />)}
    </>
  );
}

function Aviso({ a, onCambio }) {
  const hacer = async (fn, args, ok) => { try { await sb.rpc(fn, args); avisar(ok); onCambio(); } catch (e) { avisar(msg(e), "mal"); } };
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between", padding: "10px 0", borderTop: "1px solid var(--grid)" }}>
      <div><b>{a.codigo} · {a.nombre}</b> · {fechaCorta(a.fecha)} {a.franja} · {(a.lineas || []).map((l) => `${l.cantidad} ${l.nombre}`).join(" + ")} · {eur(a.total_cent / 100, 2)}<br /><small style={{ color: "var(--down)" }}>{a.aviso}</small></div>
      <div style={{ display: "flex", gap: 6 }}>
        <button className="btn-l" onClick={() => hacer("roscon_quitar_aviso", { p_pedido: a.id }, "Se sirve: aviso quitado")}>Se sirve</button>
        <button className="btn-l" onClick={async () => { if (await confirmar("¿Anular este encargo? Haz antes la devolución (Stripe o caja).")) hacer("roscon_anular", { p_pedido: a.id, p_motivo: "Anulado por dirección tras aviso" }, "Encargo anulado"); }}>Anular (ya devuelto)</button>
      </div>
    </div>
  );
}

function Dia({ d, cfg, onCambio }) {
  const t = d.tanda, libre = d.libre || {};
  const encargados = d.sabores.reduce((s, x) => s + x.encargados, 0);
  const reservados = d.sabores.reduce((s, x) => s + x.reservados, 0);
  const ultimo = d.envios[d.envios.length - 1];
  const yaPedido = ultimo ? ultimo.totales : {};
  const pedir = d.sabores.map((s) => ({ ...s, total: s.encargados + s.extra_venta, antes: Number(yaPedido[String(s.sabor_id)] || 0) })).filter((s) => s.total > 0 || s.antes > 0);
  const cambios = pedir.filter((s) => s.total !== s.antes);
  const totalPedir = pedir.reduce((s, x) => s + x.total, 0);
  const pasado = new Date(`${t.fecha_recogida}T23:59:00`) < new Date();
  const tramo = (cfg.tramos || []).slice().sort((a, b) => b.dias - a.dias)[0];
  const enTramo = libre.tramo;
  const estado = pasado ? pill("#F0ECE2", "#5E5444", "Pasado") : d.cerrada ? pill("#FBF0DA", "#7A5410", "Encargos cerrados") : !t.activa ? pill("#F0ECE2", "#5E5444", "Desactivado") : enTramo ? pill("#FBEAE7", "#A3362B", "Última hora") : pill("#E4F2E4", "#2E6B2E", "Abierto");

  const texto = (tipo) => {
    const cab = `Hola, pedido de roscones de Recao para el ${diaCorto(t.fecha_recogida)} (entrega entre las 12:00 y las 13:00).`;
    if (tipo === "avance") return `${cab}\nAvance de lo que llevamos encargado hasta hoy:\n${pedir.map((s) => `· ${s.nombre}: ${s.total}`).join("\n")}\nTotal: ${totalPedir} roscones.\nOs confirmamos el pedido final el ${hora(t.cierre_at)}. ¡Gracias!`;
    if (!ultimo) return `${cab}\nPedido final:\n${pedir.map((s) => `· ${s.nombre}: ${s.total}`).join("\n")}\nTotal: ${totalPedir} roscones. ¡Gracias!`;
    return `${cab}\nPedido final (total ${totalPedir} roscones):\n${pedir.map((s) => `· ${s.nombre}: ${s.total}${s.total !== s.antes ? ` (${s.total > s.antes ? "+" : ""}${s.total - s.antes} respecto al avance)` : ""}`).join("\n")}\n¡Gracias!`;
  };
  const enviar = async (tipo) => {
    const tx = texto(tipo);
    try { await navigator.clipboard.writeText(tx); } catch { /* sin portapapeles */ }
    const tel = String(cfg.whatsapp_canela || "").replace(/\D/g, "");
    window.open(`https://wa.me/${tel ? (tel.length === 9 ? "34" + tel : tel) : ""}?text=${encodeURIComponent(tx)}`, "_blank", "noopener");
    if (!(await confirmar("¿Lo has mandado a La Canela? Se apunta como enviado con los totales de ahora."))) return;
    try { await sb.rpc("roscon_registrar_envio", { p_tanda: t.id, p_tipo: tipo, p_texto: tx }); avisar("Pedido apuntado como enviado"); onCambio(); } catch (e) { avisar(msg(e), "mal"); }
  };

  return (
    <div className="card mt">
      <div className="head" style={{ alignItems: "flex-start" }}>
        <div>
          <h2 style={{ textTransform: "capitalize" }}>{diaLargo(t.fecha_recogida)} {estado}</h2>
          <p className="sub">Encargos hasta el {hora(t.cierre_at)} · {d.pedidos} encargos ({d.entregados} entregados{d.no_recogidos ? `, ${d.no_recogidos} no recogidos` : ""}) · web {eur(d.cobrado_web_cent / 100, 2)} · caja {eur(d.cobrado_caja_cent / 100, 2)}</p>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12, margin: "8px 0 14px" }}>
        <Medidor titulo="Tope del día" usado={libre.usado} max={t.cupo_total} nota={t.cupo_total == null ? "Sin tope" : `Quedan ${Math.max(0, t.cupo_total - libre.usado)}`} />
        {tramo && <Medidor titulo={`Última hora (≤ ${tramo.dias} días antes)`} usado={enTramo ? enTramo.usado : 0} max={tramo.max} nota={enTramo ? `Activo: quedan ${Math.max(0, tramo.max - enTramo.usado)}` : `Empieza el ${fechaCorta(new Date(new Date(`${t.fecha_recogida}T12:00:00`).getTime() - tramo.dias * 864e5).toISOString())}`} />}
        <div style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 12 }}>
          <small style={{ color: "var(--muted)" }}>Franjas (encargos / plazas)</small>
          {d.franjas.map((f) => <div key={f.franja} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}><span>{f.franja}</span><b style={{ color: f.pedidos >= f.plazas ? "var(--down)" : undefined }}>{f.pedidos} / {f.plazas}</b></div>)}
        </div>
      </div>

      <div className="tabla-scroll">
        <table className="ranking">
          <thead><tr><th>Sabor</th><th className="r">Web</th><th className="r">Tienda</th><th className="r">Encargados</th><th className="r">Pagando ahora</th><th className="r">Extra venta</th><th className="r">A pedir</th><th className="r">Ya pedido</th></tr></thead>
          <tbody>
            {d.sabores.filter((s) => s.encargados || s.reservados || s.extra_venta || s.cupo !== 0).map((s) => (
              <tr key={s.sabor_id}>
                <td><span className="pn">{s.nombre}</span>{s.cupo != null && <small>Tope propio: {s.cupo}</small>}</td>
                <td className="r">{s.web}</td><td className="r">{s.tienda}</td><td className="r"><b>{s.encargados}</b></td><td className="r">{s.reservados || ""}</td>
                <td className="r"><ExtraVenta tanda={t.id} s={s} onCambio={onCambio} /></td>
                <td className="r"><b>{s.encargados + s.extra_venta}</b></td>
                <td className="r">{ultimo ? Number(yaPedido[String(s.sabor_id)] || 0) : "–"}</td>
              </tr>
            ))}
            <tr><td><b>Total</b></td><td /><td /><td className="r"><b>{encargados}</b></td><td className="r">{reservados || ""}</td><td /><td className="r"><b>{totalPedir}</b></td><td className="r">{ultimo ? Object.values(yaPedido).reduce((a, b) => a + Number(b), 0) : "–"}</td></tr>
          </tbody>
        </table>
      </div>

      {!pasado && (
        <div style={{ marginTop: 14, padding: 14, borderRadius: 14, background: "color-mix(in srgb, var(--amarillo) 14%, transparent)" }}>
          <b>Pedido a La Canela</b>
          <p className="sub" style={{ margin: "4px 0 10px" }}>
            {d.envios.length === 0 ? (enTramo || d.cerrada ? "Aún no se le ha dicho nada. Manda ya el avance o el pedido." : `Manda el avance antes de que empiece la última hora, para que sepan el grueso con margen. El pedido final, tras el cierre (${hora(t.cierre_at)}).`)
              : `Último envío (${ultimo.tipo}): ${hora(ultimo.enviado_en)} por ${ultimo.enviado_por}. ${cambios.length ? `Desde entonces cambia: ${cambios.map((s) => `${s.nombre} ${s.total - s.antes > 0 ? "+" : ""}${s.total - s.antes}`).join(", ")}.` : "No ha cambiado nada desde entonces."}`}
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {!d.cerrada && <button className="btn-l" disabled={!totalPedir} onClick={() => enviar("avance")}>Mandar avance por WhatsApp</button>}
            <button className={d.cerrada ? "btn" : "btn-l"} disabled={!totalPedir} onClick={() => enviar("final")}>Mandar pedido final por WhatsApp</button>
          </div>
          {d.envios.length > 0 && (
            <details style={{ marginTop: 10 }}><summary style={{ cursor: "pointer", fontSize: 13 }}>Ver lo enviado ({d.envios.length})</summary>
              {d.envios.slice().reverse().map((e) => <pre key={e.id} style={{ whiteSpace: "pre-wrap", fontSize: 12.5, background: "var(--card)", border: "1px solid var(--line)", borderRadius: 10, padding: 10, marginTop: 8 }}>{hora(e.enviado_en)} · {e.tipo} · {e.enviado_por}{"\n"}{e.texto}</pre>)}
            </details>
          )}
        </div>
      )}
    </div>
  );
}

function Medidor({ titulo, usado = 0, max, nota }) {
  const p = max ? Math.min(100, Math.round((usado / max) * 100)) : 0;
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 12 }}>
      <small style={{ color: "var(--muted)" }}>{titulo}</small>
      <div style={{ fontSize: 22, fontWeight: 800 }}>{usado}{max != null ? <span style={{ fontSize: 14, color: "var(--muted)" }}> / {max}</span> : null}</div>
      {max != null && <div className="barra-h" style={{ width: "100%" }}><i style={{ width: `${p}%`, background: p >= 90 ? "var(--down)" : "var(--amarillo)" }} /></div>}
      <small style={{ color: "var(--muted)" }}>{nota}</small>
    </div>
  );
}

function ExtraVenta({ tanda, s, onCambio }) {
  const [v, setV] = useState(String(s.extra_venta));
  useEffect(() => setV(String(s.extra_venta)), [s.extra_venta]);
  const guardar = async () => {
    const n = Math.max(0, Math.round(Number(v) || 0));
    if (n === s.extra_venta) return;
    try { await sb.update("roscon_cupos", `tanda_id=eq.${tanda}&sabor_id=eq.${s.sabor_id}`, { extra_venta: n }); onCambio(); } catch (e) { avisar(msg(e), "mal"); }
  };
  return <input aria-label={`Extra para venta sin encargo de ${s.nombre}`} value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))} onBlur={guardar} inputMode="numeric" style={{ width: 56, textAlign: "right" }} />;
}

// ───────── Ajustes ─────────
function Ajustes() {
  const [d, setD] = useState(null);
  const cargar = useCallback(async () => {
    try {
      const [cfg, tandas, sabores, franjas, cupos, premios] = await Promise.all([
        sb.select("roscon_config", "select=*"), sb.select("roscon_tandas", "select=*&order=fecha_recogida"),
        sb.select("roscon_sabores", "select=*&order=orden,id"), sb.select("roscon_franjas", "select=*&order=tanda_id,orden"),
        sb.select("roscon_cupos", "select=*"), sb.select("roscon_premios", "select=*&order=orden,id"),
      ]);
      setD({ cfg: cfg[0], tandas, sabores, franjas, cupos, premios });
    } catch (e) { avisar(msg(e), "mal"); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  if (!d) return <Cargando />;
  const guardar = async (tabla, q, cambio, ok = "Guardado") => { try { await sb.update(tabla, q, cambio); avisar(ok); cargar(); } catch (e) { avisar(msg(e), "mal"); } };

  return (
    <>
      <Premios premios={d.premios} texto={d.cfg.premios_texto} onCambio={cargar} />

      <div className="card mt">
        <div className="head"><div><h2>Límites de La Canela</h2><p className="sub">Lo que se puede encargar depende de la antelación. Cada día tiene su tope total, y además lo que se encarga en los últimos días tiene un tope propio, porque La Canela no puede aceptar mucho con poco margen.</p></div></div>
        <Tramos cfg={d.cfg} onGuardar={(tramos) => guardar("roscon_config", "id=eq.1", { tramos, actualizado_en: new Date().toISOString() }, "Límites guardados")} />
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 14 }}>
          <Campo etiqueta="WhatsApp de La Canela (para el pedido)" valor={d.cfg.whatsapp_canela || ""} onGuardar={(v) => guardar("roscon_config", "id=eq.1", { whatsapp_canela: v.replace(/\D/g, "") || null })} />
          <Campo etiqueta="La web enseña «quedan N» desde" valor={String(d.cfg.umbral_quedan)} num onGuardar={(v) => guardar("roscon_config", "id=eq.1", { umbral_quedan: Number(v) || 5 })} />
        </div>
      </div>

      <div className="card mt">
        <div className="head"><div><h2>Días de recogida</h2><p className="sub">Cierre = hasta cuándo se puede encargar (normalmente el día anterior a las 12:00). Si La Canela no recibe pedidos un festivo, adelanta el cierre.</p></div></div>
        <div className="tabla-scroll"><table className="ranking">
          <thead><tr><th>Día</th><th>Cierre de encargos</th><th className="r">Tope del día</th><th>Plazas por franja</th><th>Activo</th></tr></thead>
          <tbody>{d.tandas.map((t) => (
            <tr key={t.id}>
              <td style={{ textTransform: "capitalize" }}>{fechaCorta(t.fecha_recogida)}</td>
              <td><input type="datetime-local" defaultValue={aLocal(t.cierre_at)} onBlur={(e) => e.target.value && new Date(e.target.value).getTime() !== new Date(t.cierre_at).getTime() && guardar("roscon_tandas", `id=eq.${t.id}`, { cierre_at: new Date(e.target.value).toISOString() }, "Cierre cambiado")} aria-label="Cierre de encargos" /></td>
              <td className="r"><input defaultValue={t.cupo_total ?? ""} placeholder="sin tope" inputMode="numeric" style={{ width: 80, textAlign: "right" }} aria-label="Tope del día" onBlur={(e) => { const v = e.target.value.trim(); const n = v === "" ? null : Math.max(0, Number(v) || 0); if (n !== t.cupo_total) guardar("roscon_tandas", `id=eq.${t.id}`, { cupo_total: n }); }} /></td>
              <td>{d.franjas.filter((f) => f.tanda_id === t.id).map((f) => (
                <label key={f.franja} style={{ display: "inline-flex", alignItems: "center", gap: 4, marginRight: 8, fontSize: 12.5 }}>{f.franja}
                  <input defaultValue={f.plazas} inputMode="numeric" style={{ width: 46, textAlign: "right" }} aria-label={`Plazas ${f.franja}`} onBlur={(e) => { const n = Math.max(0, Number(e.target.value) || 0); if (n !== f.plazas) guardar("roscon_franjas", `tanda_id=eq.${t.id}&franja=eq.${f.franja}`, { plazas: n }); }} /></label>
              ))}</td>
              <td><input type="checkbox" checked={t.activa} onChange={(e) => guardar("roscon_tandas", `id=eq.${t.id}`, { activa: e.target.checked })} aria-label="Día activo" /></td>
            </tr>
          ))}</tbody>
        </table></div>
      </div>

      <div className="card mt">
        <div className="head"><div><h2>Sabores y precios</h2><p className="sub">El precio es el que cobra la web y el que sale en la tienda. Un tope por sabor solo hace falta si La Canela limita ese sabor; si no, déjalo vacío y manda el tope del día.</p></div></div>
        <div className="tabla-scroll"><table className="ranking">
          <thead><tr><th>Sabor</th><th className="r">Precio (€)</th><th>Descripción en la web</th><th>Tope por día (opcional)</th><th>A la venta</th></tr></thead>
          <tbody>{d.sabores.map((s) => (
            <tr key={s.id}>
              <td><span className="pn">{s.nombre}</span></td>
              <td className="r"><input defaultValue={s.precio_cent != null ? (s.precio_cent / 100).toFixed(2).replace(".", ",") : ""} inputMode="decimal" style={{ width: 70, textAlign: "right" }} aria-label={`Precio ${s.nombre}`} onBlur={(e) => { const c = Math.round(Number(e.target.value.replace(",", ".")) * 100); if (c > 0 && c !== s.precio_cent) guardar("roscon_sabores", `id=eq.${s.id}`, { precio_cent: c }, "Precio cambiado"); }} /></td>
              <td><input defaultValue={s.descripcion || ""} placeholder="Opcional" style={{ width: "100%", minWidth: 180 }} aria-label={`Descripción ${s.nombre}`} onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== s.descripcion) guardar("roscon_sabores", `id=eq.${s.id}`, { descripcion: v }); }} /></td>
              <td><TopeSabor sabor={s} tandas={d.tandas} cupos={d.cupos} onGuardar={guardar} /></td>
              <td><input type="checkbox" checked={s.activo} onChange={(e) => guardar("roscon_sabores", `id=eq.${s.id}`, { activo: e.target.checked })} aria-label={`${s.nombre} a la venta`} /></td>
            </tr>
          ))}</tbody>
        </table></div>
      </div>
    </>
  );
}

function TopeSabor({ sabor, tandas, cupos, onGuardar }) {
  const c = cupos.filter((x) => x.sabor_id === sabor.id);
  const iguales = c.every((x) => x.cupo === (c[0] || {}).cupo);
  const valor = iguales ? (c[0]?.cupo ?? "") : "varios";
  return <input defaultValue={valor} placeholder="sin tope" style={{ width: 80, textAlign: "right" }} aria-label={`Tope de ${sabor.nombre} por día`} title="El mismo tope para todos los días. 0 = no se vende." onBlur={(e) => { const v = e.target.value.trim(); if (v === String(valor) || v === "varios") return; const n = v === "" ? null : Math.max(0, Number(v) || 0); onGuardar("roscon_cupos", `sabor_id=eq.${sabor.id}&tanda_id=in.(${tandas.map((t) => t.id).join(",")})`, { cupo: n }); }} />;
}

function Tramos({ cfg, onGuardar }) {
  const [t, setT] = useState(cfg.tramos || []);
  useEffect(() => setT(cfg.tramos || []), [cfg.tramos]);
  const cambia = (i, k, v) => setT((x) => x.map((r, j) => (j === i ? { ...r, [k]: Math.max(0, Number(v) || 0) } : r)));
  return (
    <div>
      {t.map((r, i) => (
        <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", margin: "6px 0" }}>
          <span>Lo encargado con</span>
          <input value={r.dias} onChange={(e) => cambia(i, "dias", e.target.value)} inputMode="numeric" style={{ width: 50, textAlign: "right" }} aria-label="Días de antelación" />
          <span>días o menos de antelación, como mucho</span>
          <input value={r.max} onChange={(e) => cambia(i, "max", e.target.value)} inputMode="numeric" style={{ width: 70, textAlign: "right" }} aria-label="Máximo de roscones" />
          <span>roscones por día.</span>
          <button className="btn-l" onClick={() => setT((x) => x.filter((_, j) => j !== i))}>Quitar</button>
        </div>
      ))}
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button className="btn-l" onClick={() => setT((x) => [...x, { dias: 1, max: 100 }])}>Añadir otro tramo</button>
        <button className="btn" onClick={() => onGuardar(t.filter((r) => r.dias >= 0 && r.max >= 0))}>Guardar límites</button>
      </div>
      <p className="sub" style={{ marginTop: 6 }}>Ejemplo: con «3 días, 250», para el 5 de enero se pueden encargar hasta 1000 (tope del día) con tiempo, pero del 2 de enero en adelante solo entran 250 más.</p>
    </div>
  );
}

function Campo({ etiqueta, valor, onGuardar, num }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>{etiqueta}
      <input defaultValue={valor} inputMode={num ? "numeric" : "tel"} style={{ width: 200 }} onBlur={(e) => e.target.value !== valor && onGuardar(e.target.value)} />
    </label>
  );
}

// Premios que van dentro de los roscones (los pone La Canela). Salen en elrecao.com/roscones; los «destacados» van arriba y en la portada.
function Premios({ premios, texto, onCambio }) {
  const [nuevo, setNuevo] = useState({ nombre: "", cantidad: "1" });
  const total = premios.filter((p) => p.activo).reduce((t, p) => t + (p.cantidad || 1), 0);
  const cambiar = async (id, cambio) => { try { await sb.update("roscon_premios", `id=eq.${id}`, cambio); onCambio(); } catch (e) { avisar(msg(e), "mal"); } };
  const anadir = async () => {
    if (nuevo.nombre.trim().length < 2) return;
    try { await sb.insert("roscon_premios", { nombre: nuevo.nombre.trim(), cantidad: Math.max(1, Number(nuevo.cantidad) || 1), orden: (premios.at(-1)?.orden || 0) + 1 }); setNuevo({ nombre: "", cantidad: "1" }); avisar("Premio añadido"); onCambio(); } catch (e) { avisar(msg(e), "mal"); }
  };
  return (
    <div className="card mt">
      <div className="head"><div><h2>Premios dentro de los roscones ({total})</h2><p className="sub">Los que salen en la web. Los destacados van arriba y en la portada de la página. Si un premio ya ha tocado, puedes bajar la cantidad o quitarlo.</p></div></div>
      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, marginBottom: 10 }}>Texto que sale encima de la lista
        <textarea defaultValue={texto || ""} rows={2} onBlur={(e) => e.target.value !== (texto || "") && sb.update("roscon_config", "id=eq.1", { premios_texto: e.target.value.trim() || null }).then(() => { avisar("Texto guardado"); onCambio(); }).catch((x) => avisar(msg(x), "mal"))} />
      </label>
      <div className="tabla-scroll"><table className="ranking">
        <thead><tr><th>Premio</th><th>Detalle</th><th className="r">Cuántos</th><th>Destacado</th><th>En la web</th></tr></thead>
        <tbody>{premios.map((p) => (
          <tr key={p.id} style={{ opacity: p.activo ? 1 : 0.5 }}>
            <td><input defaultValue={p.nombre} style={{ width: "100%", minWidth: 180 }} aria-label="Premio" onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== p.nombre && cambiar(p.id, { nombre: e.target.value.trim() })} /></td>
            <td><input defaultValue={p.descripcion || ""} placeholder="Opcional" style={{ width: "100%", minWidth: 140 }} aria-label="Detalle" onBlur={(e) => (e.target.value.trim() || null) !== p.descripcion && cambiar(p.id, { descripcion: e.target.value.trim() || null })} /></td>
            <td className="r"><input defaultValue={p.cantidad ?? ""} inputMode="numeric" style={{ width: 56, textAlign: "right" }} aria-label="Cuántos" onBlur={(e) => { const n = e.target.value.trim() === "" ? null : Math.max(0, Number(e.target.value) || 0); if (n !== p.cantidad) cambiar(p.id, { cantidad: n }); }} /></td>
            <td><input type="checkbox" checked={p.destacado} onChange={(e) => cambiar(p.id, { destacado: e.target.checked })} aria-label="Destacado" /></td>
            <td><input type="checkbox" checked={p.activo} onChange={(e) => cambiar(p.id, { activo: e.target.checked })} aria-label="En la web" /></td>
          </tr>
        ))}</tbody>
      </table></div>
      <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        <input value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} placeholder="Nuevo premio" aria-label="Nuevo premio" />
        <input value={nuevo.cantidad} onChange={(e) => setNuevo({ ...nuevo, cantidad: e.target.value.replace(/\D/g, "") })} inputMode="numeric" style={{ width: 60 }} aria-label="Cuántos" />
        <button className="btn-l" onClick={anadir}>Añadir</button>
      </div>
    </div>
  );
}
