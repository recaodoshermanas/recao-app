// #273 Revisión de caducidades: «Reportar producto» con 4 casos (sustituye a «Añadir producto caducado» de la #259).
// Cada producto se envía al momento (caducidades_reportar): casos 1 y 2 van a Decisiones; 1 y 3 se apuntan como merma en Epos;
// el 4 crea el aviso para la principal del turno siguiente. También: «Caducidades de hoy» del inicio y los avisos del caso 4.
// #289: caso 5 (le quedan de 3 a 7 días, no tenía pegatina y se la ha puesto). Los casos 4 y 5 salen el día que caducan a la principal de mañana.
import { useState, useEffect, useRef, useCallback } from "react";
import { F, SF, C, btnDark, inp } from "../lib/styles.js";
import { sb } from "../lib/supabase.js";
import { crearLector, abrirCamara, mensajeErrorCamara, MSG_SIN_LECTOR } from "../lib/lectorCamara.js";

const ROJO = "#B23A2C";
const AMBAR = "#C27C0E";
export const CASOS = [
  { id: 1, titulo: "Caducado, sin pegatina", sub: "Se retira y va a merma. Llega a Decisiones.", col: ROJO },
  { id: 2, titulo: "Le quedan 2 días o menos y no tiene pegatina", sub: "Se retira de la venta. Llega a Decisiones.", col: ROJO },
  { id: 3, titulo: "Caducado, con pegatina", sub: "Se retira y va a merma.", col: AMBAR },
  { id: 4, titulo: "Tiene pegatina y le quedan 2 días o menos", sub: "No se retira todavía: el día que caduca le sale a la principal de mañana para retirarlo.", col: C.blu },
  { id: 5, titulo: "Le quedan 7 días o menos, no tenía pegatina y se la he puesto", sub: "Sigue a la venta. El día que caduca le sale a la principal de mañana para retirarlo.", col: C.grn },
];
const casoDe = (id) => CASOS.find((c) => c.id === Number(id));
const errTxt = (e) => { const m = String((e && e.message) || ""); const mm = m.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/); try { if (mm) return JSON.parse('"' + mm[1] + '"'); } catch (x) { /* noop */ } return m; };
const hoyYmd = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
const fechaCorta = (f) => (f ? new Date(f + "T12:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "numeric" }) : "");
const num = (x) => String(Number(x)).replace(".", ",");
const lblS = { fontFamily: F, fontSize: 12, fontWeight: 700, color: C.char, marginBottom: 6, marginTop: 12 };
const campo = { ...inp, padding: "10px 12px", fontSize: 14, borderRadius: 11 };

function comprimir(file, maxSide = 1200, quality = 0.55) {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let w = img.width, h = img.height;
      if (w >= h && w > maxSide) { h = Math.round(h * maxSide / w); w = maxSide; }
      else if (h > maxSide) { w = Math.round(w * maxSide / h); h = maxSide; }
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL("image/jpeg", quality));
    };
    img.onerror = reject; img.src = url;
  });
}

// Lo de hoy (revisión, zonas, reportes y avisos que me tocan)
export function useCaducidadesHoy(activo = true) {
  const [d, setD] = useState(null);
  const recargar = useCallback(async () => {
    try { const r = await sb.rpc("caducidades_hoy", {}); setD(r || null); return r; } catch (e) { return null; }
  }, []);
  useEffect(() => { if (activo) recargar(); }, [activo, recargar]);
  return { d, setD, recargar };
}

