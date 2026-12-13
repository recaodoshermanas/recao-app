// Producto · Recepción · «Revisión del agente» (#284): Claude revisa cada pedido que confirman las trabajadoras,
// les pregunta lo que solo ellas vieron (app → Recepcionar pedido → «Revisiones pendientes») y propone correcciones.
// Nada se aplica solo: «Está bien» aplica la propuesta con la misma corrección de «Pedidos» (línea, lo aprendido del proveedor,
// coste del TPV y stock por diferencia, anotado con quién y cuándo); «Corregir» da el texto para la conversación de Producto.
import { useCallback, useEffect, useState } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { Panel, Cargando, avisar, fechaCorta, hace } from "../ui.jsx";
import { eur } from "../fmt.js";

const ESTADO = {
  pendiente: ["Por revisar", "#5E5444", "#F0ECE2"], analizando: ["Revisando…", "#5E5444", "#F0ECE2"],
  pregunta: ["Esperando a la trabajadora", "#2F5C8F", "#EAF0F8"], propuesta: ["Por decidir", "#8A5A00", "#FFF1D4"],
  sin_cambios: ["Todo bien", "#1E6B3C", "#EAF4EE"], aplicada: ["Corregido", "#1E6B3C", "#EAF4EE"],
  deshecha: ["Deshecho", "#5E5444", "#F0ECE2"], corregir: ["Pasado a tu conversación", "#5E5444", "#F0ECE2"], error: ["No se ha podido revisar", "#A3362B", "#FBE9E6"],
};
const GRAV = { alta: "#A3362B", media: "#8A5A00", baja: "var(--muted, #8A8070)" };
const MOTIVO = { expositor: "Expositor o surtido", portes: "Portes", envases: "Envases / fianzas", material: "Material para la tienda", otro: "Otro" };
const fechaHora = (t) => (t ? new Date(t).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
const num = (v, d = 2) => (v == null ? "—" : Number(v).toLocaleString("es-ES", { maximumFractionDigits: d }));
const limpiar = (e) => String(e?.message || e || "").replace(/^RPC \S+: \d+ /, "").replace(/^.*"(?:message|error)":"([^"]+)".*$/, "$1");

// Lo que cambia en cada línea, en filas «qué · antes · después»
function filasCambio(c) {
  const a = c.antes || {}; const f = [];
  if (c.es_producto === false) f.push(["Es un producto", "Sí", `No (${MOTIVO[c.motivo] || c.motivo})`]);
  if (c.es_producto === true) f.push(["Es un producto", `No${a.no_producto_motivo ? ` (${MOTIVO[a.no_producto_motivo] || a.no_producto_motivo})` : ""}`, `Sí: ${c.producto_nuevo?.nombre || c.product_id}`]);
  else if (c.product_id != null) f.push(["Producto", a.producto ? `${a.producto.nombre} (${eur(a.producto.pvp, 2)})` : "Ninguno", c.producto_nuevo ? `${c.producto_nuevo.nombre} (${eur(c.producto_nuevo.pvp, 2)})` : `#${c.product_id}`]);
  if (c.uds_confirmadas != null) f.push(["Unidades recibidas", num(a.uds_confirmadas), num(c.uds_confirmadas)]);
  if (c.coste_sin_iva != null) f.push(["Coste sin IVA por unidad", a.coste_sin_iva != null ? eur(a.coste_sin_iva, 4) : "—", eur(c.coste_sin_iva, 4)]);
  if (c.iva_pct != null) f.push(["IVA", `${num(a.iva_pct)} %`, `${num(c.iva_pct)} %`]);
  return f;
}
// Para «pedido_corregir»: solo los campos que entiende
const paraCorregir = (c) => { const o = { linea_id: c.linea_id }; for (const k of ["uds_confirmadas", "coste_sin_iva", "iva_pct", "product_id", "es_producto", "motivo"]) if (c[k] != null) o[k] = c[k]; return o; };
// Deshacer: vuelve cada línea a como estaba antes de aplicar
function inverso(c) {
  const a = c.antes || {}; const o = { linea_id: c.linea_id };
  if (c.es_producto === false) { if (!a.product_id) return null; o.es_producto = true; o.product_id = a.product_id; return o; }
  if (c.es_producto === true) { o.es_producto = false; o.motivo = a.no_producto_motivo || "otro"; return o; }
  if (c.product_id != null && a.product_id) o.product_id = a.product_id;
  if (c.uds_confirmadas != null && a.uds_confirmadas != null) o.uds_confirmadas = a.uds_confirmadas;
  if (c.coste_sin_iva != null && a.coste_sin_iva != null) o.coste_sin_iva = a.coste_sin_iva;
  if (c.iva_pct != null && a.iva_pct != null) o.iva_pct = a.iva_pct;
  return Object.keys(o).length > 1 ? o : null;
}
function textoCorregir(v) {
  const cambios = v.propuesta?.cambios || [];
  const out = [`Revisión del agente del pedido ${v.recepcion_id} de ${v.proveedor}${v.doc_numero ? ` (${v.doc_numero})` : ""}${v.doc_fecha ? ` del ${v.doc_fecha}` : ""}, recepcionado por ${v.trabajadora || "—"} el ${fechaHora(v.confirmado_en)}.`];
  if (v.resumen) out.push(`Resumen: ${v.resumen}`);
  if (v.hallazgos?.length) out.push("Lo que ha visto:", ...v.hallazgos.map((h) => `- [${h.gravedad}] ${h.texto}${h.linea_id ? ` (línea ${h.linea_id})` : ""}`));
  const resp = (v.preguntas || []).filter((p) => p.respuesta);
  if (resp.length) out.push("Lo que ha contestado la trabajadora:", ...resp.map((p) => `- ${p.texto} → ${p.respuesta}`));
  if (cambios.length) out.push("Cambios que proponía:", ...cambios.map((c) => `- «${c.descripcion}» (línea ${c.linea_id}): ${filasCambio(c).map(([q, a, d]) => `${q} ${a} → ${d}`).join("; ")}. Por qué: ${c.por_que || "—"}`));
  if (v.para_javi) out.push(`Para mirar: ${v.para_javi}`);
  out.push("", "Lo que quiero corregir: ");
  return out.join("\n");
}

