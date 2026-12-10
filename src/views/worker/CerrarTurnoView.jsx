import { useState, useEffect, useCallback } from "react";
import { F, SF, C, btnDark } from "../../lib/styles.js";
import { IcoCheck } from "../../lib/icons.jsx";
import { fmt2, pn } from "../../lib/utils.js";
import { sb } from "../../lib/supabase.js";
import { ymd } from "../../lib/turnos.js";
import { AcogidaParte, guardarPartes, faltaParte } from "../../components/AcogidaHoy.jsx"; // #242
import { useFichasTareas, BotonComoSeHace, FichaComoSeHace } from "../../components/FichaComoSeHace.jsx"; // #257
import { CaducadosTarea, esCaducidades } from "../../components/CaducadosTarea.jsx"; // #259
import { ReportarProducto, ListaReportes, AvisosCaducidad, avisosSinMarcar, useCaducidadesHoy } from "../../components/CaducidadesReporte.jsx"; // #273
import { usaFichaMedias, errorMedias, resumenMedias, paraEnviar, MediasPartesEditor, MediasPartesVer, useMediasPartes } from "../../components/MediasPartes.jsx"; // #268

function isoDow(d) { const g = d.getDay(); return g === 0 ? 7 : g; }
const SUG = { "Mañana": "mañana", "Apoyo 1": "mañana", "Tarde": "tarde", "Apoyo 2": "tarde" };
// #56: tareas extra (fuera de la checklist). Misma normalización que la base de datos (tarea_extra_clave)
export const claveExtra = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const MAX_EXTRA = 80;
const chipExtra = { fontFamily: F, fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: C.goldSub, background: "#FBF0DA", borderRadius: 999, padding: "3px 8px", flexShrink: 0 };
// #201: estados del cierre. «medias» pasa al turno siguiente con lo que queda; «noproc» no cuenta en el porcentaje
const AMBAR = "#C27C0E";
const EST_BD = { hecha: "hecha", medias: "a_medias", noproc: "no_procedia", no: "no_hecha" };
const fechaCortaX = (f) => new Date(f + "T12:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "numeric" });
// #272: texto del error que devuelve la base de datos
const errTxt = (e) => { const m = String((e && e.message) || ""); const mm = m.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/); try { if (mm) return JSON.parse('"' + mm[1] + '"'); } catch (x) { /* noop */ } return m; };
const grpLbl = { fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: C.mutL, margin: "2px 2px 10px" };