// Buscador del catálogo con escáner (cámara o pistola)
function BuscarProducto({ valor, onElegir }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [camara, setCamara] = useState(false);
  const [aMano, setAMano] = useState(false);
  const [msg, setMsg] = useState("");
  const video = useRef(null);
  const buscar = useCallback(async (txt) => {
    const t = String(txt || "").trim();
    if (t.length < 2) { setRes([]); return; }
    setBuscando(true);
    try { const r = await sb.rpc("caducidades_buscar_producto", { p_q: t }); const l = Array.isArray(r) ? r : []; setRes(l); setMsg(l.length ? "" : /^\d{6,}$/.test(t) ? "Ese código no está en el catálogo. Búscalo por el nombre o escríbelo a mano." : "No sale nada con ese nombre."); if (/^\d{6,}$/.test(t) && l.length === 1) { onElegir({ product_id: l[0].id, nombre: l[0].nombre }); setQ(""); setRes([]); } }
    catch (e) { setMsg("No se ha podido buscar. Prueba otra vez."); }
    setBuscando(false);
  }, [onElegir]);
  useEffect(() => { if (/^\d+$/.test(q)) return; const t = setTimeout(() => buscar(q), 300); return () => clearTimeout(t); }, [q, buscar]);
  useEffect(() => {
    if (!camara) return;
    let stream, parar = false;
    (async () => {
      try {
        stream = await abrirCamara();
        if (parar) { stream.getTracks().forEach((t) => t.stop()); return; }
        if (video.current) { video.current.srcObject = stream; await video.current.play(); }
        const det = await crearLector();
        if (!det) { setMsg(MSG_SIN_LECTOR); setCamara(false); return; }
        while (!parar) {
          const r = await det.detect(video.current).catch(() => []);
          if (r?.[0]?.rawValue) { const c = String(r[0].rawValue).replace(/\D/g, ""); setCamara(false); setQ(c); buscar(c); break; }
          await new Promise((s) => setTimeout(s, 250));
        }
      } catch (e) { setMsg(mensajeErrorCamara(e)); setCamara(false); }
    })();
    return () => { parar = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [camara, buscar]);

  if (valor) return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, background: "#fff", border: `1.5px solid ${C.grn}`, borderRadius: 11, padding: "9px 12px" }}>
      <span style={{ flex: 1, minWidth: 0, fontFamily: F, fontSize: 14, color: C.char, overflowWrap: "anywhere" }}>{valor.nombre}{!valor.product_id && <span style={{ color: C.mut, fontSize: 12 }}> · escrito a mano</span>}</span>
      <button type="button" onClick={() => { onElegir(null); setAMano(false); }} style={{ background: "none", border: "none", color: C.blu, fontFamily: F, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>Cambiar</button>
    </div>
  );
  if (aMano) return <ProductoAMano onElegir={onElegir} onVolver={() => setAMano(false)} />;
  return (
    <div>
      <div style={{ display: "flex", gap: 8 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") buscar(q); }} placeholder="Nombre o código de barras" aria-label="Buscar producto" style={{ ...campo, flex: 1, minWidth: 0 }} />
        <button type="button" aria-label="Escanear con la cámara" onClick={() => { setMsg(""); setCamara(true); }} style={{ width: 46, flexShrink: 0, border: `1.5px solid ${C.brd}`, borderRadius: 11, background: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={C.char} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
        </button>
      </div>
      {camara && <div style={{ marginTop: 8 }}><video ref={video} muted playsInline style={{ width: "100%", borderRadius: 12, background: "#000" }} /><button type="button" onClick={() => setCamara(false)} style={{ width: "100%", marginTop: 6, background: "none", border: "none", color: C.mut, fontFamily: F, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cerrar la cámara</button></div>}
      {buscando && <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 6 }}>Buscando…</div>}
      {res.length > 0 && (
        <div style={{ marginTop: 6, border: `1px solid ${C.brdL}`, borderRadius: 11, background: "#fff", maxHeight: 220, overflowY: "auto" }}>
          {res.map((p, i) => (
            <button key={p.id} type="button" onClick={() => { onElegir({ product_id: p.id, nombre: p.nombre }); setQ(""); setRes([]); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 12px", border: "none", borderTop: i ? `1px solid ${C.brdL}` : "none", background: "#fff", cursor: "pointer", fontFamily: F, fontSize: 13.5, color: C.char }}>
              {p.nombre}{p.codigo && <span style={{ color: C.mutL, fontSize: 11.5 }}> · {p.codigo}</span>}
            </button>
          ))}
        </div>
      )}
      {msg && <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 6 }}>{msg}</div>}
      <button type="button" onClick={() => setAMano(true)} style={{ marginTop: 6, background: "none", border: "none", padding: 0, color: C.blu, fontFamily: F, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>No está en el catálogo: escribir el nombre</button>
    </div>
  );
}
function ProductoAMano({ onElegir, onVolver }) {
  const [t, setT] = useState("");
  return (
    <div>
      <div style={{ display: "flex", gap: 8 }}>
        <input value={t} autoFocus maxLength={160} onChange={(e) => setT(e.target.value)} placeholder="Nombre del producto" aria-label="Nombre del producto" style={{ ...campo, flex: 1, minWidth: 0 }} />
        <button type="button" disabled={t.trim().length < 3} onClick={() => onElegir({ product_id: null, nombre: t.replace(/\s+/g, " ").trim() })} style={{ flexShrink: 0, padding: "0 12px", border: "none", borderRadius: 11, background: C.char, color: C.gold, fontFamily: F, fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: t.trim().length < 3 ? 0.5 : 1 }}>Usar</button>
      </div>
      <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 5 }}>Si no está en Epos, la merma la mete dirección a mano. La foto es obligatoria.</div>
      <button type="button" onClick={onVolver} style={{ marginTop: 4, background: "none", border: "none", padding: 0, color: C.blu, fontFamily: F, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>Volver al buscador</button>
    </div>
  );
}

// Botón «Reportar producto» y su formulario. Se envía al momento.
export function ReportarProducto({ zonas, zonaDia, onHecho, nota, abrirDirecto }) {
  const vacio = () => ({ prod: null, zona: zonaDia || "", cantidad: "1", fecha: "", caso: null, foto: null });
  const [form, setForm] = useState(() => (abrirDirecto ? vacio() : null)); // #273: desde «En la tienda» se abre ya con el formulario
  const [err, setErr] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [ok, setOk] = useState("");
  const set = (k, v) => setForm((x) => ({ ...x, [k]: v }));
  const onFoto = async (e) => {
    const f = (e.target.files || [])[0]; e.target.value = "";
    if (!f) return;
    setProcesando(true);
    try { set("foto", await comprimir(f)); setErr(""); } catch { setErr("No se pudo procesar la foto. Prueba otra vez."); }
    setProcesando(false);
  };
  const enviar = async () => {
    const hoy = hoyYmd();
    if (!form.prod) return setErr("Elige el producto");
    if (!form.zona) return setErr("Elige la zona");
    const cant = Number(String(form.cantidad).replace(",", "."));
    if (!(cant > 0)) return setErr("Pon la cantidad");
    if (!form.fecha) return setErr("Pon la fecha de caducidad");
    if (!form.foto) return setErr("Falta la foto del producto");
    if (!form.caso) return setErr("Elige qué has encontrado");
    if ((form.caso === 1 || form.caso === 3) && form.fecha >= hoy) return setErr("Con esa fecha no está caducado: elige «2 días o menos»");
    if ((form.caso === 2 || form.caso === 4 || form.caso === 5) && form.fecha < hoy) return setErr("Esa fecha ya ha pasado: está caducado");
    const dias = Math.round((new Date(form.fecha + "T12:00:00") - new Date(hoy + "T12:00:00")) / 86400000); // #289
    if (form.caso === 5 && dias <= 2) return setErr("Le quedan 2 días o menos: elige «Le quedan 2 días o menos y no tiene pegatina»");
    if (form.caso === 5 && dias > 7) return setErr("Le quedan más de 7 días: todavía no lleva pegatina");
    if (form.caso === 2 && dias > 2) return setErr(dias > 7 ? "Le quedan más de 7 días: todavía no se reporta" : "Le quedan más de 2 días: ponle la pegatina y elige «Le quedan 7 días o menos, no tenía pegatina y se la he puesto»");
    if (form.caso === 4 && dias > 2) return setErr("Le quedan más de 2 días y ya tiene pegatina: no se reporta");
    setEnviando(true); setErr("");
    try {
      const r = await sb.rpc("caducidades_reportar", { p: { product_id: form.prod.product_id, producto_nombre: form.prod.nombre, zona: form.zona, cantidad: cant, fecha_caducidad: form.fecha, caso: form.caso, foto: form.foto } });
      const c = form.caso;
      setOk(c === 1 || c === 3 ? (form.prod.product_id ? "Enviado. Se apunta la merma en Epos: no hace falta meterla en la caja." : "Enviado. No está en Epos: dirección mete la merma a mano.") : c === 2 ? "Enviado. Retíralo de la venta." : "Enviado. El día que caduca le sale a la principal de mañana para retirarlo.");
      setForm(null);
      onHecho && onHecho(r);
    } catch (e) { setErr(errTxt(e) || "No se ha podido enviar. Prueba otra vez."); }
    setEnviando(false);
  };
  const hoy = hoyYmd();
  if (!form) return (
    <div style={{ marginTop: 10 }}>
      <button type="button" onClick={() => { setForm(vacio()); setErr(""); setOk(""); }} style={{ width: "100%", padding: 11, borderRadius: 11, cursor: "pointer", fontFamily: F, fontSize: 14, fontWeight: 700, border: `1.5px solid ${ROJO}`, background: "#fff", color: ROJO }}>+ Reportar caducidad</button>
      {ok && <div role="status" style={{ fontFamily: F, fontSize: 12.5, color: C.grn, fontWeight: 600, marginTop: 6 }}>✓ {ok}</div>}
      {nota && <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 6 }}>{nota}</div>}
    </div>
  );
  return (
    <div style={{ marginTop: 10, background: "#FBF4F3", border: "1px solid #EDC9C3", borderRadius: 13, padding: 12 }}>
      <div style={{ fontFamily: SF, fontSize: 16, color: C.char }}>Reportar caducidad</div>
      <div style={lblS}>Producto</div>
      <BuscarProducto valor={form.prod} onElegir={(p) => set("prod", p)} />
      <div style={lblS}>Zona donde lo has encontrado</div>
      <select value={form.zona} onChange={(e) => set("zona", e.target.value)} aria-label="Zona" style={campo}>
        <option value="">Elige la zona…</option>
        {(zonas || []).map((z) => <option key={z} value={z}>{z.charAt(0).toUpperCase() + z.slice(1)}{z === zonaDia ? " (la de hoy)" : ""}</option>)}
      </select>
      <div style={{ display: "flex", gap: 10 }}>
        <div style={{ flex: "0 0 96px" }}>
          <div style={lblS}>Cantidad</div>
          <input value={form.cantidad} inputMode="numeric" onChange={(e) => set("cantidad", e.target.value.replace(/[^\d,]/g, "").slice(0, 5))} aria-label="Cantidad" style={{ ...campo, textAlign: "center" }} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={lblS}>Fecha de caducidad</div>
          <input type="date" value={form.fecha} onChange={(e) => set("fecha", e.target.value)} aria-label="Fecha de caducidad" style={campo} />
        </div>
      </div>
      <div style={lblS}>Foto del producto</div>
      {form.foto
        ? <div style={{ display: "flex", alignItems: "center", gap: 10 }}><img src={form.foto} alt="Foto del producto" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 8 }} /><button type="button" onClick={() => set("foto", null)} style={{ background: "none", border: "none", color: C.blu, fontFamily: F, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>Cambiar foto</button></div>
        : <label style={{ width: 72, height: 72, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, border: `1.5px dashed ${ROJO}`, borderRadius: 8, cursor: "pointer", color: ROJO, fontFamily: F, fontSize: 22, background: "#fff" }}>
            {procesando ? <span style={{ fontSize: 10 }}>…</span> : <>+<span style={{ fontSize: 9.5, fontWeight: 700 }}>foto</span></>}
            <input type="file" accept="image/*" capture="environment" onChange={onFoto} style={{ display: "none" }} />
          </label>}
      <div style={lblS}>¿Qué has encontrado?</div>
      <div role="radiogroup" aria-label="Qué has encontrado" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {CASOS.map((c) => {
          const on = form.caso === c.id;
          const dd = form.fecha ? Math.round((new Date(form.fecha + "T12:00:00") - new Date(hoy + "T12:00:00")) / 86400000) : null; // #289
          const raro = form.fecha && (((c.id === 1 || c.id === 3) && dd >= 0) || ((c.id === 2 || c.id === 4) && (dd < 0 || dd > 2)) || (c.id === 5 && (dd <= 2 || dd > 7)));
          return (
            <button key={c.id} type="button" role="radio" aria-checked={on} onClick={() => set("caso", c.id)} style={{ textAlign: "left", padding: "9px 11px", borderRadius: 11, cursor: "pointer", border: `1.5px solid ${on ? c.col : C.brd}`, background: on ? "#fff" : "#FDFCFA", opacity: raro && !on ? 0.55 : 1 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 16, height: 16, borderRadius: 999, border: `2px solid ${on ? c.col : C.brd}`, background: on ? c.col : "#fff", flexShrink: 0 }} />
                <span style={{ fontFamily: F, fontSize: 13.5, fontWeight: 700, color: on ? c.col : C.char }}>{c.id}. {c.titulo}</span>
              </span>
              <span style={{ display: "block", fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 2, marginLeft: 24 }}>{c.sub}</span>
            </button>
          );
        })}
      </div>
      <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 8 }}>Con pegatina y más de 2 días, o con más de 7 días: no se reporta.</div>
      {err && <div role="alert" style={{ fontFamily: F, fontSize: 12.5, color: ROJO, marginTop: 8 }}>{err}</div>}
      <button type="button" onClick={enviar} disabled={enviando} style={{ ...btnDark, fontSize: 15, padding: 12, marginTop: 12, opacity: enviando ? 0.5 : 1 }}>{enviando ? "Enviando…" : "Enviar"}</button>
      <button type="button" onClick={() => { setForm(null); setErr(""); }} style={{ width: "100%", marginTop: 6, background: "none", border: "none", color: C.mut, fontFamily: F, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancelar</button>
    </div>
  );
}

const MERMA = { ok: "merma apuntada en Epos", pendiente: "apuntando la merma en Epos…", enviando: "apuntando la merma en Epos…", error: "Epos no la ha aceptado: dirección la mete a mano", manual: "no está en Epos: dirección mete la merma a mano", tpv: "merma metida en el TPV" };
// Lista de lo reportado (hoy)
export function ListaReportes({ reportes }) {
  if (!reportes || !reportes.length) return null;
  return (
    <div style={{ marginTop: 10 }}>
      {reportes.map((p) => {
        const c = casoDe(p.caso);
        return (
          <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, background: "#FAF8F4", border: `1px solid ${C.brdL}`, borderRadius: 11, padding: 8, marginBottom: 7 }}>
            {p.foto && <img src={p.foto} alt={`Foto de ${p.producto}`} style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 8, flexShrink: 0 }} />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: F, fontSize: 13, color: C.char, overflowWrap: "anywhere" }}>{p.caso ? <><b>{p.producto}</b> · {num(p.cantidad)} ud · caduca el {fechaCorta(p.fecha_caducidad)}</> : p.producto}</div>
              <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 700, color: c ? c.col : p.con_pegatina ? C.grn : ROJO, marginTop: 2 }}>
                {c ? c.titulo : p.con_pegatina ? "Llevaba pegatina" : "Sin pegatina"}
                <span style={{ color: C.mut, fontWeight: 500 }}> · {p.zona} · {p.hora}{p.quien ? ` · ${p.quien}` : ""}{p.merma_estado ? ` · ${MERMA[p.merma_estado] || p.merma_estado}` : ""}{p.caso === 4 || p.caso === 5 ? (p.aviso_estado === "retirado" ? " · ya retirado y en merma" : " · se retira el día que caduca") : ""}</span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// #289: tareas de los casos 4 y 5 el día que caducan (principal de mañana; si la marca «No hecho», principal de tarde): «Retirado y en merma» / «No hecho» con motivo
export function AvisosCaducidad({ avisos, onCambio }) {
  const [abierto, setAbierto] = useState(null); // id con «No hecho» abierto
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState("");
  if (!avisos || !avisos.length) return null;
  const marcar = async (a, estado) => {
    if (estado === "no_hecho" && !motivo.trim()) { setErr("Escribe el motivo"); return; }
    setBusy(a.id); setErr("");
    try { const r = await sb.rpc("caducidades_aviso_marcar", { p_id: a.id, p_estado: estado, p_motivo: estado === "no_hecho" ? motivo.trim() : null }); setAbierto(null); setMotivo(""); onCambio && onCambio(r); }
    catch (e) { setErr(errTxt(e) || "No se ha podido guardar"); }
    setBusy(null);
  };
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: ROJO, margin: "2px 2px 10px" }}>Productos que caducan hoy: retíralos</div>
      {avisos.map((a) => {
        const hecho = a.marcado && a.marcado.estado === "no_hecho";
        return (
          <div key={a.id} style={{ background: "#fff", border: `1.5px solid ${hecho ? C.brdL : a.caducado ? ROJO : AMBAR}`, borderRadius: 13, padding: "12px 14px", marginBottom: 9 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              {a.foto && <img src={a.foto} alt={`Foto de ${a.producto}`} style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 8, flexShrink: 0 }} />}
              <div style={{ flex: 1, minWidth: 0, fontFamily: F, fontSize: 13.5, color: C.char, lineHeight: 1.4 }}>
                <b>Retira {a.producto}</b> · {num(a.cantidad)} ud. · zona {a.zona} · {a.caducado ? <b style={{ color: ROJO }}>caducó el {fechaCorta(a.fecha_caducidad)}</b> : <b style={{ color: ROJO }}>caduca hoy</b>}
                <div style={{ fontSize: 11.5, color: C.mutL, marginTop: 2 }}>Lo reportó {a.quien || "—"} ({a.turno} del {fechaCorta(a.fecha)}){a.caso === 5 ? " · le puso la pegatina" : ""}{Number(a.no_hechos) ? ` · ${a.no_hechos} ${Number(a.no_hechos) === 1 ? "vez" : "veces"} sin hacer` : ""}</div>
              </div>
            </div>
            {hecho ? <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 8 }}>Marcado como no hecho en este turno («{a.marcado.motivo}»). {a.mi_turno === "mañana" ? "Pasa a la principal de tarde." : "Pasa al turno siguiente."}</div>
              : abierto === a.id ? (
                <div style={{ marginTop: 8 }}>
                  <input value={motivo} autoFocus maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (por qué no se ha hecho)" aria-label="Motivo" style={{ ...campo }} />
                  <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                    <button type="button" onClick={() => { setAbierto(null); setMotivo(""); setErr(""); }} style={{ flex: 1, padding: 10, borderRadius: 10, border: `1.5px solid ${C.brd}`, background: "#fff", fontFamily: F, fontSize: 13, fontWeight: 600, color: C.char, cursor: "pointer" }}>Cancelar</button>
                    <button type="button" disabled={busy === a.id} onClick={() => marcar(a, "no_hecho")} style={{ flex: 1, padding: 10, borderRadius: 10, border: "none", background: ROJO, color: "#fff", fontFamily: F, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Guardar «No hecho»</button>
                  </div>
                </div>
              ) : (
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button type="button" onClick={() => { setAbierto(a.id); setMotivo(""); setErr(""); }} style={{ flex: 1, padding: 10, borderRadius: 10, border: `1.5px solid ${C.brd}`, background: "#fff", fontFamily: F, fontSize: 13, fontWeight: 600, color: C.char, cursor: "pointer" }}>No hecho</button>
                  <button type="button" disabled={busy === a.id} onClick={() => marcar(a, "retirado")} style={{ flex: 1.4, padding: 10, borderRadius: 10, border: "none", background: C.grn, color: "#fff", fontFamily: F, fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: busy === a.id ? 0.5 : 1 }}>{busy === a.id ? "Guardando…" : "Retirado y en merma"}</button>
                </div>
              )}
          </div>
        );
      })}
      {err && <div role="alert" style={{ fontFamily: F, fontSize: 12.5, color: ROJO, marginTop: 4 }}>{err}</div>}
    </div>
  );
}
// Avisos de los casos 4 y 5 aún sin marcar en este turno (para no dejar cerrar sin marcarlos)
export const avisosSinMarcar = (avisos) => (avisos || []).filter((a) => !(a.marcado && a.marcado.estado));

// Inicio: «Caducidades de hoy» (siempre), con la revisión del día y el botón «Reportar producto»
export function CaducidadesHoy({ onAbrirTurno }) {
  const { d, setD } = useCaducidadesHoy(true);
  if (!d || !d.zona_dia) return null;
  return (
    <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 16, padding: "13px 16px 14px", marginTop: 12 }}>
      <div style={{ fontFamily: F, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700, color: C.mutL }}>Caducidades de hoy</div>
      <div style={{ fontFamily: SF, fontSize: 17, color: C.char, marginTop: 4 }}>Revisión · {d.zona_dia}</div>
      <div style={{ fontFamily: F, fontSize: 12.5, color: d.envio ? C.grn : C.mut, fontWeight: d.envio ? 700 : 500, marginTop: 3 }}>{d.envio ? `✓ Enviada a las ${d.envio.hora}${d.envio.quien ? ` por ${d.envio.quien}` : ""}` : "La revisión de esta mañana aún no se ha enviado."}</div>
      {(d.avisos || []).length > 0 && onAbrirTurno && (
        <button type="button" onClick={onAbrirTurno} style={{ width: "100%", textAlign: "left", marginTop: 10, padding: "10px 12px", borderRadius: 11, border: `1.5px solid ${AMBAR}`, background: "#FDF6EA", cursor: "pointer", fontFamily: F, fontSize: 13, color: C.char }}>
          <b>{d.avisos.length === 1 ? "1 producto caduca hoy" : `${d.avisos.length} productos caducan hoy`}</b> y te toca retirarlos. Míralo en «Mi turno» →
        </button>
      )}
      <ListaReportes reportes={d.reportes} />
      <ReportarProducto zonas={d.zonas} zonaDia={d.zona_dia} onHecho={(r) => r && setD(r)} nota="Si encuentras un producto caducado o que caduca en 7 días o menos sin pegatina, repórtalo aquí: se envía al momento y queda unido a la revisión de hoy." />
    </div>
  );
}