function Revision({ v, onCambio }) {
  const [busy, setBusy] = useState(false);
  const [texto, setTexto] = useState(null);
  const cambios = v.propuesta?.cambios || [];
  const [ec, ef, eb] = ESTADO[v.estado] || [v.estado, "#5E5444", "#F0ECE2"];
  const decidir = async (estado, resultado = null) => sb.rpc("recepcion_revision_decidir", { p_id: v.id, p_estado: estado, p_resultado: resultado });

  const aplicar = async () => {
    if (!window.confirm(`¿Aplicar ${cambios.length} cambio${cambios.length > 1 ? "s" : ""} en el pedido de ${v.proveedor}? Se corrige la línea, lo aprendido del proveedor, el coste del TPV y el stock solo por la diferencia, y queda anotado. Se puede deshacer.`)) return;
    setBusy(true);
    try {
      const r = await sb.fn("recepcion", { accion: "pedido_corregir", id: v.recepcion_id, cambios: cambios.map(paraCorregir), nota: `Agente de revisión (revisión ${v.id})` });
      const res = { corregidas: r.corregidas || [], notas: r.notas || [], errores: r.errores || [] };
      if (!res.corregidas.length && res.errores.length) { avisar(`No se ha podido: ${res.errores.join("; ")}`, "mal"); setBusy(false); return; }
      await decidir("aplicada", res);
      avisar(res.errores.length ? `Aplicado en parte. No se ha podido: ${res.errores.join("; ")}` : `Corregido${res.notas.length ? ` · ${res.notas.join(" · ")}` : ""}`, res.errores.length ? "mal" : "ok");
      onCambio();
    } catch (e) { avisar(limpiar(e) || "No se ha podido aplicar", "mal"); }
    setBusy(false);
  };
  const deshacer = async () => {
    const inv = cambios.map(inverso).filter(Boolean);
    if (!inv.length) { avisar("No hay nada que se pueda deshacer automáticamente: corrígelo en Pedidos", "mal"); return; }
    if (!window.confirm(`¿Deshacer la corrección del pedido de ${v.proveedor}? Cada línea vuelve a como estaba (también el stock, por la diferencia).`)) return;
    setBusy(true);
    try {
      const r = await sb.fn("recepcion", { accion: "pedido_corregir", id: v.recepcion_id, cambios: inv, nota: `Deshacer agente de revisión (revisión ${v.id})` });
      const res = { corregidas: r.corregidas || [], notas: r.notas || [], errores: r.errores || [] };
      if (!res.corregidas.length && res.errores.length) { avisar(`No se ha podido deshacer: ${res.errores.join("; ")}`, "mal"); setBusy(false); return; }
      await decidir("deshecha", res);
      avisar(res.errores.length ? `Deshecho en parte. Falta: ${res.errores.join("; ")}` : "Deshecho", res.errores.length ? "mal" : "ok");
      onCambio();
    } catch (e) { avisar(limpiar(e) || "No se ha podido deshacer", "mal"); }
    setBusy(false);
  };
  const corregir = async () => {
    const t = textoCorregir(v);
    setTexto(t);
    try { await navigator.clipboard.writeText(t); avisar("Texto copiado: pégalo en tu conversación de Producto"); } catch { /* se copia a mano del cuadro */ }
    if (["propuesta", "error", "sin_cambios"].includes(v.estado)) { try { await decidir("corregir"); onCambio(); } catch (e) { avisar(limpiar(e), "mal"); } }
  };
  const simple = async (estado, ok) => { setBusy(true); try { await decidir(estado); avisar(ok); onCambio(); } catch (e) { avisar(limpiar(e), "mal"); } setBusy(false); };

  return (
    <div className="card" style={{ padding: 14, display: "grid", gap: 10 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <b style={{ fontSize: 16 }}>{v.proveedor}</b>
        <span className="sub" style={{ margin: 0 }}>{[v.doc_numero, v.doc_fecha ? fechaCorta(v.doc_fecha) : null, v.total != null ? eur(v.total, 2) : null, `recepcionó ${v.trabajadora || "—"} ${hace(v.confirmado_en)}`].filter(Boolean).join(" · ")}</span>
        <span style={{ marginLeft: "auto", fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 999, color: ef, background: eb }}>{ec}</span>
      </div>
      {v.resumen && <p style={{ margin: 0, fontSize: 14 }}>{v.resumen}</p>}
      {v.estado === "error" && <p style={{ margin: 0, fontSize: 13, color: "#A3362B" }}>{v.error}</p>}
      {v.hallazgos?.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, display: "grid", gap: 3 }}>
          {v.hallazgos.map((h, i) => <li key={i} style={{ color: GRAV[h.gravedad] }}>{h.texto}</li>)}
        </ul>
      )}
      {v.preguntas?.length > 0 && (
        <div style={{ fontSize: 13.5, background: "var(--bg2, #F7F4EE)", borderRadius: 10, padding: "8px 10px", display: "grid", gap: 4 }}>
          <b style={{ fontSize: 12.5 }}>Preguntas a {v.trabajadora || "la trabajadora"}</b>
          {v.preguntas.map((p) => <div key={p.id}>{p.linea ? <span className="sub" style={{ margin: 0 }}>«{p.linea}» · </span> : null}{p.texto} <b>{p.respuesta ? `→ ${p.respuesta}` : "→ sin contestar"}</b></div>)}
          {v.estado === "pregunta" && <span className="sub" style={{ margin: 0 }}>Se le preguntó {hace(v.avisada_trabajadora_en)}. Si no contesta, se le recuerda 30 minutos antes de que acabe su turno.</span>}
        </div>
      )}
      {cambios.length > 0 && (
        <div className="tabla-scroll">
          <table className="ranking">
            <thead><tr><th>Línea de la factura</th><th>Qué cambia</th><th>Ahora</th><th>Propone</th><th>Por qué</th></tr></thead>
            <tbody>
              {cambios.flatMap((c) => filasCambio(c).map(([q, a, d], i) => (
                <tr key={`${c.linea_id}-${i}`}>
                  <td>{i === 0 ? <span className="pn">{c.descripcion}</span> : null}</td><td>{q}</td><td>{a}</td><td><b>{d}</b></td><td className="sub">{i === 0 ? c.por_que : ""}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}
      {v.para_javi && <div style={{ fontSize: 13.5, whiteSpace: "pre-wrap", background: "var(--warn-bg, #FFF1D4)", color: "var(--warn, #8A5A00)", borderRadius: 10, padding: "8px 10px" }}><b>Para mirar:</b> {v.para_javi}</div>}
      {v.resultado && ["aplicada", "deshecha"].includes(v.estado) && (
        <p className="sub" style={{ margin: 0 }}>Aplicado por {v.decidido_por_nombre || "—"} {hace(v.decidido_en)}{v.resultado.notas?.length ? ` · ${v.resultado.notas.join(" · ")}` : ""}{v.resultado.errores?.length ? ` · No se pudo: ${v.resultado.errores.join("; ")}` : ""}</p>
      )}
      {v.estado === "deshecha" && <p className="sub" style={{ margin: 0 }}>Deshecho por {v.deshecho_por_nombre || "—"} {hace(v.deshecho_en)}{v.resultado_deshacer?.errores?.length ? ` · No se pudo: ${v.resultado_deshacer.errores.join("; ")}` : ""}</p>}
      {["corregir", "sin_cambios"].includes(v.estado) && v.decidido_en && <p className="sub" style={{ margin: 0 }}>{v.estado === "corregir" ? "Pasado a tu conversación" : "Marcado como visto"} por {v.decidido_por_nombre || "—"} {hace(v.decidido_en)}.</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {v.estado === "propuesta" && cambios.length > 0 && <button className="btn-p" disabled={busy} onClick={aplicar}>{busy ? "Aplicando…" : "Está bien"}</button>}
        {v.estado === "propuesta" && !cambios.length && <button className="btn-p" disabled={busy} onClick={() => simple("sin_cambios", "Marcado como visto")}>Visto</button>}
        {["propuesta", "error", "sin_cambios", "corregir", "aplicada", "deshecha"].includes(v.estado) && <button className="btn-l" disabled={busy} onClick={corregir}>Corregir</button>}
        {v.estado === "aplicada" && <button className="btn-l" disabled={busy} onClick={deshacer}>{busy ? "Deshaciendo…" : "Deshacer"}</button>}
        {["error", "sin_cambios", "corregir"].includes(v.estado) && <button className="btn-txt" disabled={busy} onClick={() => simple("pendiente", "Se vuelve a revisar en un momento")}>Volver a revisar</button>}
      </div>
      {texto != null && (
        <Panel titulo="Texto para tu conversación de Producto" sub="Ya está copiado. Pégalo en tu conversación y escribe al final qué quieres corregir." onClose={() => setTexto(null)} ancho={720}>
          <textarea readOnly value={texto} aria-label="Texto de la revisión" style={{ width: "100%", minHeight: 320, fontFamily: "inherit", fontSize: 13.5, padding: 10, borderRadius: 10, border: "1px solid var(--line)" }} onFocus={(e) => e.target.select()} />
        </Panel>
      )}
    </div>
  );
}

export function RevisionAgente({ onContar }) {
  const [d, setD] = useState(null);
  const [filtro, setFiltro] = useState("decidir");
  const [todas, setTodas] = useState(false);
  const cargar = useCallback(async () => {
    try { const r = await sb.rpc("recepcion_revision_panel", { p_todas: todas }); setD(r); onContar && onContar((r.filas || []).filter((x) => x.estado === "propuesta" || x.estado === "error").length); }
    catch (e) { avisar(limpiar(e) || "No se ha podido cargar", "mal"); setD({ filas: [], activo: true }); }
  }, [todas, onContar]);
  useEffect(() => { cargar(); }, [cargar]);
  if (!d) return <Cargando />;
  const encender = async (activo) => {
    if (!activo && !window.confirm("¿Apagar el agente? Deja de revisar pedidos y de preguntar a las trabajadoras hasta que lo vuelvas a encender.")) return;
    try { await sb.rpc("recepcion_agente_encender", { p_activo: activo }); avisar(activo ? "Agente encendido" : "Agente apagado"); cargar(); } catch (e) { avisar(limpiar(e), "mal"); }
  };
  const GRUPOS = { decidir: ["propuesta", "error"], esperando: ["pregunta", "pendiente", "analizando"], hechas: ["sin_cambios", "aplicada", "deshecha", "corregir"] };
  const n = (g) => d.filas.filter((x) => GRUPOS[g].includes(x.estado)).length;
  const lista = filtro === "todas" ? d.filas : d.filas.filter((x) => GRUPOS[filtro].includes(x.estado));
  const todosHasta = d.todos_hasta ? new Date(d.todos_hasta) : null;
  return (
    <>
      <div className="head">
        <div>
          <h2>Revisión del agente</h2>
          <p className="sub">Claude revisa cada pedido que se confirma (producto asociado, unidades por bulto, cantidades, coste, margen, IVA, factura y duplicados). Si le falta algo, pregunta a quien lo recepcionó. Nada cambia hasta que pulses «Está bien».{todosHasta && todosHasta > new Date() ? ` Hasta el ${todosHasta.toLocaleDateString("es-ES", { day: "numeric", month: "long" })} te avisa de todos los pedidos; después, solo de los que tengan algo, y cada noche a las 22:30 te manda el resumen.` : " Te avisa de los que tienen algo y cada noche a las 22:30 te manda el resumen."}</p>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, whiteSpace: "nowrap" }}>
          <input type="checkbox" checked={!!d.activo} onChange={(e) => encender(e.target.checked)} /> Agente {d.activo ? "encendido" : "apagado"}
        </label>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "8px 0 12px" }} role="group" aria-label="Qué revisiones ver">
        {[["decidir", `Por decidir (${n("decidir")})`], ["esperando", `Esperando (${n("esperando")})`], ["hechas", `Hechas (${n("hechas")})`], ["todas", "Todas"]].map(([k, t]) => (
          <button key={k} className={filtro === k ? "btn-p" : "btn-l"} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{t}</button>
        ))}
        <button className="btn-txt" onClick={cargar}>Actualizar</button>
      </div>
      {lista.length === 0 ? <p className="sub">{filtro === "decidir" ? "No hay nada por decidir." : "No hay revisiones aquí."}</p> : (
        <div style={{ display: "grid", gap: 12 }}>{lista.map((v) => <Revision key={v.id} v={v} onCambio={cargar} />)}</div>
      )}
      {!todas && <button className="btn-txt" style={{ marginTop: 12 }} onClick={() => setTodas(true)}>Ver también las de hace más de 3 días</button>}
    </>
  );
}
