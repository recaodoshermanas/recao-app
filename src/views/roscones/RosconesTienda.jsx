// Roscones de Reyes en la tienda: mostrador (entregar encargos), encargo en tienda con cobro en caja y etiquetas.
// Todo pasa por las funciones roscon_* de la base de datos (reservas, cupos y códigos los decide el servidor).
// Protocolos: «Protocolos de tienda · Roscones de Reyes» (recepción, entrega por código + 4 cifras, casos raros).
import { useState, useEffect, useMemo, useRef } from "react";
import { F, SF, C, inp, lbl, crd, btnDark, btnGhost } from "../../lib/styles.js";
import { sb } from "../../lib/supabase.js";

export const ROSCONES_HASTA = "2027-01-07"; // la pantalla deja de salir en el inicio después de la campaña

const euros = (c) => (Number(c || 0) / 100).toLocaleString("es-ES", { style: "currency", currency: "EUR" });
const hoyISO = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
const diaTxt = (iso, o = { weekday: "long", day: "numeric", month: "long" }) => new Date(iso + "T12:00:00").toLocaleDateString("es-ES", o);
const franjaTxt = (f) => { const [a, b] = String(f).split("-"); return `${a}:00 – ${b}:00`; };
const lineasTxt = (ls) => (ls || []).map((l) => `${l.cantidad} ${l.nombre}`).join(" + ");
const unidades = (ls) => (ls || []).reduce((s, l) => s + l.cantidad, 0);
const mensaje = (e) => { const m = String(e?.message || e || ""); const i = m.indexOf("{"); if (i >= 0) { try { return JSON.parse(m.slice(i)).message || m; } catch { /* sigue */ } } return m || "No se ha podido hacer"; };
const solo = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const ESTADO = {
  pagado: { t: "Por recoger", bg: "#FBF0DA", fg: "#8A6410" },
  entregado: { t: "Entregado", bg: "#E7F3EC", fg: "#1E7A46" },
  no_recogido: { t: "No recogido", bg: "#FBEAE7", fg: "#B23A2C" },
  pendiente: { t: "Sin cobrar", bg: "#EDE7F6", fg: "#6A4C93" },
};
const Chip = ({ e }) => { const s = ESTADO[e] || ESTADO.pagado; return <span style={{ fontFamily: F, fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", padding: "4px 10px", borderRadius: 999, background: s.bg, color: s.fg, whiteSpace: "nowrap" }}>{s.t}</span>; };

function Pestanas({ valor, onChange, opciones }) {
  return (
    <div role="tablist" style={{ display: "flex", gap: 4, background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 14, padding: 4, marginBottom: 14 }}>
      {opciones.map((o) => { const on = valor === o.id; return (
        <button key={o.id} role="tab" aria-selected={on} type="button" onClick={() => onChange(o.id)} style={{ flex: 1, minHeight: 42, border: "none", borderRadius: 11, cursor: "pointer", background: on ? C.char : "transparent", color: on ? C.gold : C.mut, fontFamily: F, fontSize: 14, fontWeight: 700 }}>{o.label}</button>
      ); })}
    </div>
  );
}

export function RosconesTienda() {
  const [tab, setTab] = useState("mostrador");
  const [tandas, setTandas] = useState(null);
  const [tandaId, setTandaId] = useState(null);
  useEffect(() => {
    sb.select("roscon_tandas", "select=id,fecha_recogida,cierre_at,activa&activa=eq.true&order=fecha_recogida").then((t) => {
      setTandas(t);
      const hoy = hoyISO();
      setTandaId((t.find((x) => x.fecha_recogida >= hoy) || t[t.length - 1] || {}).id || null);
    }).catch(() => setTandas([]));
  }, []);
  return (
    <div style={{ padding: "14px 16px 40px", maxWidth: 640, margin: "0 auto" }}>
      <Pestanas valor={tab} onChange={setTab} opciones={[{ id: "mostrador", label: "Mostrador" }, { id: "nuevo", label: "Encargo en tienda" }]} />
      {tandas === null && <p style={{ fontFamily: F, color: C.mut, textAlign: "center" }}>Cargando…</p>}
      {tandas && tab === "mostrador" && <Mostrador tandas={tandas} tandaId={tandaId} setTandaId={setTandaId} />}
      {tandas && tab === "nuevo" && <NuevoEncargo onHecho={(t) => { setTandaId(t); }} />}
    </div>
  );
}

function ElegirTanda({ tandas, tandaId, setTandaId }) {
  const hoy = hoyISO();
  return (
    <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4, marginBottom: 12 }}>
      {tandas.map((t) => { const on = t.id === tandaId; return (
        <button key={t.id} type="button" onClick={() => setTandaId(t.id)} style={{ flex: "0 0 auto", padding: "8px 12px", borderRadius: 12, border: `1.5px solid ${on ? C.char : C.brd}`, background: on ? C.char : "#fff", color: on ? C.gold : C.char, fontFamily: F, fontSize: 13.5, fontWeight: 700, cursor: "pointer" }}>
          {t.fecha_recogida === hoy ? "Hoy · " : ""}{diaTxt(t.fecha_recogida, { weekday: "short", day: "numeric", month: "short" })}
        </button>
      ); })}
    </div>
  );
}

// ───────────── Mostrador ─────────────
function Mostrador({ tandas, tandaId, setTandaId }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [buscar, setBuscar] = useState("");
  const [abierto, setAbierto] = useState(null);
  const [verTotales, setVerTotales] = useState(false);
  const cargar = () => { if (!tandaId) return; sb.rpc("roscon_mostrador", { p_tanda: tandaId }).then((d) => { setDatos(d); setError(""); }).catch((e) => setError(mensaje(e))); };
  useEffect(() => { setDatos(null); cargar(); const t = setInterval(cargar, 30000); return () => clearInterval(t); }, [tandaId]);

  const pedidos = datos?.pedidos || [];
  const filtrados = useMemo(() => {
    const q = solo(buscar).replace(/\s+/g, "");
    if (!q) return pedidos;
    return pedidos.filter((p) => solo(p.codigo).replace("-", "").includes(q.replace("-", "")) || solo(p.nombre).replace(/\s+/g, "").includes(q) || (p.telefono || "").includes(q));
  }, [buscar, pedidos]);
  const porFranja = useMemo(() => { const m = new Map(); for (const p of filtrados) { if (!m.has(p.franja)) m.set(p.franja, []); m.get(p.franja).push(p); } return [...m.entries()]; }, [filtrados]);
  const cuenta = { total: pedidos.filter((p) => p.estado !== "pendiente").length, entregados: pedidos.filter((p) => p.estado === "entregado").length, porRecoger: pedidos.filter((p) => p.estado === "pagado").length };
  const tanda = tandas.find((t) => t.id === tandaId);
  const pasado = tanda && tanda.fecha_recogida < hoyISO();
  const esHoy = tanda && tanda.fecha_recogida === hoyISO();

  const actualizar = (nuevo) => { setDatos((d) => ({ ...d, pedidos: d.pedidos.map((p) => (p.id === nuevo.id ? { ...p, ...nuevo } : p)) })); cargar(); };

  return (
    <>
      <ElegirTanda tandas={tandas} tandaId={tandaId} setTandaId={setTandaId} />
      {error && <p style={{ fontFamily: F, color: C.red, fontSize: 14 }}>{error}</p>}
      {!datos && !error && <p style={{ fontFamily: F, color: C.mut, textAlign: "center" }}>Cargando encargos…</p>}
      {datos && (
        <>
          <div style={{ ...crd, display: "flex", gap: 10, textAlign: "center" }}>
            {[["Encargos", cuenta.total], ["Por recoger", cuenta.porRecoger], ["Entregados", cuenta.entregados]].map(([t, n]) => (
              <div key={t} style={{ flex: 1 }}><div style={{ fontFamily: SF, fontSize: 26, color: C.char }}>{n}</div><div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, textTransform: "uppercase", letterSpacing: ".06em" }}>{t}</div></div>
            ))}
          </div>

          <button type="button" onClick={() => setVerTotales((v) => !v)} style={{ ...btnGhost, width: "100%", marginBottom: 10 }}>{verTotales ? "Ocultar" : "Ver"} total por sabor (para contar lo que trae La Canela)</button>
          {verTotales && (
            <div style={crd}>
              {(datos.sabores || []).length === 0 && <p style={{ fontFamily: F, fontSize: 14, color: C.mut }}>Aún no hay encargos para este día.</p>}
              {(datos.sabores || []).map((s) => (
                <div key={s.sabor_id} style={{ display: "flex", justifyContent: "space-between", fontFamily: F, fontSize: 15, padding: "6px 0", borderBottom: `1px solid ${C.brdL}` }}>
                  <span>{s.nombre}</span>
                  <span><b>{s.encargados}</b> encargados{s.extra_venta ? ` + ${s.extra_venta} venta` : ""} · {s.entregados} entregados</span>
                </div>
              ))}
              <button type="button" onClick={() => imprimirEtiquetas(datos)} style={{ ...btnDark, marginTop: 12 }}>Imprimir etiquetas de los encargos</button>
            </div>
          )}

          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Busca por código, nombre o teléfono" aria-label="Buscar encargo" style={{ ...inp, marginBottom: 12, fontSize: 16 }} autoCapitalize="characters" />

          {porFranja.length === 0 && <p style={{ fontFamily: F, color: C.mut, textAlign: "center", padding: 20 }}>{buscar ? "No hay ningún encargo así. Prueba con el teléfono completo o el nombre." : "No hay encargos para este día."}</p>}
          {porFranja.map(([franja, lista]) => (
            <div key={franja} style={{ marginBottom: 14 }}>
              <div style={{ ...lbl, margin: "6px 2px 8px" }}>{franjaTxt(franja)} · {lista.length} {lista.length === 1 ? "encargo" : "encargos"}</div>
              {lista.map((p) => (
                <TarjetaPedido key={p.id} p={p} abierto={abierto === p.id} onAbrir={() => setAbierto(abierto === p.id ? null : p.id)} onCambio={actualizar} esHoy={esHoy} pasado={pasado} />
              ))}
            </div>
          ))}
        </>
      )}
    </>
  );
}