// #273 (cambio de Pablo): pantalla «Reportar producto» que se abre desde «En la tienda» en el inicio.
// Arriba, la revisión del día (zona y si ya se ha enviado); debajo, el formulario con los cinco casos y lo reportado hoy.
export function ReportarProductoPantalla({ onAbrirTurno }) {
  const { d, setD } = useCaducidadesHoy(true);
  if (!d) return <div style={{ fontFamily: F, fontSize: 13, color: C.mut, textAlign: "center", padding: 30 }}>Cargando…</div>;
  return (
    <div style={{ padding: "14px 16px 28px", maxWidth: 540, margin: "0 auto" }}>
      <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 16, padding: "13px 16px 14px" }}>
        <div style={{ fontFamily: F, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700, color: C.mutL }}>Caducidades de hoy</div>
        {d.zona_dia ? (
          <>
            <div style={{ fontFamily: SF, fontSize: 17, color: C.char, marginTop: 4 }}>Revisión · {d.zona_dia}</div>
            <div style={{ fontFamily: F, fontSize: 12.5, color: d.envio ? C.grn : C.mut, fontWeight: d.envio ? 700 : 500, marginTop: 3 }}>{d.envio ? `✓ Enviada a las ${d.envio.hora}${d.envio.quien ? ` por ${d.envio.quien}` : ""}` : "La revisión de esta mañana aún no se ha enviado."}</div>
          </>
        ) : <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 4 }}>Hoy no hay revisión de caducidades programada.</div>}
        {(d.avisos || []).length > 0 && onAbrirTurno && (
          <button type="button" onClick={onAbrirTurno} style={{ width: "100%", textAlign: "left", marginTop: 10, padding: "10px 12px", borderRadius: 11, border: `1.5px solid ${AMBAR}`, background: "#FDF6EA", cursor: "pointer", fontFamily: F, fontSize: 13, color: C.char }}>
            <b>{d.avisos.length === 1 ? "1 producto caduca hoy" : `${d.avisos.length} productos caducan hoy`}</b> y te toca retirarlos. Míralo en «Mi turno» →
          </button>
        )}
      </div>
      <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 16, padding: "4px 16px 14px", marginTop: 12 }}>
        <ReportarProducto abrirDirecto zonas={d.zonas} zonaDia={d.zona_dia} onHecho={(r) => r && setD(r)} nota="Si encuentras un producto caducado o que caduca en 7 días o menos sin pegatina, repórtalo aquí: se envía al momento y queda unido a la revisión de hoy." />
        <ListaReportes reportes={d.reportes} />
      </div>
    </div>
  );
}