export function CerrarTurnoView({ user }) {
  // #165: la fecha y la hora las decide el servidor (el móvil solo es el plan B si no hay conexión con ese dato)
  const [ctx, setCtx] = useState(null);
  const [fechaSel, setFechaSel] = useState(null);
  const ahoraDisp = new Date();
  const fechaHoy = ctx?.hoy || ymd(ahoraDisp);
  const fechaTarde = ctx?.tarde_fecha || (ahoraDisp.getHours() < 3 ? ymd(new Date(ahoraDisp.getTime() - 86400000)) : fechaHoy);
  const fecha = fechaSel || fechaHoy;
  const diaDe = (f) => new Date(f + "T12:00:00");
  const dow = isoDow(diaDe(fecha));
  const fechaLarga = diaDe(fecha).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
  const fechaCorta = (f) => diaDe(f).toLocaleDateString("es-ES", { day: "numeric", month: "numeric" });
  // #25: desde el 24/10/2026 el cierre de caja se hace solo en Epos; aquí ya no se piden cifras de caja
  const sinCaja = fecha >= "2026-10-24";

  const [turno, setTurno] = useState(null);
  const [modo, setModo] = useState("ver");
  const [sugerido, setSugerido] = useState(null);
  const [tareas, setTareas] = useState([]);
  const [detalles, setDetalles] = useState({}); // #221: líneas informativas por tarea (familias a reponer)
  const [pideHora, setPideHora] = useState({}); // #222: tareas que piden la hora a la que se hicieron
  const [paqLista, setPaqLista] = useState({}); // #223: paqueterías a marcar en «Picar paquetería»
  const [obsExtra, setObsExtra] = useState({}); // #224: observaciones de las tareas extra (por texto)
  const [estado, setEstado] = useState({});
  const [yaCerrado, setYaCerrado] = useState(null);
  const [cajaCerrada, setCajaCerrada] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [msg, setMsg] = useState("");
  const [extras, setExtras] = useState([]);
  const [extrasCerradas, setExtrasCerradas] = useState([]);
  const [hojaExtra, setHojaExtra] = useState(false);
  const [txtExtra, setTxtExtra] = useState("");
  const [sugerencias, setSugerencias] = useState(null);
  // #199: personas de apoyo que siguen en la tienda y tareas que se les pueden pasar
  const [apoyoDisp, setApoyoDisp] = useState(null);
  const fichas = useFichasTareas(); // #257
  const [fichaAbierta, setFichaAbierta] = useState(null);
  const [pasadasCerradas, setPasadasCerradas] = useState([]);
  const [caducados, setCaducados] = useState([]); // #259: productos caducados de «Revisión de caducidades»
  // #272: la revisión de caducidades de la mañana se envía en el momento (arriba, en «Ahora»)
  const [revCad, setRevCad] = useState(null);
  const [enviandoRev, setEnviandoRev] = useState(false);
  const [msgRev, setMsgRev] = useState("");
  const cad = useCaducidadesHoy(!!turno && fechaSel === fechaHoy); // #273: lo reportado hoy y los avisos del caso 4
  const partesOrigen = useMediasPartes(tareas.filter(t => t.origen).map(t => t.origen.id)); // #268
  const partesCerrado = useMediasPartes((yaCerrado || []).filter(it => it.estado === "a_medias").map(it => it.id)); // #268

  const [caja, setCaja] = useState({ c1e: "", c1t: "", c2e: "", c2t: "" });
  const [provList, setProvList] = useState([]);
  const [selProv, setSelProv] = useState({});
  // #242: si hoy lleva a una trabajadora nueva en formación, el parte va dentro de este cierre
  const [acoCierre, setAcoCierre] = useState([]);
  const [partes, setPartes] = useState({});
  const [faltaAco, setFaltaAco] = useState(false);
  useEffect(() => {
    setFaltaAco(false);
    if (!turno) { setAcoCierre([]); return; }
    sb.rpc("acogida_mi_dia", { p_fecha: fecha }).then((r) => setAcoCierre((Array.isArray(r) ? r : []).filter((x) => x.turno === turno && x.fecha === fecha))).catch(() => setAcoCierre([]));
  }, [turno, fecha]);

  useEffect(() => {
    (async () => {
      try { const c = await sb.rpc("cierre_contexto", {}); if (c && c.hoy) setCtx(c); } catch (e) { /* noop */ }
    })();
  }, [user.id]);

  useEffect(() => {
    (async () => {
      try {
        const fs = ctx?.tarde_de_ayer ? `in.(${fechaHoy},${fechaTarde})` : `eq.${fechaHoy}`;
        const r = await sb.select("horarios", `select=turno,fecha&usuario_id=eq.${user.id}&fecha=${fs}`);
        const delHoy = r.find(x => x.fecha === fechaHoy && SUG[x.turno]);
        const deAyer = r.find(x => x.fecha === fechaTarde && fechaTarde !== fechaHoy && SUG[x.turno] === "tarde");
        const m = deAyer || delHoy;
        if (m) setSugerido(SUG[m.turno]);
      } catch (e) { /* noop */ }
    })();
  }, [user.id, fechaHoy, fechaTarde, ctx?.tarde_de_ayer]);

  const cargarRev = useCallback(async (tn, ff) => {
    setMsgRev("");
    if (tn !== "mañana" || ff !== fechaHoy) { setRevCad(null); return null; }
    try { const r = await sb.rpc("caducidades_revision_hoy", {}); const v = r && r.fecha === ff && r.tarea ? r : null; setRevCad(v); return v; } catch (e) { setRevCad(null); return null; }
  }, [fechaHoy]);

  const load = useCallback(async (tn, f) => {
    const ff = f || fecha;
    const dw = isoDow(diaDe(ff));
    setLoading(true); setMsg("");
    cargarRev(tn, ff);
    try {
      const ex = await sb.select("cierres_turno", `select=id&usuario_id=eq.${user.id}&fecha=eq.${ff}&turno=eq.${tn}`);
      if (ex[0]) {
        const items = await sb.select("cierre_items", `select=id,tarea_texto,hecha,justificacion,estado,origen_item_id&cierre_id=eq.${ex[0].id}&order=id.asc`);
        setYaCerrado(items);
        try { setExtrasCerradas(await sb.select("cierre_tareas_extra", `select=texto&cierre_id=eq.${ex[0].id}&order=id.asc`)); } catch (e) { setExtrasCerradas([]); }
        try { setPasadasCerradas(await sb.select("cierre_traspasos", `select=tarea_texto,estado&cierre_id=eq.${ex[0].id}&order=id.asc`)); } catch (e) { setPasadasCerradas([]); }
        try {
          const cc = await sb.select("cierres_caja", `select=*&cierre_turno_id=eq.${ex[0].id}`);
          if (cc[0]) {
            const facs = await sb.select("facturas_proveedores", `select=proveedor,importe,caja&cierre_caja_id=eq.${cc[0].id}`);
            setCajaCerrada({ row: cc[0], facturas: facs });
          } else setCajaCerrada(null);
        } catch (e) { setCajaCerrada(null); }
        setTareas([]); setLoading(false); return;
      }
      setYaCerrado(null); setCajaCerrada(null); setPasadasCerradas([]);
      setApoyoDisp(null);
      sb.rpc("cierre_apoyos_disponibles", { p_turno: tn }).then((d) => { if (d && d.fecha === ff && (d.apoyos || []).length) setApoyoDisp(d); }).catch(() => {});
      const all = await sb.select("cierre_tareas", `select=id,orden,texto,dia_semana,hora,grupo&turno=eq.${tn}&activa=eq.true&order=orden.asc`);
      sb.select("cierre_tareas_detalle", "select=tarea_id,lineas,pide_hora,paqueterias").then(d => { const m = {}, h = {}, pq = {}; (d || []).forEach(x => { m[x.tarea_id] = x.lineas || []; if (x.pide_hora) h[x.tarea_id] = true; if ((x.paqueterias || []).length) pq[x.tarea_id] = x.paqueterias; }); setDetalles(m); setPideHora(h); setPaqLista(pq); }).catch(() => { setDetalles({}); setPideHora({}); setPaqLista({}); }); // #221 #222 #223
      // #201: lo que el turno anterior dejó «A medias» (no en un turno reabierto: ese día ya pasó)
      let medias = [];
      const reab = (ctx?.reabiertos || []).some(rb => rb.fecha === ff && rb.turno === tn);
      if (!reab) { try { const m = await sb.rpc("cierre_pendientes_a_medias", { p_fecha: ff, p_turno: tn }); medias = Array.isArray(m) ? m : []; } catch (e) { medias = []; } }
      const aplican = [...medias.map(m => ({ id: `m${m.id}`, texto: m.texto, hora: null, grupo: "medias", origen: m })), ...all.filter(t => t.dia_semana == null || t.dia_semana === dw)];
      setTareas(aplican);
      const st = {}; aplican.forEach(t => { st[t.id] = { estado: null, nota: "" }; });
      setEstado(st);
    } catch (e) { setMsg(e.message || "Error"); }
    setLoading(false);
  }, [user.id, fecha, ctx, cargarRev]);

  const cargarProv = useCallback(async (tn) => {
    try {
      const p = await sb.select("facturas_proveedores", `select=id,proveedor,importe&tipo_pago=eq.efectivo&fecha=eq.${fecha}&turno=eq.${tn}&cierre_caja_id=is.null&order=proveedor.asc`);
      setProvList(p);
    } catch (e) { setProvList([]); }
  }, [fecha]);

  const elegir = (tn, f) => {
    const ff = f || (tn === "tarde" ? fechaTarde : fechaHoy);
    setFechaSel(ff); setTurno(tn); setModo("ver"); setExtras([]); setCaducados([]); load(tn, ff);
  };
  const volver = () => { setRevCad(null); setFechaSel(null); setTurno(null); setModo("ver"); setTareas([]); setYaCerrado(null); setCajaCerrada(null); setExtras([]); setCaducados([]); setMsg(""); setApoyoDisp(null); };

  const abrirHojaExtra = async () => {
    setTxtExtra(""); setHojaExtra(true);
    if (sugerencias === null) {
      try { const r = await sb.rpc("tareas_extra_sugerencias", {}); setSugerencias(Array.isArray(r) ? r : []); } catch (e) { setSugerencias([]); }
    }
  };
  const anadirExtra = () => {
    const t = txtExtra.replace(/\s+/g, " ").trim();
    if (!t || t.length > MAX_EXTRA) return;
    if (!extras.some((x) => claveExtra(x) === claveExtra(t))) setExtras((xs) => [...xs, t]);
    setHojaExtra(false); setTxtExtra("");
  };
  const quitarExtra = (i) => setExtras((xs) => xs.filter((_, k) => k !== i));
  const abrirCierre = async () => {
    setMsg("");
    const rv = await cargarRev(turno, fecha); // #272: por si la ha enviado otra compañera mientras tanto
    const st = {}; tareas.forEach(t => { st[t.id] = (rv && rv.envio && esCaducidades(t)) ? { estado: "hecha", nota: "", enviada: true } : { estado: null, nota: "" }; });
    setEstado(st); setModo("cerrar");
  };
  // #272: enviar la revisión (la primera vez, con o sin productos) o un producto más después
  const enviarRevision = async (lista) => {
    const r = await sb.rpc("caducidades_enviar", { p_caducados: lista });
    if (r && r.tarea) setRevCad(r);
    cad.recargar(); // #273
    return r;
  };
  const pulsarEnviarRevision = async () => {
    setEnviandoRev(true); setMsgRev("");
    try { await enviarRevision(caducados); setCaducados([]); } catch (e) { setMsgRev(errTxt(e) || "No se ha podido enviar. Prueba otra vez."); }
    setEnviandoRev(false);
  };
  const envioCad = revCad && revCad.envio;
  const apoyos = (apoyoDisp && apoyoDisp.apoyos) || [];
  const pasable = (t) => !t.origen && apoyos.length > 0 && ((apoyoDisp && apoyoDisp.pasables) || []).includes(t.id);
  const apoyoDe = (id) => apoyos.find(a => a.usuario_id === id);
  // Con una sola persona de apoyo se elige sola; con varias, la principal elige a cuál
  const setEst = (id, v) => setEstado(s => ({ ...s, [id]: { ...s[id], estado: v, apoyo: v === "apoyo" ? (s[id] && s[id].apoyo) || (apoyos.length === 1 ? apoyos[0].usuario_id : null) : null } }));
  const setApoyo = (id, uid) => setEstado(s => ({ ...s, [id]: { ...s[id], apoyo: uid } }));
  const setNota = (id, v) => setEstado(s => ({ ...s, [id]: { ...s[id], nota: v } }));
  const setObs = (id, v) => setEstado(s => ({ ...s, [id]: { ...s[id], obs: v.slice(0, 200) } })); // #224
  const obsDe = (st) => ((st && st.obs) || "").replace(/\s+/g, " ").trim() || null;
  // #222: hora a la que se hizo (solo en las tareas que la piden); al marcar «Hecha» trae la hora del momento
  const pideHoraDe = (t) => !!pideHora[t.origen ? t.origen.tarea_id : t.id];
  const ahoraHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const setHora = (id, v) => setEstado(s => ({ ...s, [id]: { ...s[id], hora: v } }));
  const marcarHecha = (t) => setEstado(s => ({ ...s, [t.id]: { ...s[t.id], estado: "hecha", apoyo: null, hora: (s[t.id] && s[t.id].hora) || (pideHoraDe(t) ? ahoraHM() : "") } }));
  // #223: paqueterías de «Picar paquetería». Hecha: se marcan las picadas. A medias: Picada / Falta / No vino en cada una
  const paqDe = (t) => paqLista[t.origen ? t.origen.tarea_id : t.id] || [];
  const setPaq = (id, nombre, v) => setEstado(s => { const p = { ...((s[id] && s[id].paq) || {}) }; if (p[nombre] === v) delete p[nombre]; else p[nombre] = v; return { ...s, [id]: { ...s[id], paq: p } }; });
  const paqResumen = (t, st) => { const p = (st && st.paq) || {}, l = paqDe(t); const pic = l.filter(n => p[n] === "picada"), fal = l.filter(n => p[n] === "falta"); return `Picadas: ${pic.join(", ") || "—"} · Falta por picar: ${fal.join(", ") || "—"}`; };
  const paqError = (t, st) => {
    const l = paqDe(t); if (!l.length || !st) return null; const p = st.paq || {};
    if (st.estado === "hecha") return l.some(n => p[n] === "picada") ? null : "Marca al menos una paquetería";
    if (st.estado === "medias") {
      if (l.some(n => !p[n])) return "Marca cada paquetería: Picada, Falta o No vino";
      if (!l.some(n => p[n] === "picada") || !l.some(n => p[n] === "falta")) return "A medias necesita al menos una picada y una que falte";
    }
    return null;
  };
  const paqItems = (t, st) => { const l = paqDe(t); if (!l.length || (st.estado !== "hecha" && st.estado !== "medias")) return null; const p = st.paq || {}; return l.map(n => ({ nombre: n, estado: st.estado === "hecha" ? (p[n] === "picada" ? "picada" : "no_vino") : p[n] })); };
  const setProvCaja = (id, n) => setSelProv(s => { const c = { ...s }; if (c[id] === n) delete c[id]; else c[id] = n; return c; });

  // #268: «A medias» con la ficha (las tareas que la usan): se marca lo hecho en vez de escribir lo que queda
  const fichaMediasDe = (t) => { const f = fichas[t.origen ? t.origen.tarea_id : t.id]; return usaFichaMedias(t.texto, f, paqDe(t).length > 0) ? f : null; };
  const setMp = (id, v) => setEstado(s => ({ ...s, [id]: { ...s[id], mp: v } }));
  const justif = (s, t) => (s.estado === "medias" && t && paqDe(t).length) ? paqResumen(t, s) : (s.estado === "medias" && t && fichaMediasDe(t)) ? resumenMedias(fichaMediasDe(t), s.mp) : (s.estado === "no" || s.estado === "medias") ? s.nota.trim() : null;
  const revisadas = tareas.filter(t => estado[t.id] && estado[t.id].estado).length;

  const irACaja = async () => {
    const sinRevisar = tareas.filter(t => !estado[t.id] || !estado[t.id].estado);
    if (sinRevisar.length) { setMsg(`Te faltan ${sinRevisar.length} ${sinRevisar.length === 1 ? "tarea" : "tareas"} por revisar`); return; }
    const faltaMotivo = tareas.filter(t => { const s = estado[t.id]; return s.estado === "no" && !s.nota.trim(); });
    if (faltaMotivo.length) { setMsg("Indica el motivo de las tareas no hechas"); return; }
    const faltaQueda = tareas.filter(t => { const s = estado[t.id]; return s.estado === "medias" && !paqDe(t).length && !fichaMediasDe(t) && !s.nota.trim(); });
    if (faltaQueda.length) { setMsg("Escribe qué queda por hacer en las tareas a medias"); return; }
    const conMp = tareas.map(t => estado[t.id].estado === "medias" && fichaMediasDe(t) ? errorMedias(t.texto, fichaMediasDe(t), estado[t.id].mp) : null).find(Boolean); // #268
    if (conMp) { setMsg(conMp); return; }
    const faltaApoyo = tareas.filter(t => { const s = estado[t.id]; return s.estado === "apoyo" && !apoyoDe(s.apoyo); });
    if (faltaApoyo.length) { setMsg("Elige a quién le dejas cada tarea"); return; }
    const conPaq = tareas.map(t => paqError(t, estado[t.id])).find(Boolean); // #223
    if (conPaq) { setMsg(conPaq); return; }
    const conHora = tareas.filter(t => estado[t.id].estado === "hecha" && pideHoraDe(t));
    if (conHora.some(t => !(estado[t.id].hora || "").trim())) { setMsg("Pon la hora a la que se limpió"); return; }
    if (conHora.some(t => estado[t.id].hora < "07:00" || estado[t.id].hora > "23:00")) { setMsg("La hora tiene que estar entre las 7:00 y las 23:00"); return; }
    if (fecha === fechaHoy && cad.d && avisosSinMarcar(cad.d.avisos).length) { setMsg("Antes de cerrar, marca arriba los productos que caducan hoy: «Retirado y en merma» o «No hecho»"); window.scrollTo({ top: 0, behavior: "smooth" }); return; } // #273
    const sinParte = faltaParte(acoCierre, partes); // #242
    if (sinParte) { setFaltaAco(true); setMsg(`Apunta qué NO ha entendido hoy ${String(sinParte.nombre || "").split(" ")[0]}`); return; }
    setMsg("");
    if (sinCaja) { setConfirmando(true); return; }
    await cargarProv(turno);
    setCaja({ c1e: "", c1t: "", c2e: "", c2t: "" });
    setSelProv({});
    setModo("caja");
  };

  const enviar = async () => {
    setSaving(true); setMsg("");
    try {
      const items = tareas.filter(t => estado[t.id].estado !== "apoyo").map(t => ({ tarea_id: t.origen ? t.origen.tarea_id : t.id, tarea_texto: t.texto, hecha: estado[t.id].estado === "hecha", estado: EST_BD[estado[t.id].estado], justificacion: justif(estado[t.id], t), origen_item_id: t.origen ? t.origen.id : null, paqueterias: paqItems(t, estado[t.id]), observacion: obsDe(estado[t.id]), hora: estado[t.id].estado === "hecha" && pideHoraDe(t) ? estado[t.id].hora : null, medias_partes: estado[t.id].estado === "medias" && fichaMediasDe(t) ? paraEnviar(fichaMediasDe(t), estado[t.id].mp) : undefined }));
      const p_traspasos = tareas.filter(t => estado[t.id].estado === "apoyo").map(t => ({ tarea_id: t.id, apoyo_id: estado[t.id].apoyo, observacion: obsDe(estado[t.id]) }));
      const p_caja = sinCaja ? null : { caja1: { efectivo: pn(caja.c1e), tarjeta: pn(caja.c1t) }, caja2: { efectivo: pn(caja.c2e), tarjeta: pn(caja.c2t) } };
      const p_facturas = sinCaja ? [] : Object.entries(selProv).map(([id, c]) => ({ id, caja: c }));
      // #222: cerrar_turno_v2 comprueba y guarda la hora; por dentro cierra igual que antes (con o sin apoyo)
      // #224: cerrar_turno_v3 guarda además las observaciones de cada tarea (por dentro llama a cerrar_turno_v2)
      const p_obs_extras = extras.map(x => ({ texto: x, observacion: (obsExtra[claveExtra(x)] || "").replace(/\s+/g, " ").trim() })).filter(x => x.observacion);
      if (acoCierre.length) await guardarPartes(acoCierre, partes); // #242: el parte de la acogida, antes de cerrar
      // #259: cerrar_turno_v4 = cerrar_turno_v3 + los productos caducados (en la misma operación)
      // #268: cerrar_turno_v5 = cerrar_turno_v4 + lo marcado de la ficha en las tareas «A medias»
      // #272: cerrar_turno_v6 = cerrar_turno_v5 + la revisión de caducidades ya enviada sale como hecha con su hora
      const p_caducados = tareas.some(esCaducidades) && !envioCad ? caducados : [];
      const r = await sb.rpc("cerrar_turno_v6", { p_fecha: fecha, p_turno: turno, p_items: items, p_notas: null, p_caja, p_facturas, p_extras: extras, p_traspasos, p_obs_extras, p_caducados });
      setCaducados([]);
      const fReal = (r && r.fecha) || fecha;
      if (fReal !== fecha) setFechaSel(fReal);
      try { const c = await sb.rpc("cierre_contexto", {}); if (c && c.hoy) setCtx(c); } catch (e) { /* noop */ }
      setConfirmando(false);
      setModo("ver");
      await load(turno, fReal);
    } catch (e) { setMsg(errTxt(e) || "Error al cerrar"); setConfirmando(false); }
    setSaving(false);
  };

  const vieneDe = (t) => t.origen && (
    <div style={{ fontFamily: F, fontSize: 12.5, color: AMBAR, lineHeight: 1.4, marginTop: 4 }}>
      La dejó a medias {t.origen.de || "el turno anterior"} ({t.origen.turno} del {fechaCortaX(t.origen.fecha)}).{partesOrigen[t.origen.id] ? <MediasPartesVer partes={partesOrigen[t.origen.id]} /> : <> Queda: <b>{t.origen.queda}</b></>}
    </div>
  );
  // #221: solo informativo (en gris, una por línea); no se marca
  const detalleDe = (t) => {
    const l = detalles[t.origen ? t.origen.tarea_id : t.id] || [];
    return l.length ? <div style={{ marginTop: 4, fontWeight: 400 }}>{l.map((x, i) => <div key={i} style={{ fontFamily: F, fontSize: 12.5, color: C.mut, lineHeight: 1.45 }}>{x}</div>)}</div> : null;
  };
  // #257: botón «Cómo se hace» con la ficha de la tarea (si dirección la ha escrito)
  const fichaDe = (t) => fichas[t.origen ? t.origen.tarea_id : t.id];
  const comoSeHace = (t) => fichaDe(t) ? <div><BotonComoSeHace onClick={() => setFichaAbierta({ titulo: t.texto, ficha: fichaDe(t) })} /></div> : null;
  const caducadosDe = (t) => !esCaducidades(t) ? null // #259
    : envioCad ? <div style={{ fontFamily: F, fontSize: 12.5, color: C.grn, fontWeight: 700, marginTop: 6 }}>✓ Enviada a las {envioCad.hora}{envioCad.quien ? ` por ${envioCad.quien}` : ""}{(revCad.productos || []).length ? ` · ${revCad.productos.length} ${revCad.productos.length === 1 ? "producto" : "productos"}` : ""}</div>
    : (revCad && !revCad.cerrada_en_cierre && modo === "ver") ? <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 6 }}>Hazla y envíala arriba, en «Ahora».</div>
    : (fecha === fechaHoy && cad.d) ? <ReportarProducto zonas={cad.d.zonas} zonaDia={cad.d.zona_dia} onHecho={(r) => r && cad.setD(r)} nota="Cada producto se envía en cuanto pulsas «Enviar». Si no has encontrado nada, no hace falta reportar." /> // #273
    : <CaducadosTarea lista={caducados} onChange={setCaducados} />;
  // #273/#289: tareas de los casos 4 y 5 (productos que caducan hoy, a la principal de mañana)
  const bloqueAvisos = () => (fecha === fechaHoy && cad.d && (cad.d.avisos || []).length) ? <AvisosCaducidad avisos={cad.d.avisos} onCambio={(r) => r && cad.setD(r)} /> : null;
  // #272: bloque «Ahora» con la revisión de caducidades del día (turno de mañana de hoy)
  const bloqueAhora = () => {
    if (!revCad || !revCad.tarea || revCad.cerrada_en_cierre) return null;
    if (yaCerrado && !envioCad) return null;
    const prods = revCad.productos || [];
    return (
      <div style={{ marginBottom: 18 }}>
        <div style={{ ...grpLbl, color: C.goldSub }}>Ahora</div>
        <div style={{ background: "#fff", border: `1.5px solid ${envioCad ? "#BFE6CC" : C.gold}`, borderRadius: 14, padding: "14px 14px 12px" }}>
          <div style={{ fontFamily: SF, fontSize: 16, color: C.char }}>Revisión de caducidades · {revCad.tarea.zona || ""}</div>
          {envioCad ? (
            <>
              <div style={{ fontFamily: F, fontSize: 13, color: C.grn, fontWeight: 700, marginTop: 6 }}>✓ Enviada a las {envioCad.hora}{envioCad.quien ? ` por ${envioCad.quien}` : ""}</div>
              <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 4, lineHeight: 1.45 }}>Si encuentras otro producto durante el turno, añádelo aquí: se envía al momento. En el cierre ya sale como hecha.</div>
              {cad.d ? <> {/* #273 */}
                <ListaReportes reportes={cad.d.reportes} />
                <ReportarProducto zonas={cad.d.zonas} zonaDia={cad.d.zona_dia} onHecho={(r) => r && cad.setD(r)} nota="Cada producto se envía en cuanto pulsas «Enviar»." />
              </> : prods.length > 0 && <div style={{ marginTop: 10 }}>{prods.map((p) => <div key={p.id} style={{ fontFamily: F, fontSize: 13, color: C.char, marginBottom: 6 }}>{p.observacion}</div>)}</div>}
            </>
          ) : (
            <>
              <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 4, lineHeight: 1.45 }}>Reporta cada producto que encuentres con «Reportar caducidad» (se envía al momento). Cuando termines la revisión de la zona, pulsa «Enviar revisión». Si no has encontrado nada, envíala igual.</div>
              {cad.d ? <> {/* #273 */}
                <ListaReportes reportes={cad.d.reportes} />
                <ReportarProducto zonas={cad.d.zonas} zonaDia={cad.d.zona_dia} onHecho={(r) => r && cad.setD(r)} />
              </> : <CaducadosTarea lista={caducados} onChange={setCaducados} nota={caducados.length ? "Se envían al pulsar «Enviar revisión»." : null} />}
              {msgRev && <div style={{ fontFamily: F, fontSize: 12.5, color: C.red, marginTop: 8 }}>{msgRev}</div>}
              <button type="button" onClick={pulsarEnviarRevision} disabled={enviandoRev} style={{ ...btnDark, fontSize: 15, padding: 13, marginTop: 12, opacity: enviandoRev ? 0.5 : 1 }}>{enviandoRev ? "Enviando…" : caducados.length ? `Enviar revisión (${caducados.length} ${caducados.length === 1 ? "producto" : "productos"})` : "Enviar revisión"}</button>
            </>
          )}
        </div>
      </div>
    );
  };
  const filaVer = (t) => (
    <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 12, background: "#fff", border: `1px solid ${t.origen ? AMBAR : C.brdL}`, borderRadius: 13, padding: "13px 14px", marginBottom: 9 }}>
      <span style={{ width: 20, height: 20, borderRadius: "999px", border: `2px solid ${t.origen ? AMBAR : C.brd}`, flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <span style={{ fontFamily: F, fontSize: 14, color: C.char, fontWeight: 500 }}>{t.texto}{t.hora ? <span style={{ color: C.mut, fontSize: 12 }}> · {t.hora}</span> : null}</span>
        {detalleDe(t)}
        {vieneDe(t)}
        {comoSeHace(t)}
        {caducadosDe(t)}
      </div>
    </div>
  );

  const segBtn = (activo, tipo) => {
    const col = tipo === "hecha" ? C.grn : tipo === "apoyo" ? C.blu : tipo === "medias" ? AMBAR : tipo === "noproc" ? C.mut : C.red;
    return { flex: "1 1 40%", textAlign: "center", padding: "9px 6px", borderRadius: 10, cursor: "pointer", fontFamily: F, fontSize: 13, fontWeight: 700, border: `1.5px solid ${activo ? col : C.brd}`, background: activo ? col : "#fff", color: activo ? "#fff" : C.mut };
  };

  const tarjetaTarea = (t) => {
    const st = estado[t.id] || { estado: null, nota: "" };
    const done = st.estado === "hecha", no = st.estado === "no", alApoyo = st.estado === "apoyo", medias = st.estado === "medias", noproc = st.estado === "noproc";
    const ap = alApoyo ? apoyoDe(st.apoyo) : null;
    const puedePasar = pasable(t);
    if (st.enviada && envioCad && esCaducidades(t)) return ( // #272: ya enviada: sale hecha, no se vuelve a marcar
      <div key={t.id} style={{ background: "#fff", border: "1.5px solid #BFE6CC", borderRadius: 13, padding: "13px 14px", marginBottom: 9 }}>
        <div style={{ fontFamily: F, fontSize: 14, color: C.char, fontWeight: 500 }}>{t.texto}</div>
        {caducadosDe(t)}
        <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 4 }}>Ya está enviada: cuenta como hecha y no hay que marcarla.</div>
      </div>
    );
    return (
      <div key={t.id} style={{ background: "#fff", border: `1.5px solid ${no ? C.red : done ? "#BFE6CC" : alApoyo ? C.blu : medias ? AMBAR : noproc ? C.mutL : t.origen ? AMBAR : C.brdL}`, borderRadius: 13, padding: "13px 14px", marginBottom: 9 }}>
        <div style={{ fontFamily: F, fontSize: 14, color: C.char, fontWeight: 500, marginBottom: 10 }}>{t.texto}{t.hora ? <span style={{ color: C.mut, fontSize: 12 }}> · {t.hora}</span> : null}{detalleDe(t)}{vieneDe(t)}{comoSeHace(t)}</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button onClick={() => marcarHecha(t)} style={segBtn(done, "hecha")}>Hecha</button>
          {puedePasar
            ? <button onClick={() => setEst(t.id, "apoyo")} style={segBtn(alApoyo, "apoyo")}>Al apoyo</button>
            : <button onClick={() => setEst(t.id, "medias")} style={segBtn(medias, "medias")}>A medias</button>}
          {!t.origen && <button onClick={() => setEst(t.id, "noproc")} style={segBtn(noproc, "noproc")}>No procedía</button>}
          <button onClick={() => setEst(t.id, "no")} style={segBtn(no, "no")}>No hecha</button>
        </div>
        {done && pideHoraDe(t) && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 600, color: C.grn, marginBottom: 8 }}>¿A qué hora se limpió?</div>
            <input type="time" min="07:00" max="23:00" value={st.hora || ""} onChange={e => setHora(t.id, e.target.value)} style={{ boxSizing: "border-box", padding: "9px 12px", background: "#F1F8F3", border: `1px solid ${(st.hora || "") ? "#BFE6CC" : C.red}`, borderRadius: 10, fontFamily: F, fontSize: 15, color: C.char, outline: "none" }} />
            {!(st.hora || "") && <div style={{ fontFamily: F, fontSize: 11.5, color: C.red, marginTop: 6 }}>Pon la hora a la que se limpió</div>}
          </div>
        )}
        {done && paqDe(t).length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 600, color: C.grn, marginBottom: 8 }}>¿Qué paqueterías han venido?</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {paqDe(t).map(n => { const on = (st.paq || {})[n] === "picada"; return <button key={n} onClick={() => setPaq(t.id, n, "picada")} style={{ padding: "8px 12px", borderRadius: 10, cursor: "pointer", fontFamily: F, fontSize: 12.5, fontWeight: 700, border: `1.5px solid ${on ? C.grn : C.brd}`, background: on ? C.grn : "#fff", color: on ? "#fff" : C.char }}>{on ? "✓ " : ""}{n}</button>; })}
            </div>
            {paqError(t, st) && <div style={{ fontFamily: F, fontSize: 11.5, color: C.red, marginTop: 6 }}>{paqError(t, st)}</div>}
          </div>
        )}
        {medias && paqDe(t).length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 600, color: AMBAR, marginBottom: 8 }}>Marca cada paquetería. Lo que falte pasa al turno siguiente.</div>
            {paqDe(t).map(n => (
              <div key={n} style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                <div style={{ width: 62, fontFamily: F, fontSize: 12.5, fontWeight: 600, color: C.char }}>{n}</div>
                {[["picada", "Picada", C.grn], ["falta", "Falta", AMBAR], ["no_vino", "No vino", C.mut]].map(([v, txt, col]) => { const on = (st.paq || {})[n] === v; return <button key={v} onClick={() => setPaq(t.id, n, v)} style={{ flex: 1, padding: "7px 4px", borderRadius: 9, cursor: "pointer", fontFamily: F, fontSize: 12, fontWeight: 700, border: `1.5px solid ${on ? col : C.brd}`, background: on ? col : "#fff", color: on ? "#fff" : C.mut }}>{txt}</button>; })}
              </div>
            ))}
            <div style={{ fontFamily: F, fontSize: 12, color: "#7A4E06", marginTop: 4 }}>{paqResumen(t, st)}</div>
            {paqError(t, st) && <div style={{ fontFamily: F, fontSize: 11.5, color: C.red, marginTop: 6 }}>{paqError(t, st)}</div>}
            {t.origen && <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 6, lineHeight: 1.4 }}>Ya venía a medias: si se vuelve a quedar a medias, se avisa a dirección.</div>}
          </div>
        )}
        {medias && !paqDe(t).length && fichaMediasDe(t) && <MediasPartesEditor ficha={fichaMediasDe(t)} valor={st.mp} onChange={v => setMp(t.id, v)} nota={t.origen ? "Ya venía a medias: si se vuelve a quedar a medias, se avisa a dirección. Lo que no marques pasa al turno siguiente." : "Lo que no marques pasa así al turno siguiente."} />}
        {medias && !paqDe(t).length && !fichaMediasDe(t) && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 600, color: AMBAR, marginBottom: 8 }}>¿Qué queda por hacer? Pasa así al turno siguiente.</div>
            <input value={st.nota} onChange={e => setNota(t.id, e.target.value)} placeholder="Por ejemplo: queda picar Vinted e InPost" style={{ width: "100%", boxSizing: "border-box", padding: "9px 12px", background: "#FDF6E8", border: "1px solid #EBCB8F", borderRadius: 10, fontFamily: F, fontSize: 12.5, color: "#7A4E06", outline: "none" }} />
            {t.origen && <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 6, lineHeight: 1.4 }}>Ya venía a medias: si se vuelve a quedar a medias, se avisa a dirección.</div>}
          </div>
        )}
        {noproc && <div style={{ marginTop: 10, fontFamily: F, fontSize: 12.5, color: C.mut, lineHeight: 1.4 }}>Hoy no tocaba. No cuenta ni como hecha ni como no hecha. El turno siguiente lo puede revisar.</div>}
        {alApoyo && apoyos.length > 1 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 600, color: C.mut, marginBottom: 8 }}>¿A quién se la dejas?</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {apoyos.map(a => { const on = st.apoyo === a.usuario_id; return (
                <button key={a.usuario_id} onClick={() => setApoyo(t.id, a.usuario_id)} style={{ padding: "8px 12px", borderRadius: 10, cursor: "pointer", fontFamily: F, fontSize: 12.5, fontWeight: 700, border: `1.5px solid ${on ? C.blu : C.brd}`, background: on ? C.blu : "#fff", color: on ? "#fff" : C.char }}>{a.nombre} · {a.turno}</button>); })}
            </div>
          </div>
        )}
        {ap && <div style={{ marginTop: 10, fontFamily: F, fontSize: 12.5, color: C.blu, fontWeight: 600, lineHeight: 1.4 }}>Se la dejas a {ap.nombre} · {ap.turno} hasta las {ap.plazo}. La cierra ella.</div>}
        {no && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 600, color: "#B23A2C", marginBottom: 8 }}>¿Por qué no se ha hecho?</div>
            <input value={st.nota} onChange={e => setNota(t.id, e.target.value)} placeholder="Escribe el motivo" style={{ width: "100%", boxSizing: "border-box", padding: "9px 12px", background: "#FBF4F3", border: "1px solid #EDC9C3", borderRadius: 10, fontFamily: F, fontSize: 12.5, color: "#B23A2C", outline: "none" }} />
          </div>
        )}
        <div style={{ marginTop: 10 }}><input value={st.obs || ""} onChange={e => setObs(t.id, e.target.value)} maxLength={200} placeholder="Observaciones (opcional)" style={{ width: "100%", boxSizing: "border-box", padding: "8px 12px", background: "#FAF8F4", border: `1px solid ${C.brdL}`, borderRadius: 10, fontFamily: F, fontSize: 12.5, color: C.char, outline: "none" }} /></div>{/* #224 */}
        {caducadosDe(t)}
      </div>
    );
  };

  const cajaInput = (key, label) => (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 600, color: C.mut, marginBottom: 5 }}>{label}</div>
      <div style={{ position: "relative" }}>
        <input value={caja[key]} onChange={e => setCaja(c => ({ ...c, [key]: e.target.value }))} inputMode="decimal" placeholder="0,00" style={{ width: "100%", boxSizing: "border-box", padding: "11px 24px 11px 12px", border: `1.5px solid ${C.brd}`, borderRadius: 10, fontFamily: F, fontSize: 15, color: C.char, outline: "none" }} />
        <span style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", color: C.mutL, fontFamily: F, fontSize: 14 }}>€</span>
      </div>
    </div>
  );

  const cajaCard = (titulo, kE, kT) => (
    <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 15, padding: 15, marginBottom: 12 }}>
      <div style={{ fontFamily: SF, fontSize: 16, color: C.char, marginBottom: 12 }}>{titulo}</div>
      <div style={{ display: "flex", gap: 10 }}>
        {cajaInput(kE, "Efectivo (ventas)")}
        {cajaInput(kT, "Tarjeta")}
      </div>
    </div>
  );

  if (!turno) {
    return (
      <div style={{ padding: "16px", maxWidth: 540, margin: "0 auto" }}>
        <div style={{ fontFamily: F, fontSize: 11, color: C.mutL, textTransform: "uppercase", letterSpacing: "0.1em", fontWeight: 600, marginBottom: 6 }}>Hoy</div>
        <div style={{ fontFamily: SF, fontSize: 22, color: C.char, textTransform: "capitalize", marginBottom: 22 }}>{fechaLarga}</div>
        {(ctx?.reabiertos || []).length > 0 && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontFamily: F, fontSize: 14, color: C.mut, marginBottom: 10 }}>Turnos reabiertos por dirección</div>
            {ctx.reabiertos.map((rb) => (
              <button key={rb.fecha + rb.turno} onClick={() => elegir(rb.turno, rb.fecha)} style={{ width: "100%", boxSizing: "border-box", textAlign: "left", background: "#FBF0DA", border: `1.5px solid ${C.gold}`, borderRadius: 14, padding: 14, marginBottom: 10, cursor: "pointer" }}>
                <span style={{ display: "block", fontFamily: SF, fontSize: 16, color: C.char }}>Cerrar turno de {rb.turno} del {fechaCorta(rb.fecha)}</span>
                <span style={{ display: "block", fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 3 }}>Reabierto por dirección. Se guarda con su fecha original. Disponible hasta el {new Date(rb.vence_en).toLocaleString("es-ES", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}.</span>
              </button>
            ))}
          </div>
        )}
        <div style={{ fontFamily: F, fontSize: 14, color: C.mut, marginBottom: 14 }}>¿Qué turno vas a hacer?</div>
        {[["mañana", "Turno de mañana", "07:00 – 15:00", "#cbf7d0", "#06281C", "M"], ["tarde", "Turno de tarde", "15:00 – 23:00", "#f5a68e", "#5a1f10", "T"]].map(([tn, lab, horas, bg, fg, ini]) => (
          <button key={tn} onClick={() => elegir(tn)} style={{ width: "100%", boxSizing: "border-box", textAlign: "left", background: "#fff", border: `1.5px solid ${sugerido === tn ? C.gold : C.brdL}`, borderRadius: 16, padding: 18, marginBottom: 12, cursor: "pointer", display: "flex", alignItems: "center", gap: 14 }}>
            <span style={{ width: 44, height: 44, borderRadius: 13, background: bg, color: fg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontFamily: SF, fontSize: 20 }}>{ini}</span>
            <span style={{ flex: 1 }}>
              <span style={{ display: "block", fontFamily: SF, fontSize: 18, color: C.char }}>{lab}</span>
              <span style={{ display: "block", fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 2 }}>{horas}</span>
              {tn === "tarde" && fechaTarde !== fechaHoy && <span style={{ display: "block", fontFamily: F, fontSize: 12.5, color: C.goldSub, fontWeight: 700, marginTop: 3 }}>Pendiente de ayer ({fechaCorta(fechaTarde)}) · puedes cerrarlo hasta las 3:00</span>}
            </span>
            {sugerido === tn && <span style={{ fontFamily: F, fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: C.goldSub, background: "#FBF0DA", borderRadius: 999, padding: "4px 9px" }}>Tu turno hoy</span>}
          </button>
        ))}
      </div>
    );
  }

  const medias = tareas.filter(t => t.grupo === "medias");
  const diarias = tareas.filter(t => t.grupo !== "semanal" && t.grupo !== "medias");
  const semanales = tareas.filter(t => t.grupo === "semanal");
  const completo = revisadas === tareas.length && tareas.length > 0;

  const ticketsC1 = provList.filter(p => selProv[p.id] === 1).reduce((s, p) => s + Number(p.importe), 0);
  const ticketsC2 = provList.filter(p => selProv[p.id] === 2).reduce((s, p) => s + Number(p.importe), 0);
  const totalTickets = ticketsC1 + ticketsC2;
  const sub1 = pn(caja.c1e) + pn(caja.c1t);
  const sub2 = pn(caja.c2e) + pn(caja.c2t);
  const totalDia = sub1 + sub2;

  const hechasN = tareas.filter(t => estado[t.id] && estado[t.id].estado === "hecha").length;
  const pasadasN = tareas.filter(t => estado[t.id] && estado[t.id].estado === "apoyo");
  const pasadasA = [...new Set(pasadasN.map(t => (apoyoDe(estado[t.id].apoyo) || {}).nombre).filter(Boolean))];
  const noHechasList = tareas.filter(t => estado[t.id] && estado[t.id].estado === "no").map(t => ({ texto: t.texto, nota: estado[t.id].nota }));
  const mediasList = tareas.filter(t => estado[t.id] && estado[t.id].estado === "medias").map(t => ({ texto: t.texto, nota: justif(estado[t.id], t) }));
  const noProcN = tareas.filter(t => estado[t.id] && estado[t.id].estado === "noproc").length;

  const backAction = modo === "caja" ? () => { setModo("cerrar"); setMsg(""); } : (modo === "cerrar" && !yaCerrado ? () => { setModo("ver"); setMsg(""); } : volver);
  const backLabel = modo === "caja" ? "‹ Volver a las tareas" : (modo === "cerrar" && !yaCerrado ? "‹ Volver a las tareas" : "‹ Cambiar turno");

  return (
    <div style={{ padding: "16px", maxWidth: 540, margin: "0 auto" }}>
      {fichaAbierta && <FichaComoSeHace titulo={fichaAbierta.titulo} ficha={fichaAbierta.ficha} onClose={() => setFichaAbierta(null)} />}
      <button onClick={backAction} style={{ background: "none", border: "none", color: C.blu, fontFamily: F, fontSize: 13, fontWeight: 600, cursor: "pointer", padding: 0, marginBottom: 10 }}>{backLabel}</button>
      <div style={{ fontFamily: SF, fontSize: 18, color: C.char, textTransform: "capitalize", marginBottom: 14 }}>Turno de {turno}</div>

      {msg && <div style={{ fontFamily: F, fontSize: 13, color: C.red, marginBottom: 12, textAlign: "center" }}>{msg}</div>}

      {loading ? <div style={{ fontFamily: F, fontSize: 13, color: C.mut, textAlign: "center", padding: 20 }}>Cargando…</div>
        : yaCerrado ? (
          <div>
            <div style={{ background: "#E7F3EC", color: "#1E7A46", fontFamily: SF, fontSize: 16, borderRadius: 14, padding: 14, marginBottom: 14, textAlign: "center" }}>Turno cerrado ✓</div>
            {bloqueAhora()}
            {yaCerrado.map((it, i) => { const med = it.estado === "a_medias", np = it.estado === "no_procedia"; return (
              <div key={i} style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 13, padding: "11px 14px", marginBottom: 8, display: "flex", alignItems: "center", gap: 12 }}>
                <span style={{ width: 24, height: 24, borderRadius: 7, background: it.hecha ? C.grn : med ? "#FDF0D8" : np ? "#F0EADF" : "#FBEAE7", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  {it.hecha ? <IcoCheck size={15} color="#fff" sw={3} /> : med ? <span style={{ color: AMBAR, fontSize: 12, fontWeight: 800 }}>½</span> : np ? <span style={{ color: C.mut, fontSize: 14, fontWeight: 800 }}>–</span> : <span style={{ color: "#B23A2C", fontSize: 13, fontWeight: 700 }}>✕</span>}
                </span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: F, fontSize: 14, color: C.char }}>{it.tarea_texto}{it.origen_item_id ? <span style={{ color: C.mut, fontSize: 12 }}> · venía a medias</span> : null}</div>
                  {med && (partesCerrado[it.id] ? <MediasPartesVer partes={partesCerrado[it.id]} /> : <div style={{ fontFamily: F, fontSize: 12, color: AMBAR, marginTop: 3 }}>A medias · queda: {it.justificacion}</div>)}
                  {np && <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 3 }}>No procedía</div>}
                  {!it.hecha && !med && !np && it.justificacion && <div style={{ fontFamily: F, fontSize: 12, color: "#B23A2C", marginTop: 3 }}>{it.justificacion}</div>}
                </div>
              </div>
            ); })}
            {pasadasCerradas.length > 0 && <div style={{ ...grpLbl, marginTop: 16 }}>Pasadas al apoyo · no cuentan para ti</div>}
            {pasadasCerradas.map((x, i) => (
              <div key={`p${i}`} style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 13, padding: "11px 14px", marginBottom: 8, display: "flex", alignItems: "center", gap: 12 }}>
                <span style={{ width: 24, height: 24, borderRadius: 7, background: "#E6EEF8", color: C.blu, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontFamily: F, fontSize: 13, fontWeight: 700 }}>→</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: F, fontSize: 14, color: C.char }}>{x.tarea_texto}</div>
                  <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 2 }}>Pasada al apoyo · {x.estado === "hecha" ? "hecha" : x.estado === "no_hecha" ? "no hecha" : x.estado === "sin_cerrar" ? "sin cerrar" : "la cierra ella"}</div>
                </div>
              </div>
            ))}
            {extrasCerradas.length > 0 && <div style={{ ...grpLbl, marginTop: 16 }}>Otras tareas que hiciste</div>}
            {extrasCerradas.map((x, i) => (
              <div key={`x${i}`} style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 13, padding: "11px 14px", marginBottom: 8, display: "flex", alignItems: "center", gap: 12 }}>
                <span style={{ width: 24, height: 24, borderRadius: 7, background: C.grn, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><IcoCheck size={15} color="#fff" sw={3} /></span>
                <div style={{ flex: 1, fontFamily: F, fontSize: 14, color: C.char }}>{x.texto}</div>
                <span style={chipExtra}>Extra</span>
              </div>
            ))}
            {cajaCerrada && (() => {
              const c = cajaCerrada.row;
              const facs1 = cajaCerrada.facturas.filter(f => f.caja === 1);
              const facs2 = cajaCerrada.facturas.filter(f => f.caja === 2);
              const tk1 = facs1.reduce((s, f) => s + Number(f.importe), 0);
              const tk2 = facs2.reduce((s, f) => s + Number(f.importe), 0);
              const s1 = Number(c.caja1_efectivo) + Number(c.caja1_tarjeta);
              const s2 = Number(c.caja2_efectivo) + Number(c.caja2_tarjeta);
              const provTotal = tk1 + tk2;
              const linea = (l, v, mut) => <div style={{ display: "flex", justifyContent: "space-between", fontFamily: F, fontSize: 13, color: mut ? C.mutL : C.mut, marginBottom: 5 }}><span>{l}</span><span style={{ color: mut ? C.mut : C.char, fontWeight: 600 }}>{fmt2(v)}</span></div>;
              const bloque = (titulo, ef, ta, facs, sub) => (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: C.char, marginBottom: 7 }}>{titulo}</div>
                  {linea("Efectivo (ventas)", ef)}
                  {linea("Tarjeta", ta)}
                  <div style={{ display: "flex", justifyContent: "space-between", fontFamily: F, fontSize: 13, color: C.char, fontWeight: 700, marginTop: 4, paddingTop: 6, borderTop: `1px dashed ${C.brdL}` }}><span>Ventas de la caja</span><span>{fmt2(sub)}</span></div>
                  {facs.length > 0 && <div style={{ fontFamily: F, fontSize: 10.5, color: C.mutL, marginTop: 8, marginBottom: 4 }}>Pagado a proveedores desde esta caja (no es venta):</div>}
                  {facs.map((f, i) => linea(`· ${f.proveedor}`, f.importe, true))}
                </div>
              );
              return (
                <div style={{ marginTop: 18 }}>
                  <div style={grpLbl}>Cierre de caja</div>
                  <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 14, padding: 15 }}>
                    {bloque("Caja 1", c.caja1_efectivo, c.caja1_tarjeta, facs1, s1)}
                    {bloque("Caja 2", c.caja2_efectivo, c.caja2_tarjeta, facs2, s2)}
                    <div style={{ display: "flex", justifyContent: "space-between", fontFamily: SF, fontSize: 16, color: C.char, borderTop: `1px solid ${C.brdL}`, paddingTop: 11 }}><span>Total del día</span><span>{fmt2(s1 + s2)}</span></div>
                    {provTotal > 0 && <div style={{ display: "flex", justifyContent: "space-between", fontFamily: F, fontSize: 12, color: C.mutL, marginTop: 8 }}><span>Pagado a proveedores (sale de la caja)</span><span>{fmt2(provTotal)}</span></div>}
                  </div>
                </div>
              );
            })()}
          </div>
        ) : modo === "ver" ? (
          <div>
            {bloqueAvisos()}
            {bloqueAhora()}
            <div style={{ fontFamily: F, fontSize: 13, color: C.mut, marginBottom: 14 }}>Estas son tus tareas de hoy. Ve haciéndolas y cierra el turno al final.</div>
            {medias.length > 0 && <div style={{ ...grpLbl, color: AMBAR }}>Vienen a medias del turno anterior</div>}
            {medias.map(filaVer)}
            {(semanales.length > 0 || medias.length > 0) && <div style={{ ...grpLbl, marginTop: medias.length ? 18 : 2 }}>Diarias</div>}
            {diarias.map(filaVer)}
            {semanales.length > 0 && <div style={{ ...grpLbl, marginTop: 18 }}>Hoy además</div>}
            {semanales.map(filaVer)}
            <button onClick={abrirCierre} disabled={tareas.length === 0} style={{ ...btnDark, fontSize: 17, padding: 16, marginTop: 10 }}>Cerrar turno</button>
          </div>
        ) : modo === "cerrar" ? (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, gap: 10 }}>
              <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>{apoyos.length ? "Marca cada tarea: hecha, al apoyo, a medias, no procedía o no hecha." : "Marca cada tarea: hecha, a medias, no procedía o no hecha."}</div>
              <div style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: completo ? C.grn : C.mutL, whiteSpace: "nowrap" }}>{revisadas} / {tareas.length}</div>
            </div>
            {bloqueAvisos()}
            {medias.length > 0 && <div style={{ ...grpLbl, color: AMBAR }}>Vienen a medias del turno anterior</div>}
            {medias.map(tarjetaTarea)}
            {(semanales.length > 0 || medias.length > 0) && <div style={{ ...grpLbl, marginTop: medias.length ? 18 : 2 }}>Diarias</div>}
            {diarias.map(tarjetaTarea)}
            {semanales.length > 0 && <div style={{ ...grpLbl, marginTop: 18 }}>Hoy además</div>}
            {semanales.map(tarjetaTarea)}

            <div style={{ ...grpLbl, marginTop: 18 }}>Otras tareas que has hecho</div>
            <div style={{ background: "#fff", border: `1px dashed ${C.brd}`, borderRadius: 13, padding: "13px 14px", marginBottom: 9 }}>
              <div style={{ fontFamily: F, fontSize: 13, color: C.mut, lineHeight: 1.45, marginBottom: extras.length ? 10 : 12 }}>¿Has hecho algo que no está en la lista? Apúntalo para que quede registrado.</div>
              {extras.map((x, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, background: "#F3FAF5", border: "1px solid #BFE6CC", borderRadius: 11, padding: "9px 10px 9px 12px", marginBottom: 8 }}>
                  <span style={{ width: 20, height: 20, borderRadius: 6, background: C.grn, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><IcoCheck size={13} color="#fff" sw={3} /></span>
                  <span style={{ flex: 1, minWidth: 0, fontFamily: F, fontSize: 14, color: C.char, overflowWrap: "anywhere" }}>{x}</span>
                  <span style={chipExtra}>Extra</span>
                  <button onClick={() => quitarExtra(i)} aria-label={`Quitar ${x}`} style={{ width: 30, height: 30, flexShrink: 0, border: "none", background: "none", color: C.mut, fontSize: 20, lineHeight: 1, cursor: "pointer" }}>×</button>
                </div>
              )).flatMap((el, i) => [el, <div key={`o${i}`} style={{ margin: "-2px 0 10px" }}><input value={obsExtra[claveExtra(extras[i])] || ""} onChange={e => { const v = e.target.value.slice(0, 200), k = claveExtra(extras[i]); setObsExtra(o => ({ ...o, [k]: v })); }} maxLength={200} placeholder="Observaciones (opcional)" style={{ width: "100%", boxSizing: "border-box", padding: "8px 12px", background: "#FAF8F4", border: `1px solid ${C.brdL}`, borderRadius: 10, fontFamily: F, fontSize: 12.5, color: C.char, outline: "none" }} /></div>])}{/* #224 */}
              <button onClick={abrirHojaExtra} style={{ width: "100%", padding: "10px", borderRadius: 10, cursor: "pointer", fontFamily: F, fontSize: 13.5, fontWeight: 700, border: `1.5px solid ${C.brd}`, background: "#fff", color: C.char }}>+ Añadir tarea hecha</button>
            </div>
            {acoCierre.map((x) => <AcogidaParte key={x.acogida_id} item={x} falta={faltaAco} valor={partes[x.acogida_id]} onChange={(v) => setPartes((p) => ({ ...p, [x.acogida_id]: v }))} />)}{/* #242 */}
            {faltaAco && msg && <div style={{ fontFamily: F, fontSize: 13, color: C.red, margin: "4px 0 0", textAlign: "center" }}>{msg}</div>}
            <button onClick={irACaja} disabled={!completo} style={{ ...btnDark, fontSize: 17, padding: 16, marginTop: 10, opacity: !completo ? 0.5 : 1 }}>{completo ? (sinCaja ? "Cerrar turno" : "Continuar al cierre de caja") : `Revisa todas (faltan ${tareas.length - revisadas})`}</button>
          </div>
        ) : (
          <div>
            <div style={{ fontFamily: F, fontSize: 13, color: C.mut, marginBottom: 16 }}>Indica lo vendido en cada caja: efectivo y tarjeta.</div>
            {cajaCard("Caja 1", "c1e", "c1t")}
            {cajaCard("Caja 2", "c2e", "c2t")}

            <div style={{ marginTop: 6 }}>
              <div style={grpLbl}>Pagos a proveedor en efectivo de este turno</div>
              {provList.length === 0 ? (
                <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "12px 14px" }}>No hay pagos en efectivo a proveedores de este turno.</div>
              ) : (
                <>
                  <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginBottom: 10, lineHeight: 1.4 }}>Marca de qué caja salió el dinero de cada pago en efectivo. Es solo para cuadrar la caja: <b>no cuenta como venta</b>.</div>
                  {provList.map(p => {
                    const sel = selProv[p.id];
                    const cajaBtn = (n) => <button key={n} onClick={() => setProvCaja(p.id, n)} style={{ flex: 1, padding: "9px", borderRadius: 9, cursor: "pointer", fontFamily: F, fontSize: 12.5, fontWeight: 700, border: `1.5px solid ${sel === n ? C.gold : C.brd}`, background: sel === n ? C.gold : "#fff", color: sel === n ? C.goldDark : C.mut }}>Caja {n}</button>;
                    return (
                      <div key={p.id} style={{ background: sel ? "#FBF4E6" : "#fff", border: `1.5px solid ${sel ? C.gold : C.brdL}`, borderRadius: 12, padding: "12px 14px", marginBottom: 8 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                          <span style={{ flex: 1, fontFamily: F, fontSize: 14, fontWeight: 600, color: C.char }}>{p.proveedor}</span>
                          <span style={{ fontFamily: F, fontSize: 14, fontWeight: 700, color: C.char }}>{fmt2(p.importe)}</span>
                        </div>
                        <div style={{ display: "flex", gap: 8 }}>{cajaBtn(1)}{cajaBtn(2)}</div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>

            <div style={{ background: C.char, borderRadius: 15, padding: "15px 18px", marginTop: 16 }}>
              {[["Caja 1", pn(caja.c1e), pn(caja.c1t), sub1], ["Caja 2", pn(caja.c2e), pn(caja.c2t), sub2]].map(([lab, ef, ta, sub]) => (
                <div key={lab} style={{ marginBottom: 11 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontFamily: F, fontSize: 14, color: "#fff", fontWeight: 600 }}><span>{lab}</span><span>{fmt2(sub)}</span></div>
                  <div style={{ fontFamily: F, fontSize: 11.5, color: "#9a927f", marginTop: 2 }}>Efectivo {fmt2(ef)} · Tarjeta {fmt2(ta)}</div>
                </div>
              ))}
              <div style={{ borderTop: "1px solid #4A443B", margin: "6px 0 9px" }} />
              <div style={{ display: "flex", justifyContent: "space-between", fontFamily: SF, fontSize: 18, color: C.gold }}><span>Total del día</span><span>{fmt2(totalDia)}</span></div>
              {totalTickets > 0 && <div style={{ fontFamily: F, fontSize: 11.5, color: "#9a927f", marginTop: 8 }}>Pagado a proveedores desde la caja: {fmt2(totalTickets)} · no es venta</div>}
            </div>

            <button onClick={() => setConfirmando(true)} style={{ ...btnDark, fontSize: 17, padding: 16, marginTop: 14 }}>Revisar y cerrar</button>
          </div>
        )}

      {hojaExtra && (() => {
        const q = claveExtra(txtExtra);
        const ya = new Set(extras.map(claveExtra));
        const sug = (sugerencias || []).filter((t) => !ya.has(claveExtra(t)) && (!q || claveExtra(t).includes(q))).slice(0, 5);
        const largo = txtExtra.trim().length;
        return (
          <div onClick={() => setHojaExtra(false)} style={{ position: "fixed", inset: 0, background: "rgba(30,26,20,0.5)", zIndex: 80, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={e => e.stopPropagation()} style={{ background: C.cream, width: "100%", maxWidth: 540, maxHeight: "88vh", overflowY: "auto", borderRadius: "20px 20px 0 0", padding: "18px 18px 24px" }}>
              <div style={{ width: 40, height: 4, background: C.brd, borderRadius: 999, margin: "0 auto 16px" }} />
              <div style={{ fontFamily: SF, fontSize: 20, color: C.char, marginBottom: 14 }}>Añadir tarea hecha</div>
              <label style={{ display: "block", fontFamily: F, fontSize: 12.5, fontWeight: 600, color: C.mut, marginBottom: 6 }} htmlFor="txt-extra">¿Qué has hecho?</label>
              <input id="txt-extra" autoFocus value={txtExtra} maxLength={MAX_EXTRA} onChange={e => setTxtExtra(e.target.value)} onKeyDown={e => { if (e.key === "Enter") anadirExtra(); }} placeholder="Por ejemplo: limpiar la cámara de lácteos" style={{ width: "100%", boxSizing: "border-box", padding: "12px 13px", border: `1.5px solid ${C.brd}`, borderRadius: 11, fontFamily: F, fontSize: 15, color: C.char, outline: "none", background: "#fff" }} />
              <div style={{ fontFamily: F, fontSize: 11, color: largo >= MAX_EXTRA ? C.red : C.mutL, textAlign: "right", marginTop: 4 }}>{largo}/{MAX_EXTRA}</div>
              {sug.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: C.mutL, marginBottom: 8 }}>{q ? "Parecidas" : "Las que más se apuntan"}</div>
                  {sug.map((t) => (
                    <button key={t} onClick={() => setTxtExtra(t)} style={{ display: "block", width: "100%", textAlign: "left", background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 10, padding: "10px 12px", marginBottom: 7, cursor: "pointer", fontFamily: F, fontSize: 13.5, color: C.char }}>{t}</button>
                  ))}
                </div>
              )}
              <button onClick={anadirExtra} disabled={!largo} style={{ ...btnDark, fontSize: 16, padding: 15, marginTop: 12, opacity: largo ? 1 : 0.5 }}>Añadir</button>
              <button onClick={() => setHojaExtra(false)} style={{ width: "100%", marginTop: 10, background: "none", border: "none", color: C.mut, fontFamily: F, fontSize: 14, fontWeight: 600, cursor: "pointer" }}>Cancelar</button>
            </div>
          </div>
        );
      })()}

      {confirmando && (
        <div onClick={() => setConfirmando(false)} style={{ position: "fixed", inset: 0, background: "rgba(30,26,20,0.5)", zIndex: 80, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div onClick={e => e.stopPropagation()} style={{ background: C.cream, width: "100%", maxWidth: 540, maxHeight: "88vh", overflowY: "auto", borderRadius: "20px 20px 0 0", padding: "18px 18px 24px" }}>
            <div style={{ width: 40, height: 4, background: C.brd, borderRadius: 999, margin: "0 auto 16px" }} />
            <div style={{ fontFamily: SF, fontSize: 20, color: C.char }}>Confirmar cierre</div>
            <div style={{ fontFamily: F, fontSize: 13, color: C.mut, marginTop: 3, marginBottom: 16, textTransform: "capitalize" }}>Turno de {turno} · {fechaLarga}</div>

            <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
              <div style={{ flex: 1, background: "#E7F3EC", borderRadius: 12, padding: "12px 14px", textAlign: "center" }}>
                <div style={{ fontFamily: SF, fontSize: 26, color: "#1E7A46", lineHeight: 1 }}>{hechasN}</div>
                <div style={{ fontFamily: F, fontSize: 12, fontWeight: 600, color: "#1E7A46", marginTop: 4 }}>hechas</div>
              </div>
              <div style={{ flex: 1, background: noHechasList.length ? "#FBEAE7" : "#F0EADF", borderRadius: 12, padding: "12px 14px", textAlign: "center" }}>
                <div style={{ fontFamily: SF, fontSize: 26, color: noHechasList.length ? "#B23A2C" : C.mut, lineHeight: 1 }}>{noHechasList.length}</div>
                <div style={{ fontFamily: F, fontSize: 12, fontWeight: 600, color: noHechasList.length ? "#B23A2C" : C.mut, marginTop: 4 }}>sin hacer</div>
              </div>
              <div style={{ flex: 1, background: "#F0EADF", borderRadius: 12, padding: "12px 14px", textAlign: "center" }}>
                <div style={{ fontFamily: SF, fontSize: 26, color: C.char, lineHeight: 1 }}>{extras.length}</div>
                <div style={{ fontFamily: F, fontSize: 12, fontWeight: 600, color: C.mut, marginTop: 4 }}>extra</div>
              </div>
            </div>
            {(mediasList.length > 0 || noProcN > 0) && (
              <div style={{ display: "flex", gap: 10, marginTop: -4, marginBottom: 14 }}>
                <div style={{ flex: 1, background: mediasList.length ? "#FDF0D8" : "#F0EADF", borderRadius: 12, padding: "10px 14px", textAlign: "center" }}>
                  <div style={{ fontFamily: SF, fontSize: 22, color: mediasList.length ? AMBAR : C.mut, lineHeight: 1 }}>{mediasList.length}</div>
                  <div style={{ fontFamily: F, fontSize: 12, fontWeight: 600, color: mediasList.length ? AMBAR : C.mut, marginTop: 4 }}>a medias</div>
                </div>
                <div style={{ flex: 1, background: "#F0EADF", borderRadius: 12, padding: "10px 14px", textAlign: "center" }}>
                  <div style={{ fontFamily: SF, fontSize: 22, color: C.mut, lineHeight: 1 }}>{noProcN}</div>
                  <div style={{ fontFamily: F, fontSize: 12, fontWeight: 600, color: C.mut, marginTop: 4 }}>no procedía</div>
                </div>
              </div>
            )}

            {extras.length > 0 && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: C.mutL, marginBottom: 8 }}>Tareas extra</div>
                {extras.map((x, i) => (
                  <div key={i} style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 10, padding: "9px 12px", marginBottom: 7, fontFamily: F, fontSize: 13, color: C.char }}>{x}</div>
                ))}
              </div>
            )}

            {caducados.length > 0 && !envioCad && tareas.some(esCaducidades) && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: C.mutL, marginBottom: 8 }}>Productos caducados</div>
                {caducados.map((x, i) => (
                  <div key={i} style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 10, padding: "9px 12px", marginBottom: 7 }}>
                    <div style={{ fontFamily: F, fontSize: 13, color: C.char }}>{x.observacion}</div>
                    <div style={{ fontFamily: F, fontSize: 12, color: x.con_pegatina ? C.grn : "#B23A2C", marginTop: 2 }}>{x.con_pegatina ? "Llevaba pegatina" : "Sin pegatina"}</div>
                  </div>
                ))}
              </div>
            )}

            {mediasList.length > 0 && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: C.mutL, marginBottom: 8 }}>A medias · pasan al turno siguiente</div>
                {mediasList.map((x, i) => (
                  <div key={i} style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 10, padding: "9px 12px", marginBottom: 7 }}>
                    <div style={{ fontFamily: F, fontSize: 13, color: C.char }}>{x.texto}</div>
                    <div style={{ fontFamily: F, fontSize: 12, color: AMBAR, marginTop: 2 }}>Queda: {x.nota}</div>
                  </div>
                ))}
              </div>
            )}

            {noHechasList.length > 0 && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: C.mutL, marginBottom: 8 }}>Tareas sin hacer</div>
                {noHechasList.map((x, i) => (
                  <div key={i} style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 10, padding: "9px 12px", marginBottom: 7 }}>
                    <div style={{ fontFamily: F, fontSize: 13, color: C.char }}>{x.texto}</div>
                    <div style={{ fontFamily: F, fontSize: 12, color: "#B23A2C", marginTop: 2 }}>{x.nota}</div>
                  </div>
                ))}
              </div>
            )}

            {sinCaja ? (
              <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 10, padding: "10px 12px", marginBottom: 16, lineHeight: 1.45 }}>El cierre de caja se hace en Epos, como siempre: aquí ya no hace falta apuntar el efectivo ni la tarjeta.</div>
            ) : (
            <div style={{ background: C.char, borderRadius: 12, padding: "12px 16px", marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontFamily: F, fontSize: 13, color: "#fff", fontWeight: 600 }}>Total del día (ventas)</span>
                <span style={{ fontFamily: SF, fontSize: 18, color: C.gold }}>{fmt2(totalDia)}</span>
              </div>
              {totalTickets > 0 && <div style={{ fontFamily: F, fontSize: 11.5, color: "#9a927f", marginTop: 6 }}>Pagado a proveedores desde la caja: {fmt2(totalTickets)} · no es venta</div>}
            </div>
            )}

            <div style={{ fontFamily: F, fontSize: 12, color: "#7A5C1A", background: "#FBF4E6", border: "1px solid #EAD9AE", borderRadius: 10, padding: "10px 12px", marginBottom: 16, lineHeight: 1.45 }}>Una vez cerrado, el registro <b>no se puede modificar</b>. Si después ves algo mal, se corrige por la vía de la incidencia.</div>

            <button onClick={enviar} disabled={saving} style={{ ...btnDark, fontSize: 16, padding: 15, opacity: saving ? 0.5 : 1 }}>{saving ? "Cerrando…" : "Sí, cerrar turno"}</button>
            {pasadasN.length > 0 && <div style={{ fontFamily: F, fontSize: 12.5, color: C.blu, fontWeight: 600, textAlign: "center", marginTop: 10, lineHeight: 1.4 }}>{pasadasN.length} {pasadasN.length === 1 ? "tarea pasa" : "tareas pasan"} a {pasadasA.join(" y ")}. No cuentan como no hechas para ti.</div>}
            <button onClick={() => setConfirmando(false)} style={{ width: "100%", marginTop: 10, background: "none", border: "none", color: C.mut, fontFamily: F, fontSize: 14, fontWeight: 600, cursor: "pointer" }}>Revisar</button>
          </div>
        </div>
      )}
    </div>
  );
}