function TarjetaPedido({ p, abierto, onAbrir, onCambio, esHoy, pasado }) {
  const [cifras, setCifras] = useState("");
  const [otro, setOtro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [err, setErr] = useState("");
  const ok = cifras.replace(/\D/g, "") === p.telefono4;
  const hacer = async (fn, args) => { setOcupado(true); setErr(""); try { const r = await sb.rpc(fn, args); if (r) onCambio(r); } catch (e) { setErr(mensaje(e)); } finally { setOcupado(false); } };
  const wa = `https://wa.me/34${p.telefono}?text=${encodeURIComponent(`Hola ${p.nombre}, te escribimos de Recao: tu roscón de Reyes (${p.codigo}) ya está listo. Te lo guardamos hasta el cierre de mañana. ¡Te esperamos!`)}`;
  return (
    <div style={{ ...crd, padding: 0, overflow: "hidden", opacity: p.estado === "entregado" && !abierto ? 0.6 : 1 }}>
      <button type="button" onClick={onAbrir} aria-expanded={abierto} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", border: "none", background: "transparent", textAlign: "left", cursor: "pointer" }}>
        <span style={{ fontFamily: SF, fontSize: 22, color: C.char, minWidth: 92 }}>{p.codigo || "—"}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontFamily: F, fontSize: 15, fontWeight: 700, color: C.char }}>{p.nombre}</span>
          <span style={{ display: "block", fontFamily: F, fontSize: 13, color: C.mut }}>{lineasTxt(p.lineas)}</span>
        </span>
        <Chip e={p.estado} />
      </button>
      {abierto && (
        <div style={{ padding: "0 14px 14px", fontFamily: F, fontSize: 14, color: C.char }}>
          <div style={{ background: C.cream, borderRadius: 12, padding: 12, marginBottom: 10 }}>
            {(p.lineas || []).map((l) => <div key={l.sabor_id} style={{ fontSize: 17, fontWeight: 700 }}>{l.cantidad} × {l.nombre}</div>)}
            <div style={{ fontSize: 12.5, color: C.mut, marginTop: 6 }}>{p.origen === "web" ? "Pagado en la web" : `Encargado en tienda${p.ticket_caja ? ` · ticket ${p.ticket_caja}` : ""}`} · {euros(p.total_cent)}</div>
            {p.aviso && <div style={{ fontSize: 13, color: C.red, fontWeight: 700, marginTop: 6 }}>Aviso: {p.aviso}. Antes de entregarlo, pregunta a dirección.</div>}
          </div>

          {p.estado === "pendiente" && <p style={{ color: "#6A4C93", fontWeight: 600 }}>Este encargo de tienda aún no está cobrado. Cóbralo en caja y márcalo en «Encargo en tienda».</p>}

          {(p.estado === "pagado" || p.estado === "no_recogido") && (
            <>
              <label style={lbl} htmlFor={`c-${p.id}`}>Pide las 4 últimas cifras de su teléfono</label>
              <input id={`c-${p.id}`} value={cifras} onChange={(e) => setCifras(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="····" style={{ ...inp, fontSize: 22, letterSpacing: ".3em", textAlign: "center", marginBottom: 8, borderColor: cifras.length === 4 ? (ok ? C.grn : C.red) : C.brd }} />
              {cifras.length === 4 && !ok && <p style={{ color: C.red, fontWeight: 600, marginBottom: 8 }}>No coinciden. No lo entregues: busca por nombre y teléfono completo o avisa a dirección.</p>}
              <label style={{ ...lbl, marginTop: 4 }} htmlFor={`o-${p.id}`}>¿Lo recoge otra persona? (opcional)</label>
              <input id={`o-${p.id}`} value={otro} onChange={(e) => setOtro(e.target.value)} placeholder="Nombre de quien lo recoge" style={{ ...inp, marginBottom: 10 }} />
              <button type="button" disabled={!ok || ocupado} onClick={() => hacer("roscon_entregar", { p_pedido: p.id, p_recoge_otro: otro || null })} style={{ ...btnDark, opacity: ok && !ocupado ? 1 : 0.45 }}>Enseñado y entregado</button>
              <p style={{ fontSize: 12.5, color: C.mut, marginTop: 6 }}>Antes de dárselo, enséñale los sabores. No se cobra nada: ya está pagado.</p>
              {p.estado === "pagado" && (esHoy || pasado) && (
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <a href={wa} target="_blank" rel="noopener" onClick={() => sb.rpc("roscon_recordado", { p_pedido: p.id }).catch(() => {})} style={{ ...btnGhost, flex: 1, textDecoration: "none" }}>{p.recordado_at ? "WhatsApp (ya avisado)" : "Recordar por WhatsApp"}</a>
                  {pasado && <button type="button" disabled={ocupado} onClick={() => { if (confirm("¿Marcar como no recogido? Hazlo solo al cierre del día siguiente.")) hacer("roscon_no_recogido", { p_pedido: p.id }); }} style={{ ...btnGhost, flex: 1, color: C.red }}>No recogido</button>}
                </div>
              )}
            </>
          )}

          {p.estado === "entregado" && (
            <div>
              <p>Entregado{p.entregado_por_nombre ? ` por ${p.entregado_por_nombre}` : ""}{p.entregado_at ? ` a las ${new Date(p.entregado_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}` : ""}{p.recoge_otro ? ` · lo recogió ${p.recoge_otro}` : ""}.</p>
              <button type="button" disabled={ocupado} onClick={() => { if (confirm("¿Deshacer la entrega? Solo si se marcó por error.")) hacer("roscon_deshacer", { p_pedido: p.id }); }} style={{ ...btnGhost, marginTop: 8 }}>Deshacer (marcado por error)</button>
            </div>
          )}
          {err && <p style={{ color: C.red, fontWeight: 600, marginTop: 8 }}>{err}</p>}
        </div>
      )}
    </div>
  );
}

function imprimirEtiquetas(datos) {
  const ps = (datos.pedidos || []).filter((p) => p.estado === "pagado");
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const w = window.open("", "_blank");
  if (!w) { alert("El navegador ha bloqueado la ventana. Permite las ventanas emergentes para imprimir."); return; }
  w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiquetas roscones ${esc(datos.tanda?.fecha_recogida)}</title><style>
    body{font-family:system-ui,sans-serif;margin:10mm}
    .g{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
    .e{border:2px solid #000;border-radius:4mm;padding:5mm;break-inside:avoid}
    .c{font-size:30pt;font-weight:800;letter-spacing:.02em}.n{font-size:16pt;font-weight:700}.f{font-size:13pt;margin:1mm 0}.l{font-size:13pt}
    @media print{button{display:none}}
  </style></head><body><button onclick="print()" style="font-size:16px;padding:10px 16px;margin-bottom:10px">Imprimir</button>
  <div class="g">${ps.map((p) => `<div class="e"><div class="c">${esc(p.codigo)}</div><div class="n">${esc(p.nombre)} · ···${esc(p.telefono4)}</div><div class="f">${esc(franjaTxt(p.franja))}</div><div class="l">${(p.lineas || []).map((l) => `${l.cantidad} × ${esc(l.nombre)}`).join("<br>")}</div></div>`).join("")}</div></body></html>`);
  w.document.close();
}

// ───────────── Encargo en tienda ─────────────
function NuevoEncargo({ onHecho }) {
  const [cat, setCat] = useState(null);
  const [error, setError] = useState("");
  const [tandaId, setTandaId] = useState(null);
  const [cant, setCant] = useState({});
  const [franja, setFranja] = useState(null);
  const [nombre, setNombre] = useState("");
  const [tel, setTel] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [pedido, setPedido] = useState(null); // reservado, esperando cobro en caja
  const cargar = () => sb.rpc("roscon_disponible").then((d) => { setCat(d); setError(""); }).catch((e) => setError(mensaje(e)));
  useEffect(() => { cargar(); }, []);

  if (pedido) return <CobroCaja pedido={pedido} onFin={(t) => { setPedido(null); setCant({}); setFranja(null); setNombre(""); setTel(""); cargar(); if (t) onHecho(t); }} />;
  if (!cat) return <p style={{ fontFamily: F, color: error ? C.red : C.mut, textAlign: "center" }}>{error || "Cargando…"}</p>;

  const abiertas = (cat.tandas || []).filter((t) => t.abierta);
  const tanda = abiertas.find((t) => t.id === tandaId);
  const total = tanda ? tanda.sabores.reduce((s, x) => s + (cant[x.id] || 0) * x.precio_cent, 0) : 0;
  const n = Object.values(cant).reduce((a, b) => a + b, 0);
  const telOk = /^[6789]\d{8}$/.test(tel.replace(/\D/g, "").slice(-9));
  const listo = tanda && n > 0 && franja && nombre.trim().length >= 2 && telOk;

  const crear = async () => {
    setOcupado(true); setError("");
    try {
      const r = await sb.rpc("roscon_tienda_crear", { p_tanda: tanda.id, p_franja: franja, p_nombre: nombre.trim(), p_telefono: tel.replace(/\D/g, ""), p_lineas: Object.entries(cant).map(([sabor_id, cantidad]) => ({ sabor_id: Number(sabor_id), cantidad })) });
      setPedido({ ...r, telefono: tel.replace(/\D/g, "").slice(-9), tanda_id: tanda.id });
    } catch (e) { setError(mensaje(e)); cargar(); } finally { setOcupado(false); }
  };

  if (!abiertas.length) return <div style={crd}><p style={{ fontFamily: F, fontSize: 15 }}>Ahora mismo no se puede encargar para ningún día (todos están cerrados o completos). Si el cliente quiere uno, ofrécele los de venta sin encargo si hay.</p></div>;

  return (
    <div style={{ fontFamily: F, color: C.char }}>
      <div style={lbl}>1 · Día de recogida</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 16 }}>
        {abiertas.map((t) => { const on = t.id === tandaId; return (
          <button key={t.id} type="button" disabled={t.agotada} onClick={() => { setTandaId(t.id); setCant({}); setFranja(null); }} style={{ padding: 12, borderRadius: 14, border: `2px solid ${on ? C.char : C.brd}`, background: on ? "#FFF6DF" : "#fff", textAlign: "left", cursor: t.agotada ? "not-allowed" : "pointer", opacity: t.agotada ? 0.5 : 1, fontFamily: F }}>
            <div style={{ fontSize: 16, fontWeight: 800, textTransform: "capitalize" }}>{diaTxt(t.fecha, { weekday: "short", day: "numeric", month: "short" })}</div>
            <div style={{ fontSize: 11.5, color: C.mut }}>{t.agotada ? "Completo" : `Cierra ${new Date(t.cierre_at).toLocaleString("es-ES", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`}</div>
          </button>
        ); })}
      </div>

      {tanda && (
        <>
          <div style={lbl}>2 · Roscones</div>
          <div style={{ ...crd, padding: "4px 14px" }}>
            {tanda.sabores.map((s) => { const v = cant[s.id] || 0; const max = s.quedan != null ? Math.min(s.quedan, 20) : 20; const set = (d) => setCant((c) => { const x = Math.max(0, Math.min(max, (c[s.id] || 0) + d)); const nn = { ...c }; if (x) nn[s.id] = x; else delete nn[s.id]; return nn; }); return (
              <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: `1px solid ${C.brdL}`, opacity: s.agotado ? 0.45 : 1 }}>
                <div style={{ flex: 1 }}><div style={{ fontSize: 15.5, fontWeight: 700 }}>{s.nombre}</div><div style={{ fontSize: 12.5, color: C.mut }}>{euros(s.precio_cent)}{s.agotado ? " · agotado" : s.quedan != null ? ` · quedan ${s.quedan}` : ""}</div></div>
                <button type="button" aria-label={`Quitar ${s.nombre}`} disabled={!v} onClick={() => set(-1)} style={stp(!v)}>−</button>
                <span style={{ minWidth: 22, textAlign: "center", fontWeight: 800, fontSize: 17 }}>{v}</span>
                <button type="button" aria-label={`Añadir ${s.nombre}`} disabled={s.agotado || v >= max} onClick={() => set(1)} style={stp(s.agotado || v >= max)}>+</button>
              </div>
            ); })}
          </div>

          <div style={lbl}>3 · Hora de recogida</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 16 }}>
            {tanda.franjas.map((f) => { const on = f.franja === franja; return (
              <button key={f.franja} type="button" disabled={f.llena} onClick={() => setFranja(f.franja)} style={{ padding: 12, borderRadius: 14, border: `2px solid ${on ? C.char : C.brd}`, background: on ? "#FFF6DF" : "#fff", fontFamily: F, fontSize: 15, fontWeight: 700, opacity: f.llena ? 0.45 : 1, cursor: f.llena ? "not-allowed" : "pointer" }}>{franjaTxt(f.franja)}{f.llena ? " · llena" : ""}</button>
            ); })}
          </div>

          <div style={lbl}>4 · Cliente</div>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre" aria-label="Nombre del cliente" style={{ ...inp, marginBottom: 8 }} />
          <input value={tel} onChange={(e) => setTel(e.target.value)} placeholder="Teléfono (9 cifras)" aria-label="Teléfono del cliente" inputMode="numeric" style={{ ...inp, marginBottom: 14 }} />

          <div style={{ ...crd, background: "#FFF6DF", borderColor: "#F1D58F" }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Léele las condiciones:</div>
            <div style={{ fontSize: 14, lineHeight: 1.45 }}>«Lo recoges en tu día y franja, a partir de las 14:00. Si no puedes, te lo guardamos hasta el cierre del día siguiente. Como es un producto fresco, no hay devolución».</div>
          </div>

          {error && <p style={{ color: C.red, fontWeight: 600, marginBottom: 10 }}>{error}</p>}
          <button type="button" disabled={!listo || ocupado} onClick={crear} style={{ ...btnDark, opacity: listo && !ocupado ? 1 : 0.45 }}>{ocupado ? "Reservando…" : `Reservar y cobrar en caja · ${euros(total)}`}</button>
          <p style={{ fontSize: 12.5, color: C.mut, marginTop: 6, textAlign: "center" }}>Se reserva 15 minutos para que pague en la caja normal.</p>
        </>
      )}
      {!tanda && <p style={{ fontSize: 14, color: C.mut }}>Elige el día para seguir.</p>}
    </div>
  );
}
const stp = (off) => ({ width: 40, height: 40, borderRadius: "50%", border: "none", background: off ? C.brdL : C.char, color: off ? C.mutL : C.gold, fontSize: 20, fontWeight: 700, cursor: off ? "not-allowed" : "pointer" });

function CobroCaja({ pedido, onFin }) {
  const [p, setP] = useState(pedido);
  const [ticket, setTicket] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [err, setErr] = useState("");
  const [quedan, setQuedan] = useState(0);
  const ref = useRef(null);
  useEffect(() => { const tic = () => setQuedan(Math.max(0, Math.round((new Date(p.reserva_hasta).getTime() - Date.now()) / 1000))); tic(); ref.current = setInterval(tic, 1000); return () => clearInterval(ref.current); }, [p.reserva_hasta]);
  const cobrado = async () => { setOcupado(true); setErr(""); try { setP({ ...(await sb.rpc("roscon_tienda_cobrado", { p_pedido: p.id, p_ticket: ticket })), telefono: p.telefono, tanda_id: p.tanda_id }); } catch (e) { setErr(mensaje(e)); } finally { setOcupado(false); } };
  const soltar = async () => { if (!confirm("¿Se ha ido sin pagar? Se suelta la reserva.")) return; await sb.rpc("roscon_tienda_soltar", { p_pedido: p.id }).catch(() => {}); onFin(null); };

  if (p.estado === "pagado") {
    const wa = `https://wa.me/34${p.telefono}?text=${encodeURIComponent(`Hola ${p.nombre}, este es tu encargo de roscón de Reyes en Recao.\nCódigo: ${p.codigo}\nRecogida: ${diaTxt(p.fecha)}, de ${franjaTxt(p.franja).replace(" – ", " a ")} (a partir de las 14:00).\n${lineasTxt(p.lineas)}\nAl recoger, dinos el código y las 4 últimas cifras de tu teléfono. ¡Gracias!`)}`;
    return (
      <div style={{ ...crd, textAlign: "center", fontFamily: F }}>
        <div style={lbl}>Código de recogida</div>
        <div style={{ fontFamily: SF, fontSize: 56, color: C.char, margin: "4px 0 8px" }}>{p.codigo}</div>
        <div style={{ fontSize: 15, marginBottom: 4 }}><b>{p.nombre}</b> · {diaTxt(p.fecha)} · {franjaTxt(p.franja)}</div>
        <div style={{ fontSize: 14, color: C.mut, marginBottom: 14 }}>{lineasTxt(p.lineas)}</div>
        <div style={{ background: "#FFF6DF", borderRadius: 12, padding: 12, fontSize: 14, marginBottom: 12 }}>Escríbele el código en grande en el ticket y dile que le haga una foto.</div>
        <a href={wa} target="_blank" rel="noopener" style={{ ...btnGhost, display: "block", textDecoration: "none", marginBottom: 8 }}>Mandarle el código por WhatsApp</a>
        <button type="button" onClick={() => onFin(p.tanda_id)} style={btnDark}>Hecho</button>
      </div>
    );
  }
  const mm = String(Math.floor(quedan / 60)).padStart(2, "0"), ss = String(quedan % 60).padStart(2, "0");
  return (
    <div style={{ fontFamily: F, color: C.char }}>
      <div style={{ ...crd, textAlign: "center" }}>
        <div style={lbl}>Reservado · cóbralo en la caja normal</div>
        <div style={{ fontFamily: SF, fontSize: 40, margin: "4px 0" }}>{euros(p.total_cent)}</div>
        <div style={{ fontSize: 14, color: quedan < 120 ? C.red : C.mut, fontWeight: 600 }}>{quedan > 0 ? `La reserva dura ${mm}:${ss}` : "La reserva ha caducado: si aún queda sitio se acepta igual al marcarlo cobrado"}</div>
      </div>
      <div style={crd}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>En el TPV marca:</div>
        {(p.lineas || []).map((l) => <div key={l.sabor_id} style={{ fontSize: 16, padding: "3px 0" }}>{l.cantidad} × «Roscón de Reyes · {l.nombre}» ({euros(l.precio_cent)})</div>)}
      </div>
      <label style={lbl} htmlFor="rr-ticket">Número del ticket ya cobrado</label>
      <input id="rr-ticket" value={ticket} onChange={(e) => setTicket(e.target.value)} placeholder="Nº de ticket" style={{ ...inp, marginBottom: 10, fontSize: 18 }} />
      {err && <p style={{ color: C.red, fontWeight: 600, marginBottom: 10 }}>{err}</p>}
      <button type="button" disabled={!ticket.trim() || ocupado} onClick={cobrado} style={{ ...btnDark, opacity: ticket.trim() && !ocupado ? 1 : 0.45 }}>Cobrado en caja: dar código</button>
      <button type="button" onClick={soltar} style={{ ...btnGhost, width: "100%", marginTop: 10, color: C.red }}>Se ha ido sin pagar</button>
    </div>
  );
}
