// Personas · Horarios: cuadrante semanal con la cobertura integrada.
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { TURNOS, TURNO_OPCIONES, horasTurno, NOTA_FINDE, NOTA_TURNO, HORAS_FORMACION, HORAS_FORMACION_ANTIGUA, PRECIO_HORA_FORMACION, HORAS_TIENDA, horarioFormacion } from "../../../src/lib/turnos.js";
import { requeridosDe, TURNOS_TRABAJO, REGLA_COBERTURA, mapaA3 } from "../../../src/lib/cobertura.js";
import { Panel, useEquipo, avisar, hoyStr, masDias, lunesDe, fechaCorta, Cargando, Avatar } from "../ui.jsx";
import { BOLSA_ACTIVA, DIAS_ANTELACION, destinoDe, diasHasta } from "../../../src/lib/bolsa.js"; // BOLSA
import "./bolsa.css"; // BOLSA
import { cargarFestivos } from "../../../src/lib/festivos.js"; // FESTIVOS
import { FestivosPanel } from "./Festivos.jsx"; // FESTIVOS

const ABREV = { "Mañana": "M", "Tarde": "T", "Apoyo 1": "A1", "Apoyo 2": "A2", "Apoyo 3": "A3", "Descanso": "D", "Vacaciones": "V", "Baja": "B", "Permiso": "P", "Formación": "F", "Libre (debe)": "LD", "Asuntos propios": "AP" };
// #279: en el panel también se puede marcar «Asuntos propios» a mano (solo plantilla). Se apunta en la tabla de asuntos propios para que cuente.
const OPC_PANEL = [...TURNO_OPCIONES, "Asuntos propios"];
const LIBRES = new Set(["Descanso", "Vacaciones", "Baja", "Permiso", "Formación", "Libre (debe)", "Asuntos propios"]);
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
// #197: «vie 20 nov, 13:00» en hora de España
// #274: mensaje de error de una función de la base de datos
const errTxt = (e) => { const m = String((e && e.message) || ""); const mm = m.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/); try { if (mm) return JSON.parse('"' + mm[1] + '"'); } catch (x) { /* noop */ } return ""; };
const fechaHora = (ts) => (ts ? new Date(ts).toLocaleString("es-ES", { timeZone: "Europe/Madrid", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "–");

function huecosDe(filas, req = requeridosDe) {
  const porDia = {};
  filas.forEach((h) => { (porDia[h.fecha] ||= []).push(h.turno); });
  const out = {};
  Object.entries(porDia).forEach(([f, ts]) => { const faltan = req(f).filter((t) => !ts.includes(t)); if (faltan.length) out[f] = faltan; });
  return out;
}

export function Horarios({ extra }) {
  const hoy = hoyStr();
  // #112: desde Equipo se llega con "AAAA-MM-DD:<id de la persona>": abre esa semana y el turno de ese día
  const [fechaIn, uidIn] = String(extra || "").split(":");
  const fechaOk = /^\d{4}-\d{2}-\d{2}$/.test(fechaIn || "") ? fechaIn : null;
  const [lunes, setLunes] = useState(lunesDe(fechaOk || hoy));
  const { equipo } = useEquipo();
  const [mapa, setMapa] = useState(null);
  const [prox, setProx] = useState(null); // horarios 60 días para la cobertura
  const [celda, setCelda] = useState(null); // {persona, fecha}
  const [hueco, setHueco] = useState(null); // {fecha, turno}
  const [bolsa, setBolsa] = useState({}); // BOLSA: "fecha|turno" → oferta abierta (próximos 60 días)
  const [festivos, setFestivos] = useState({}); // FESTIVOS: fecha → { nombre, ambito }
  const [verFestivos, setVerFestivos] = useState(false);
  const [horasFor, setHorasFor] = useState({}); // #138: horas de cada formación de la semana ("uid|fecha" → horas)
  const [horFor, setHorFor] = useState({}); // #217: horario de cada formación ("uid|fecha" → {ini, fin} en "HH:MM")
  const [formando, setFormando] = useState(null); // #138/#217: {ini, fin, horas} mientras se elige el horario de una formación
  const [deb, setDeb] = useState({ nomina: [], saldos: {}, marcas: [] }); // #197: días que debe cada persona de nómina
  const [sacando, setSacando] = useState(false);
  const [refz, setRefz] = useState({}); // #271: refuerzos cogidos de la semana ("uid|fecha" → [{ini, fin}])
  const [refSel, setRefSel] = useState(null); // #274: refuerzo pulsado en una celda ({ ref, persona })
  const [a3Cerrados, setA3Cerrados] = useState({}); // #277: A3 extra que nadie cogió (fecha → oferta cerrada)
  const [a3, setA3] = useState(null); // #302: { desde, hasta, dias: fecha → { obligatorio, quitado, quitado_por, quitado_en, a_quien } }

  const dias = useMemo(() => Array.from({ length: 7 }, (_, i) => masDias(lunes, i)), [lunes]);
  const abierto = useRef(false);
  useEffect(() => {
    if (abierto.current || !fechaOk || !uidIn || !equipo || !mapa) return;
    const p = equipo.find((u) => u.id === uidIn);
    abierto.current = true;
    if (p) setCelda({ persona: p, fecha: fechaOk });
  }, [fechaOk, uidIn, equipo, mapa]);

  const cargarSemana = useCallback(async () => {
    const r = await sb.select("horarios", `select=usuario_id,fecha,turno,horas_formacion,formacion_inicio,formacion_fin&fecha=gte.${lunes}&fecha=lte.${masDias(lunes, 6)}`);
    const m = {}, hf = {}, hh = {};
    r.forEach((h) => {
      const k = `${h.usuario_id}|${h.fecha}`; m[k] = h.turno;
      if (h.turno === "Formación") { hf[k] = Number(h.horas_formacion ?? HORAS_FORMACION_ANTIGUA); if (h.formacion_inicio && h.formacion_fin) hh[k] = { ini: h.formacion_inicio.slice(0, 5), fin: h.formacion_fin.slice(0, 5) }; }
    });
    setMapa(m); setHorasFor(hf); setHorFor(hh);
    sb.rpc("refuerzo_horarios", { p_desde: lunes, p_hasta: masDias(lunes, 6) }).then((l) => {
      const rz = {}; (Array.isArray(l) ? l : []).forEach((x) => { const k = `${x.usuario_id}|${x.fecha}`; (rz[k] = rz[k] || []).push(x); }); setRefz(rz);
    }).catch(() => setRefz({}));
  }, [lunes]);
  const cargarProx = useCallback(async () => {
    const r = await sb.select("horarios", `select=usuario_id,fecha,turno&fecha=gte.${hoy}&fecha=lte.${masDias(hoy, 60)}`);
    setProx(r);
  }, [hoy]);
  useEffect(() => { setMapa(null); cargarSemana().catch(() => setMapa({})); }, [cargarSemana]);
  useEffect(() => { cargarProx().catch(() => setProx([])); }, [cargarProx]);
  // #197: quién cobra nómina, cuántos días debe y qué días están marcados («Libre (debe)» / «Devolución»)
  const cargarDeb = useCallback(async () => {
    const r = await sb.rpc("dias_debidos_resumen", { p_desde: lunes, p_hasta: masDias(lunes, 6) });
    setDeb(r && typeof r === "object" ? { nomina: r.nomina || [], saldos: r.saldos || {}, marcas: r.marcas || [] } : { nomina: [], saldos: {}, marcas: [] });
  }, [lunes]);
  useEffect(() => { cargarDeb().catch(() => {}); }, [cargarDeb]);
  const devol = useMemo(() => { const m = {}; deb.marcas.forEach((x) => { if (x.tipo === "devolucion") m[`${x.usuario_id}|${x.fecha}`] = true; }); return m; }, [deb]);
  const cargarFest = useCallback(() => cargarFestivos(lunes, masDias(lunes, 6)).then(setFestivos).catch(() => setFestivos({})), [lunes]);
  useEffect(() => { cargarFest(); }, [cargarFest]);
  // BOLSA: turnos abiertos en la bolsa (huecos publicados y descansos compensatorios pendientes)
  const cargarBolsa = useCallback(async () => {
    if (!BOLSA_ACTIVA) return;
    const r = await sb.select("bolsa_turnos", `select=id,fecha,turno,origen,descanso_de,publicado_en,sin_quitar,limite_en,extra&estado=eq.abierto&fecha=gte.${hoy}&fecha=lte.${masDias(hoy, 60)}`);
    setBolsa(Object.fromEntries(r.map((b) => [`${b.fecha}|${b.turno}`, b])));
  }, [hoy]);
  useEffect(() => { cargarBolsa().catch(() => setBolsa({})); }, [cargarBolsa]);
  // #277: A3 extra cuya oferta se cerró sin que nadie lo cogiera (se ve «A3 sin cubrir»)
  const cargarA3Cerrados = useCallback(async () => {
    if (!BOLSA_ACTIVA) return;
    const r = await sb.select("bolsa_turnos", `select=id,fecha,turno,limite_en&extra=is.true&estado=eq.retirado&cerrado_motivo=eq.nadie_lo_cogio&fecha=gte.${lunes}&fecha=lte.${masDias(lunes, 6)}`);
    setA3Cerrados(Object.fromEntries((r || []).map((b) => [b.fecha, b])));
  }, [lunes]);
  useEffect(() => { cargarA3Cerrados().catch(() => setA3Cerrados({})); }, [cargarA3Cerrados]);
  // #302: qué días tienen A3 obligatorio (domingos y festivos de la lista) y en cuáles lo ha quitado dirección
  const cargarA3 = useCallback(async () => {
    const fin = masDias(lunes, 6), fin60 = masDias(hoy, 60);
    const desde = lunes < hoy ? lunes : hoy, hasta = fin > fin60 ? fin : fin60;
    const r = await sb.rpc("a3_dias", { p_desde: desde, p_hasta: hasta });
    setA3({ desde, hasta, dias: mapaA3(r) });
  }, [lunes, hoy]);
  useEffect(() => { cargarA3().catch(() => setA3(null)); }, [cargarA3]);
  const reqDe = useCallback((f) => requeridosDe(f, a3 && f >= a3.desde && f <= a3.hasta ? a3.dias : null), [a3]);
  const a3Oblig = (f) => (a3 && f >= a3.desde && f <= a3.hasta ? !!a3.dias[f]?.obligatorio : requeridosDe(f).includes("Apoyo 3"));
  const a3Quitado = (f) => (a3 && a3.dias[f]?.quitado ? a3.dias[f] : null);
  const pendiente = useMemo(() => { const m = {}; Object.values(bolsa).forEach((b) => { if (b.origen === "descanso_comp" && b.descanso_de && !b.sin_quitar) m[`${b.descanso_de}|${b.fecha}`] = true; }); return m; }, [bolsa]);
  // #197: turnos sacados a la bolsa sin quitar a la titular ("uid|fecha" → oferta)
  const sinQuitar = useMemo(() => { const m = {}; Object.values(bolsa).forEach((b) => { if (b.sin_quitar && b.descanso_de) m[`${b.descanso_de}|${b.fecha}`] = b; }); return m; }, [bolsa]);

  const trab = useMemo(() => (equipo || []).filter((u) => u.rol === "trabajadora" && u.activo), [equipo]);
  const grupos = useMemo(() => {
    const fijos = trab.filter((u) => !u.eventual);
    const tipo = (u) => u.tipo_turno || u.jornada || "";
    const ev = trab.filter((u) => u.eventual && dias.some((f) => mapa && mapa[`${u.id}|${f}`]));
    return [
      { id: "principal", label: "Principales", personas: fijos.filter((u) => tipo(u) === "principal") },
      { id: "apoyo", label: "Apoyos", personas: fijos.filter((u) => tipo(u) === "apoyo") },
      { id: "otros", label: "Equipo", personas: fijos.filter((u) => !["principal", "apoyo"].includes(tipo(u))) },
      { id: "eventual", label: "Eventuales esta semana", personas: ev },
    ].filter((g) => g.personas.length);
  }, [trab, dias, mapa]);

  const huecosSemana = useMemo(() => {
    if (!mapa) return {};
    const filas = Object.entries(mapa).map(([k, turno]) => ({ fecha: k.split("|")[1], turno }));
    return huecosDe(filas, reqDe);
  }, [mapa, reqDe]);
  const huecosProx = useMemo(() => {
    if (!prox) return [];
    const h = huecosDe(prox, reqDe);
    return Object.keys(h).sort().flatMap((f) => h[f].map((t) => ({ fecha: f, turno: t })));
  }, [prox, reqDe]);

  // #279: marcar «Asuntos propios» desde la casilla: lo apunta la base de datos (cuenta en los días del año, avisa y mueve los huecos)
  const ponerAP = async (uid, fecha) => {
    const k = `${uid}|${fecha}`;
    if (mapa[k] === "Asuntos propios") return;
    try {
      const r = await sb.rpc("ap_admin_anadir", { p_uid: uid, p_fecha: fecha, p_nota: "Marcado en Horarios" });
      if (r && r.ok === false) { avisar(r.motivo || "No se ha podido marcar", "mal"); return; }
      setMapa((m) => ({ ...m, [k]: "Asuntos propios" }));
      avisar("Asuntos propios apuntados: cuenta en sus días del año");
      cargarProx();
      if (BOLSA_ACTIVA) setTimeout(() => cargarBolsa().catch(() => {}), 400);
    } catch (e) { avisar("No se ha podido marcar asuntos propios", "mal"); cargarSemana(); }
  };

  const guardar = async (uid, fecha, turno, horas, hor) => {
    const k = `${uid}|${fecha}`;
    const esF = turno === "Formación";
    if (mapa[k] === "Asuntos propios" && turno !== "Asuntos propios") { // #279: deja de contar como día de asuntos propios
      try { const r = await sb.rpc("ap_admin_quitar_dia", { p_uid: uid, p_fecha: fecha }); if (r && r.ok === false) throw new Error(r.motivo); }
      catch (e) { avisar("No se ha podido quitar el día de asuntos propios", "mal"); return; }
    }
    setMapa((m) => { const n = { ...m }; if (turno) n[k] = turno; else delete n[k]; return n; });
    setHorasFor((m) => { const n = { ...m }; if (esF) n[k] = horas; else delete n[k]; return n; });
    setHorFor((m) => { const n = { ...m }; if (esF && hor) n[k] = hor; else delete n[k]; return n; }); // #217
    try {
      if (turno) await sb.upsert("horarios", { usuario_id: uid, fecha, turno, horas_formacion: esF ? horas : null, formacion_inicio: esF && hor ? hor.ini : null, formacion_fin: esF && hor ? hor.fin : null }, "usuario_id,fecha");
      else await sb.delete("horarios", `usuario_id=eq.${uid}&fecha=eq.${fecha}`);
      cargarProx();
      if (BOLSA_ACTIVA) setTimeout(() => cargarBolsa().catch(() => {}), 400); // si cubría un turno de la bolsa, la base de datos lo retira sola
    } catch (e) { avisar("No se ha podido guardar el turno", "mal"); cargarSemana(); }
  };

  // BOLSA: publicar un hueco o retirarlo
  const publicar = async (fecha, turno) => {
    try {
      const r = await sb.insert("bolsa_turnos", { fecha, turno });
      const b = Array.isArray(r) ? r[0] : r;
      setBolsa((m) => ({ ...m, [`${fecha}|${turno}`]: b || { fecha, turno, origen: "hueco" } }));
      avisar(destinoDe(turno) === "plantilla" ? "Publicado para la plantilla: sale en el resumen de mañana" : "Publicado para las eventuales: sale en el resumen de mañana");
      cargarBolsa().catch(() => {});
    } catch (e) { avisar(/409|23505/.test(String(e.message)) ? "Ya estaba en la bolsa" : "No se ha podido publicar", "mal"); cargarBolsa().catch(() => {}); }
  };
  const retirar = async (fecha, turno) => {
    const b = bolsa[`${fecha}|${turno}`]; if (!b?.id) return;
    if (!window.confirm(`¿Retirar de la bolsa el ${turno} del ${fechaCorta(fecha)}?`)) return;
    try {
      await sb.update("bolsa_turnos", `id=eq.${b.id}`, { estado: "retirado", cerrado_motivo: "retirado_por_direccion" });
      setBolsa((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== `${fecha}|${turno}`)));
      avisar("Retirado de la bolsa");
    } catch (e) { avisar("No se ha podido retirar", "mal"); }
  };
  // #197: sacar a la bolsa sin quitar a la titular, y marcar «Devolución»
  const MOT_SQ = { no_trabaja: "Ese día no tiene un turno de trabajo", eventual: "Las eventuales no pueden sacar su turno así", empezado: "El turno ya ha empezado (hay fichaje o cierre)", sin_tiempo: "Ya no da tiempo: la oferta se cerraría antes de poder avisarla", ya_en_bolsa: "Ese turno ya está en la bolsa", solo_direccion: "Solo dirección puede hacerlo" };
  const sacarSinQuitar = async (uid, fecha) => {
    setSacando(true);
    try {
      const r = await sb.rpc("bolsa_sacar_sin_quitar", { p_uid: uid, p_fecha: fecha });
      if (r?.ok) { avisar(`En la bolsa. Sigue apuntada hasta que alguien lo coja (se cierra ${fechaHora(r.limite)})`); await cargarBolsa(); setCelda(null); }
      else avisar(MOT_SQ[r?.motivo] || "No se ha podido sacar a la bolsa", "mal");
    } catch (e) { avisar("No se ha podido sacar a la bolsa", "mal"); }
    setSacando(false);
  };
  const retirarSinQuitar = async (b) => {
    if (!b?.id || !window.confirm(`¿Retirar de la bolsa el ${b.turno} del ${fechaCorta(b.fecha)}? Sigue con su turno.`)) return;
    try {
      await sb.update("bolsa_turnos", `id=eq.${b.id}`, { estado: "retirado", cerrado_motivo: "retirado_por_direccion" });
      avisar("Retirado de la bolsa: sigue con su turno"); await cargarBolsa(); setCelda(null);
    } catch (e) { avisar("No se ha podido retirar", "mal"); }
  };
  const marcarDevolucion = async (uid, fecha, marcar) => {
    try {
      const r = await sb.rpc("dias_debidos_devolucion", { p_uid: uid, p_fecha: fecha, p_marcar: marcar });
      if (r?.ok) { avisar(marcar ? `Marcado como «Devolución». Días que debe: ${r.saldo}` : `Quitada la «Devolución». Días que debe: ${r.saldo}`); await cargarDeb(); }
      else avisar(r?.motivo === "no_debe" ? "No debe ningún día" : r?.motivo === "no_trabaja" ? "Ese día no tiene un turno de trabajo" : "No se ha podido guardar", "mal");
    } catch (e) { avisar("No se ha podido guardar", "mal"); }
  };
  // #277: sacar un Apoyo 3 de más a la bolsa (días en que el A3 no es obligatorio y nadie lo tiene)
  const sacarA3 = async (fecha) => {
    if (!window.confirm(`¿Sacar un Apoyo 3 (${horasTurno("Apoyo 3", fecha)}) a la bolsa el ${fechaCorta(fecha)}?\n\nLo verán las principales y apoyos que libran ese día y las eventuales. Se puede coger hasta 2 horas antes de empezar; si nadie lo coge, se cierra y te avisamos.`)) return;
    try {
      await sb.insert("bolsa_turnos", { fecha, turno: "Apoyo 3", extra: true });
      avisar("A3 en la bolsa: se avisa a quien pueda cogerlo en el próximo aviso de la bolsa (cada hora)");
      await cargarBolsa();
    } catch (e) {
      const m = String(e.message || "");
      avisar(/409|23505|duplicate/.test(m) ? "Ese A3 ya estaba en la bolsa" : /da tiempo/.test(m) ? "Ya no da tiempo: se cierra 2 horas antes de empezar" : /ya hay alguien/.test(m) ? "Ese día ya hay alguien con A3" : /obligatorio/.test(m) ? "Ese día (domingo o festivo) el A3 ya es obligatorio: publícalo desde «Falta A3»" : "No se ha podido sacar a la bolsa", "mal");
      cargarBolsa().catch(() => {});
    }
  };
  const a3Hoy = (f) => Object.entries(mapa || {}).some(([k, t]) => t === "Apoyo 3" && k.endsWith(`|${f}`));
  // #302: quitar el A3 obligatorio de un día (domingo o festivo) y volver a ponerlo
  const MOT_A3 = { pasado: "Solo se puede quitar de hoy en adelante", no_obligatorio: "Ese día el A3 no es obligatorio", ya_quitado: "Ese día ya tenía el A3 quitado" };
  const quitarA3 = async (fecha) => {
    const quienes = trab.filter((u) => mapa && mapa[`${u.id}|${fecha}`] === "Apoyo 3");
    const enB = bolsa[`${fecha}|Apoyo 3`];
    const det = quienes.length
      ? `\n\nSe le quita el turno a ${quienes.map((u) => `${u.nombre} (queda ${u.eventual ? "sin turno" : "en Descanso"})`).join(" y ")}: deja de contar en sus días, horas y pagos, y le llega el aviso «Dirección ha quitado el Apoyo 3 del ${fechaCorta(fecha)}. Ese día ya no trabajas.»`
      : enB ? "\n\nSe retira de la bolsa. Nadie recibe aviso." : "";
    if (!window.confirm(`Ese día (${fechaCorta(fecha)}) no habrá A3. ¿Quitarlo?${det}`)) return false;
    try {
      const r = await sb.rpc("a3_quitar", { p_fecha: fecha });
      if (!r?.ok) { avisar(MOT_A3[r?.motivo] || "No se ha podido quitar el A3", "mal"); return false; }
      avisar((r.a_quien || []).length ? `A3 quitado. Avisada: ${r.a_quien.map((x) => x.nombre).join(", ")}` : r.retirado_bolsa ? "A3 quitado y retirado de la bolsa" : "A3 quitado");
      await Promise.all([cargarA3(), cargarSemana(), cargarProx(), BOLSA_ACTIVA ? cargarBolsa() : null].map((p) => p && p.catch(() => {})));
      return true;
    } catch (e) { avisar(errTxt(e) || "No se ha podido quitar el A3", "mal"); return false; }
  };
  const volverA3 = async (fecha) => {
    const q = a3Quitado(fecha);
    const quien = q && (q.a_quien || []).length ? `\n\nNo se le devuelve el turno a ${q.a_quien.map((x) => x.nombre).join(" ni a ")}: si hace falta, publícalo otra vez en la bolsa.` : "";
    if (!window.confirm(`¿Volver a poner A3 el ${fechaCorta(fecha)}? El día vuelve a necesitar A3 y cuenta otra vez en la cobertura.${quien}`)) return;
    try {
      const r = await sb.rpc("a3_volver", { p_fecha: fecha });
      if (!r?.ok) { avisar("Ese día no tenía el A3 quitado", "mal"); }
      else avisar("A3 vuelto a poner: ahora sale como hueco");
      await Promise.all([cargarA3(), cargarProx()].map((p) => p.catch(() => {})));
    } catch (e) { avisar(errTxt(e) || "No se ha podido volver a poner", "mal"); }
  };
  // #302: en la fila Cobertura, días con A3 obligatorio: «A3 quitado» (gris) o, si ya lo tiene alguien, «Quitar A3»
  const a3Cob = (f) => {
    const q = a3Quitado(f);
    if (q) return <button className="a3-quitado" onClick={() => volverA3(f)} title={`A3 quitado${q.quitado_por ? ` por ${q.quitado_por}` : ""}${q.quitado_en ? ` el ${fechaHora(q.quitado_en)}` : ""}${(q.a_quien || []).length ? ` · se le quitó a ${q.a_quien.map((x) => x.nombre).join(", ")}` : ""}. Pulsa para volver a ponerlo.`}>A3 quitado</button>;
    if (a3Oblig(f) && f >= hoy && a3Hoy(f)) return <button className="mas-a3" onClick={() => quitarA3(f)} title="Ese día no habrá A3: se le quita el turno a quien lo tiene">Quitar A3</button>;
    return null;
  };
  const extraA3 = (f) => {
    if (!BOLSA_ACTIVA || a3Oblig(f) || a3Quitado(f) || a3Hoy(f)) return null;
    const b = bolsa[`${f}|Apoyo 3`];
    if (b) return <button className="en-bolsa" onClick={() => setHueco({ fecha: f, turno: "Apoyo 3", extra: !!b.extra })} title="A3 en la bolsa: asignar a mano o retirar">A3 · En la bolsa</button>;
    if (a3Cerrados[f]) return <button className="falta" onClick={() => setHueco({ fecha: f, turno: "Apoyo 3", extra: true, cerrado: true })} title="Nadie lo cogió: pónselo a alguien a mano">A3 sin cubrir</button>;
    if (f < hoy || new Date(`${f}T15:00:00`) <= new Date()) return null;
    return <button className="mas-a3" onClick={() => sacarA3(f)} title="Sacar un Apoyo 3 de más a la bolsa">+ Sacar A3 a la bolsa</button>;
  };
  const tocaPublicar = (fecha, turno) => BOLSA_ACTIVA && !bolsa[`${fecha}|${turno}`] && diasHasta(fecha) <= DIAS_ANTELACION;

  if (!equipo || !mapa) return <Cargando />;
  const turnosDia = (f) => trab.filter((u) => mapa[`${u.id}|${f}`] && !LIBRES.has(mapa[`${u.id}|${f}`])).length;
  const hayPend = BOLSA_ACTIVA && dias.some((f) => trab.some((u) => pendiente[`${u.id}|${f}`])); // BOLSA
  const haySq = BOLSA_ACTIVA && dias.some((f) => trab.some((u) => sinQuitar[`${u.id}|${f}`])); // #197

  return (
    <>
      <div className="card horarios">
        <div className="head">
          <div>
            <h2>Semana del {fechaCorta(lunes)}</h2>
            <p className="sub">Pulsa una casilla para poner o cambiar el turno.{BOLSA_ACTIVA ? " En la fila Cobertura, pulsa un hueco para asignarlo o publicarlo en la bolsa, o «+ Sacar A3 a la bolsa» para pedir un Apoyo 3 de más ese día." : ""}</p>
          </div>
          <div className="nav-sem">
            <button className="btn-l" onClick={() => setLunes(masDias(lunes, -7))} aria-label="Semana anterior">‹</button>
            {lunes !== lunesDe(hoy) && <button className="btn-l" onClick={() => setLunes(lunesDe(hoy))}>Esta semana</button>}
            <button className="btn-l" onClick={() => setLunes(masDias(lunes, 7))} aria-label="Semana siguiente">›</button>
            <button className="btn-l" onClick={() => setVerFestivos(true)}>Festivos</button>
          </div>
        </div>
        {hayPend && <p className="b-leyenda-pend"><b>Borde discontinuo dorado</b><span>= descanso compensatorio pendiente. Esa persona libra en cuanto alguien coja su turno en la bolsa; hasta entonces sigue apuntada.</span></p>}
        {haySq && <p className="b-leyenda-sq"><b>En bolsa</b><span>= turno sacado a la bolsa sin quitarla. Si alguien lo coge, se le quita; si no, lo trabaja ella.</span></p>}
        <div className="tabla-scroll">
          <table className="cuadrante">
            <thead>
              <tr>
                <th />
                {dias.map((f, i) => (
                  <th key={f} className={`${f === hoy ? "hoy" : ""}${festivos[f] ? " festivo" : ""}`} title={festivos[f] ? `Festivo: ${festivos[f].nombre}` : undefined}>
                    <span className="d">{DIAS[i]}</span><span className="n">{Number(f.slice(8))}</span>
                    {festivos[f] && <span className="fest">Festivo</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grupos.map((g) => (
                <GrupoFilas key={g.id} g={g} dias={dias} mapa={mapa} hoy={hoy} onCelda={setCelda} pendiente={pendiente} horasFor={horasFor} horFor={horFor} sinQuitar={sinQuitar} devol={devol} refz={refz} onRef={(ref, persona) => setRefSel({ ref, persona })} />
              ))}
              <tr className="cobertura">
                <th>Cobertura</th>
                {dias.map((f) => {
                  const falta = huecosSemana[f];
                  return (
                    <td key={f} className={f === hoy ? "hoy" : ""}>
                      {falta ? falta.map((t) => bolsa[`${f}|${t}`]
                        ? <button key={t} className="en-bolsa" onClick={() => setHueco({ fecha: f, turno: t })} title="Publicado en la bolsa: asignar a mano o retirar">En bolsa · {ABREV[t]}</button>
                        : <button key={t} className={`falta${tocaPublicar(f, t) ? " publicar" : ""}`} onClick={() => setHueco({ fecha: f, turno: t })} title={tocaPublicar(f, t) ? "Toca publicarlo en la bolsa" : "Asignar a alguien"}>Falta {ABREV[t]}</button>)
                        : <span className="ok" title={`${turnosDia(f)} personas trabajando`}>✓ {turnosDia(f)}</span>}
                      {a3Cob(f)}
                      {extraA3(f)}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
        <ul className="leyenda-turnos">
          {OPC_PANEL.map((t) => <li key={t}><span className="tchip" style={{ background: TURNOS[t].bg, color: TURNOS[t].fg }}>{ABREV[t]}</span>{t}{TURNOS[t].horas && <small> {TURNOS[t].horas}{NOTA_TURNO[t] ? ` ${NOTA_TURNO[t]}` : ""}</small>}</li>)}
          <li><small>{NOTA_FINDE}</small></li>
          {dias.some((f) => festivos[f]) && <li><span className="tchip fest-t">F</span><small>{dias.filter((f) => festivos[f]).map((f) => `${festivos[f].nombre} (${Number(f.slice(8))})`).join(" · ")}: plus festivo para quien trabaje</small></li>}
        </ul>
      </div>

      <div className="grid">
        <div className="card c12">
          <h2>Turnos sin cubrir · próximos 60 días</h2>
          <p className="sub">Días con algún turno imprescindible sin nadie asignado ({REGLA_COBERTURA}).{BOLSA_ACTIVA ? ` Los que faltan ${DIAS_ANTELACION} días o menos y no están en la bolsa, toca publicarlos.` : ""}</p>
          {!prox ? <p className="empty">Cargando…</p> : huecosProx.length === 0 ? <p className="empty">Todo cubierto ✓</p> : (
            <ul className="huecos">
              {huecosProx.map((h) => (
                <li key={h.fecha + h.turno}>
                  <span className="f">{fechaCorta(h.fecha)}{BOLSA_ACTIVA && (bolsa[`${h.fecha}|${h.turno}`] ? <small className="en-b">En la bolsa</small> : tocaPublicar(h.fecha, h.turno) && <small className="en-b toca">Toca publicar</small>)}</span>
                  <span className="tchip" style={{ background: TURNOS[h.turno].bg, color: TURNOS[h.turno].fg }}>{h.turno}</span>
                  <button className="btn-l" onClick={() => setHueco(h)}>{BOLSA_ACTIVA ? "Gestionar" : "Asignar"}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {celda && (
        <Panel titulo={celda.persona.nombre} sub={(() => { const k = `${celda.persona.id}|${celda.fecha}`; if (mapa[k] !== "Formación") return fechaCorta(celda.fecha); const hor = horFor[k]; return `${fechaCorta(celda.fecha)} · Formación${hor ? " " + horarioFormacion(hor.ini, hor.fin) : ""} · ${String(horasFor[k] ?? HORAS_FORMACION_ANTIGUA).replace(".", ",")} h`; })()} onClose={() => { setCelda(null); setFormando(null); }}>
          {pendiente[`${celda.persona.id}|${celda.fecha}`] && <p className="b-leyenda-pend">Este día es su descanso compensatorio pendiente. Si le cambias el turno a mano, la oferta se retira de la bolsa.</p>}
          <div className="opciones-turno">
            {OPC_PANEL.filter((t) => t !== "Asuntos propios" || !celda.persona.eventual).map((t) => {
              const sel = mapa[`${celda.persona.id}|${celda.fecha}`] === t;
              return (
                <button key={t} className={sel ? "sel" : ""} style={{ background: TURNOS[t].bg, color: TURNOS[t].fg }}
                  onClick={() => { if (t === "Formación") { const k = `${celda.persona.id}|${celda.fecha}`; const hor = horFor[k]; setFormando(hor ? { ...hor } : { ini: "", fin: "", horas: horasFor[k], antigua: mapa[k] === "Formación" }); return; } if (t === "Asuntos propios") { ponerAP(celda.persona.id, celda.fecha); setCelda(null); return; } guardar(celda.persona.id, celda.fecha, t); setCelda(null); }}>
                  <b>{t}</b>{TURNOS[t].horas && <small>{horasTurno(t, celda.fecha)}</small>}
                </button>
              );
            })}
          </div>
          {formando && (() => { // #217: hora de inicio y fin; las horas son siempre fin menos inicio
            const aMin = (x) => { const [h, m] = x.split(":").map(Number); return h * 60 + m; };
            const deMin = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
            const { ini, fin } = formando;
            const h = ini && fin ? (aMin(fin) - aMin(ini)) / 60 : (formando.horas ?? HORAS_FORMACION);
            const fallo = !ini ? "Falta la hora de inicio" : !fin ? "Falta la hora de fin" : aMin(fin) <= aMin(ini) ? "La hora de fin tiene que ser después de la de inicio" : aMin(ini) < 420 || aMin(fin) > 1380 ? "Tiene que estar entre las 7:00 y las 23:00" : "";
            const elegirIni = (v) => setFormando((f) => ({ ...f, ini: v, fin: v ? deMin(Math.min(aMin(v) + HORAS_FORMACION * 60, 1380)) : f.fin }));
            const hTxt = String(Math.round(h * 100) / 100).replace(".", ",");
            return (
              <div className="hueco-acc">
                <span><b>Formación</b>: se paga a {PRECIO_HORA_FORMACION} € la hora en el sobre.{formando.antigua && !ini ? ` Está guardada sin horario (${hTxt} h); ponle la hora de inicio y de fin para cambiarla.` : ""}</span>
                <label>Empieza <select value={ini} onChange={(e) => elegirIni(e.target.value)} aria-label="Hora de inicio de la formación">
                  <option value="">–</option>{HORAS_TIENDA.slice(0, -1).map((x) => <option key={x} value={x}>{x.replace(/^0/, "")}</option>)}
                </select></label>
                <label>Termina <select value={fin} onChange={(e) => setFormando((f) => ({ ...f, fin: e.target.value }))} aria-label="Hora de fin de la formación">
                  <option value="">–</option>{HORAS_TIENDA.slice(1).map((x) => <option key={x} value={x}>{x.replace(/^0/, "")}</option>)}
                </select></label>
                {(!fallo || !ini || !fin) && <span><b>{hTxt} h</b> · {(h * PRECIO_HORA_FORMACION).toFixed(2).replace(".", ",")} €</span>}
                {fallo && <small role="alert">{fallo}</small>}
                <button className="btn-p" disabled={!!fallo} title={fallo || undefined} onClick={() => { guardar(celda.persona.id, celda.fecha, "Formación", Math.round(h * 100) / 100, { ini, fin }); setFormando(null); setCelda(null); }}>Guardar formación</button>
              </div>
            );
          })()}
          {BOLSA_ACTIVA && (() => { // #197
            const uid = celda.persona.id, f = celda.fecha, t = mapa[`${uid}|${f}`];
            const sq = sinQuitar[`${uid}|${f}`];
            const esNom = deb.nomina.includes(uid); const saldo = Number(deb.saldos[uid] || 0);
            const trabajo = TURNOS_TRABAJO.includes(t);
            return (
              <>
                {sq ? (
                  <div className="hueco-acc">
                    <span><b>En la bolsa sin quitarla.</b> Si alguien lo coge, se le quita y queda en {esNom ? "«Libre (debe)»" : "«Descanso»"}. Si nadie lo coge, se cierra el {fechaHora(sq.limite_en)} y lo trabaja ella.</span>
                    <button className="btn-l" onClick={() => retirarSinQuitar(sq)}>Retirar de la bolsa</button>
                  </div>
                ) : trabajo && f >= hoy && !bolsa[`${f}|${t}`] && ( // #270: también eventuales
                  <div className="hueco-acc">
                    <span>¿Pide cambiar este turno? Sale a la bolsa y ella sigue apuntada hasta que alguien lo coja. {esNom ? "Cobra nómina: si se lo cogen, debe el día." : celda.persona.eventual ? "Es eventual: si se lo cogen, se le quita y ese día no cuenta en sus horas." : "Cobra por horas: si se lo cogen, ese día no cobra."}</span>
                    <button className="btn-p" disabled={sacando} onClick={() => sacarSinQuitar(uid, f)}>Sacar a la bolsa sin quitarla</button>
                  </div>
                )}
                {esNom && (saldo > 0 || devol[`${uid}|${f}`] || t === "Libre (debe)") && (
                  <div className="hueco-acc">
                    <span>Días que debe: <b>{saldo}</b>{t === "Libre (debe)" ? ". Este día se lo cubrieron desde la bolsa." : ""}</span>
                    {trabajo && (devol[`${uid}|${f}`]
                      ? <button className="btn-l" onClick={() => marcarDevolucion(uid, f, false)}>Quitar «Devolución»</button>
                      : saldo > 0 && <button className="btn-p" onClick={() => marcarDevolucion(uid, f, true)}>Marcar como «Devolución»</button>)}
                  </div>
                )}
              </>
            );
          })()}
          {/* #274: refuerzos de ese día y crear uno directamente (sin pasar por la bolsa) */}
          {(refz[`${celda.persona.id}|${celda.fecha}`] || []).map((x) => (
            <div key={x.id} className="hueco-acc">
              <span><b>Refuerzo {x.ini}–{x.fin}</b> · {String(x.horas).replace(".", ",")} h extra{x.nota ? ` · ${x.nota}` : ""}</span>
              <button className="btn-l" onClick={() => { setRefSel({ ref: x, persona: celda.persona }); setCelda(null); }}>Cambiar o quitar</button>
            </div>
          ))}
          <NuevoRefuerzo persona={celda.persona} fecha={celda.fecha} onHecho={() => { setCelda(null); cargarSemana().catch(() => {}); }} />
          {mapa[`${celda.persona.id}|${celda.fecha}`] && (
            <button className="btn-l quitar" onClick={() => { guardar(celda.persona.id, celda.fecha, null); setCelda(null); }}>Quitar turno</button>
          )}
        </Panel>
      )}

      {hueco && (
        <AsignarHueco hueco={hueco} trab={trab} prox={prox || []} mapa={mapa}
          enBolsa={bolsa[`${hueco.fecha}|${hueco.turno}`]}
          onQuitarA3={hueco.turno === "Apoyo 3" && !hueco.extra && hueco.fecha >= hoy && a3Oblig(hueco.fecha) ? async () => { if (await quitarA3(hueco.fecha)) setHueco(null); } : null}
          onPublicar={async () => { await publicar(hueco.fecha, hueco.turno); setHueco(null); }}
          onRetirar={async () => { await retirar(hueco.fecha, hueco.turno); setHueco(null); }}
          onClose={() => setHueco(null)}
          onAsignar={async (uid) => { await guardar(uid, hueco.fecha, hueco.turno); setHueco(null); avisar("Turno asignado"); if (hueco.extra) cargarA3Cerrados().catch(() => {}); }} />
      )}

      {refSel && <RefuerzoPanel sel={refSel} trab={trab} onTurno={mapa?.[`${refSel.persona.id}|${refSel.ref.fecha}`] ? null : () => { setCelda({ persona: refSel.persona, fecha: refSel.ref.fecha }); setRefSel(null); }} onClose={() => setRefSel(null)} onHecho={() => { setRefSel(null); cargarSemana().catch(() => {}); }} />}

      {verFestivos && <FestivosPanel onClose={() => setVerFestivos(false)} onCambio={cargarFest} />}
    </>
  );
}

const refTxt = (x) => `Refuerzo ${x.ini}–${x.fin}`; // #271 / #274: como un turno más
const aMin = (x) => { const [h, m] = String(x || "").split(":").map(Number); return h * 60 + m; };
const horasRef = (ini, fin) => String(Math.round(((aMin(fin) - aMin(ini)) / 60) * 100) / 100).replace(".", ",");
const falloRef = (ini, fin) => (!ini ? "Falta la hora de inicio" : !fin ? "Falta la hora de fin" : aMin(fin) <= aMin(ini) ? "La hora de fin tiene que ser después de la de inicio" : aMin(ini) < 420 || aMin(fin) > 1380 ? "Tiene que estar entre las 7:00 y las 23:00" : "");
function SelHora({ valor, onChange, opciones, label }) {
  const ops = valor && !opciones.includes(valor) ? [...opciones, valor].sort() : opciones;
  return <select value={valor} onChange={(e) => onChange(e.target.value)} aria-label={label}><option value="">–</option>{ops.map((x) => <option key={x} value={x}>{x.replace(/^0/, "")}</option>)}</select>;
}

// #274: crear un refuerzo para esta persona y este día, sin publicarlo en la bolsa
function NuevoRefuerzo({ persona, fecha, onHecho }) {
  const [abierto, setAbierto] = useState(false);
  const [ini, setIni] = useState("");
  const [fin, setFin] = useState("");
  const [nota, setNota] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!abierto) return (
    <div className="hueco-acc">
      <span>¿Necesitas que refuerce este día? Se le pone directamente, sin pasar por la bolsa, y se le pagan las horas como extra.</span>
      <button className="btn-l" onClick={() => setAbierto(true)}>Añadir refuerzo</button>
    </div>
  );
  const fallo = falloRef(ini, fin);
  const crear = async () => {
    setBusy(true); setErr("");
    try {
      await sb.rpc("refuerzo_dir_crear", { p_uid: persona.id, p_fecha: fecha, p_ini: ini, p_fin: fin, p_nota: nota.trim() || null });
      avisar(`Refuerzo ${ini}–${fin} puesto a ${persona.nombre}. Se le avisa.`); onHecho();
    } catch (e) { setErr(errTxt(e) || "No se ha podido crear el refuerzo"); }
    setBusy(false);
  };
  return (
    <div className="hueco-acc">
      <span><b>Nuevo refuerzo</b> para {persona.nombre}. Mismas reglas que la bolsa: de 7:00 a 23:00, sin solaparse con su turno y con 12 h de descanso.</span>
      <label>Empieza <SelHora valor={ini} onChange={(v) => { setIni(v); if (v && (!fin || aMin(fin) <= aMin(v))) setFin(HORAS_TIENDA.find((x) => aMin(x) >= Math.min(aMin(v) + 180, 1380)) || ""); }} opciones={HORAS_TIENDA.slice(0, -1)} label="Hora de inicio del refuerzo" /></label>
      <label>Termina <SelHora valor={fin} onChange={setFin} opciones={HORAS_TIENDA.slice(1)} label="Hora de fin del refuerzo" /></label>
      {!fallo && <span><b>{horasRef(ini, fin)} h</b> extra</span>}
      <input value={nota} maxLength={200} onChange={(e) => setNota(e.target.value)} placeholder="Nota (opcional)" aria-label="Nota del refuerzo" />
      {(fallo && ini && fin) && <small role="alert">{fallo}</small>}
      {err && <small role="alert">{err}</small>}
      <button className="btn-p" disabled={!!fallo || busy} title={fallo || undefined} onClick={crear}>{busy ? "Guardando…" : "Crear refuerzo"}</button>
    </div>
  );
}

// #274: pulsar un refuerzo en Horarios → cambiar horas, cambiar persona o quitar a la persona
function RefuerzoPanel({ sel, trab, onTurno, onClose, onHecho }) {
  const { ref: x, persona } = sel;
  const [ini, setIni] = useState(x.ini);
  const [fin, setFin] = useState(x.fin);
  const [uid, setUid] = useState(persona.id);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const bloqueado = x.horas_apuntadas && x.mes_cerrado;
  const fallo = falloRef(ini, fin);
  const cambia = ini !== x.ini || fin !== x.fin || uid !== persona.id;
  const otra = trab.find((u) => u.id === uid);
  const guardar = async () => {
    setBusy(true); setErr("");
    try {
      await sb.rpc("refuerzo_dir_editar", { p_id: x.id, p_ini: ini, p_fin: fin, p_uid: uid });
      avisar(uid !== persona.id ? `Refuerzo pasado a ${otra ? otra.nombre : "otra persona"}. Se avisa a las dos.` : "Horas del refuerzo cambiadas. Se le avisa."); onHecho();
    } catch (e) { setErr(errTxt(e) || "No se ha podido guardar"); }
    setBusy(false);
  };
  const quitar = async () => {
    if (!window.confirm(`¿Quitar a ${persona.nombre} de este refuerzo? Se le avisa y ${x.en_plazo ? "el refuerzo vuelve a la bolsa." : "queda «sin cubrir» (ya no hay plazo para la bolsa)."}`)) return;
    setBusy(true); setErr("");
    try {
      const r = await sb.rpc("refuerzo_dir_quitar", { p_id: x.id });
      avisar(r && r.en_bolsa ? "Quitada. El refuerzo vuelve a la bolsa." : "Quitada. El refuerzo queda sin cubrir."); onHecho();
    } catch (e) { setErr(errTxt(e) || "No se ha podido quitar"); }
    setBusy(false);
  };
  return (
    <Panel titulo={`Refuerzo ${x.ini}–${x.fin}`} sub={`${persona.nombre} · ${fechaCorta(x.fecha)} · ${String(x.horas).replace(".", ",")} h extra${x.directo ? " · puesto por dirección" : ""}`} onClose={onClose}>
      {x.nota && <p className="sub">Nota: {x.nota}</p>}
      {bloqueado ? <p className="empty">Sus horas extra ya están apuntadas en un mes cerrado: no se puede cambiar.</p> : (
        <>
          {x.horas_apuntadas && <p className="sub">Ya se le han apuntado las horas extra. Si cambias las horas o la persona, se corrige ese mismo apunte (no se duplica).</p>}
          <div className="hueco-acc">
            <span><b>Horas</b></span>
            <label>Empieza <SelHora valor={ini} onChange={setIni} opciones={HORAS_TIENDA.slice(0, -1)} label="Hora de inicio del refuerzo" /></label>
            <label>Termina <SelHora valor={fin} onChange={setFin} opciones={HORAS_TIENDA.slice(1)} label="Hora de fin del refuerzo" /></label>
            {!fallo && <span><b>{horasRef(ini, fin)} h</b> extra</span>}
          </div>
          <div className="hueco-acc">
            <span><b>Persona</b></span>
            <select value={uid} onChange={(e) => setUid(e.target.value)} aria-label="Persona que hace el refuerzo">
              {[...trab].sort((a, b) => a.nombre.localeCompare(b.nombre)).map((u) => <option key={u.id} value={u.id}>{u.nombre}{u.eventual ? " (eventual)" : ""}</option>)}
            </select>
          </div>
          {fallo && <small role="alert">{fallo}</small>}
          {err && <p role="alert" className="sub" style={{ color: "#A3362B", fontWeight: 700 }}>{err}</p>}
          <div className="hueco-acc">
            <button className="btn-p" disabled={!cambia || !!fallo || busy} onClick={guardar}>{busy ? "Guardando…" : "Guardar cambios"}</button>
            {!x.horas_apuntadas && <button className="btn-l quitar" disabled={busy} onClick={quitar}>Quitar a {persona.nombre}</button>}
          </div>
          {!x.horas_apuntadas && <p className="sub">Si la quitas, {x.en_plazo ? "el refuerzo vuelve a la bolsa con sus avisos (hasta 2 horas antes de empezar)." : "queda «sin cubrir»: ya no hay plazo para la bolsa."}</p>}
        </>
      )}
      {onTurno && <div className="hueco-acc"><span>Ese día no tiene otro turno.</span><button className="btn-l" onClick={onTurno}>Poner un turno ese día</button></div>}
    </Panel>
  );
}
function GrupoFilas({ g, dias, mapa, hoy, onCelda, pendiente = {}, horasFor = {}, horFor = {}, sinQuitar = {}, devol = {}, refz = {}, onRef }) {
  return (
    <>
      <tr className="grupo"><th colSpan={8}>{g.label}</th></tr>
      {g.personas.map((p) => (
        <tr key={p.id}>
          <th className="persona"><Avatar nombre={p.nombre} size={26} /><span>{p.nombre}</span></th>
          {dias.map((f) => {
            const t = mapa[`${p.id}|${f}`];
            const info = t && TURNOS[t];
            return (
              <td key={f} className={`${f === hoy ? "hoy" : ""}${f < hoy ? " pasado" : ""}`}>
                {(t || !(refz[`${p.id}|${f}`] || []).length) && <button className={`celda ${t ? "" : "vacia"}${pendiente[`${p.id}|${f}`] ? " pend" : ""}${sinQuitar[`${p.id}|${f}`] ? " sq" : ""}${devol[`${p.id}|${f}`] ? " dev" : ""}`} onClick={() => onCelda({ persona: p, fecha: f })}
                  style={info ? { background: info.bg, color: info.fg } : undefined}
                  aria-label={`${p.nombre}, ${fechaCorta(f)}: ${t || "sin turno"}${sinQuitar[`${p.id}|${f}`] ? " (en bolsa)" : ""}${devol[`${p.id}|${f}`] ? " (devolución)" : ""}`} title={t ? `${t}${info?.horas ? " · " + horasTurno(t, f) : ""}${t === "Formación" ? `${horFor[`${p.id}|${f}`] ? " · " + horarioFormacion(horFor[`${p.id}|${f}`].ini, horFor[`${p.id}|${f}`].fin) : ""} · ${String(horasFor[`${p.id}|${f}`] ?? HORAS_FORMACION_ANTIGUA).replace(".", ",")} h` : ""}${sinQuitar[`${p.id}|${f}`] ? " · en bolsa" : ""}${devol[`${p.id}|${f}`] ? " · devolución" : ""}` : "Sin turno"}>
                  {t ? (t === "Formación" ? (horFor[`${p.id}|${f}`] ? `F ${horarioFormacion(horFor[`${p.id}|${f}`].ini, horFor[`${p.id}|${f}`].fin).replace(/:00/g, "")}` : `F ${horasFor[`${p.id}|${f}`] ?? HORAS_FORMACION_ANTIGUA}h`) : ABREV[t] || t) : "+"}
                  {sinQuitar[`${p.id}|${f}`] && <small className="celda-tag">en bolsa</small>}
                  {devol[`${p.id}|${f}`] && <small className="celda-tag">devolución</small>}
                </button>}
                {/* #274: el refuerzo sale como un turno más y se puede pulsar */}
                {(refz[`${p.id}|${f}`] || []).map((x) => <button key={x.id} type="button" className="ref-turno" onClick={() => onRef && onRef(x, p)} title={`Refuerzo ${x.ini}–${x.fin}${x.nota ? " · " + x.nota : ""} (horas extra). Pulsa para cambiarlo o quitarlo`} aria-label={`${p.nombre}, ${fechaCorta(f)}: refuerzo ${x.ini}–${x.fin}`}><span>Refuerzo</span><small>{x.ini}–{x.fin}</small></button>)}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

function AsignarHueco({ hueco, trab, prox, mapa, enBolsa, onPublicar, onRetirar, onQuitarA3, onClose, onAsignar }) {
  const turnoDe = {};
  prox.forEach((h) => { turnoDe[`${h.usuario_id}|${h.fecha}`] = h.turno; });
  Object.entries(mapa).forEach(([k, t]) => { turnoDe[k] = t; });
  const libres = trab.filter((u) => { const t = turnoDe[`${u.id}|${hueco.fecha}`]; return !(t && (TURNOS_TRABAJO.includes(t) || t === "Vacaciones")); });
  return (
    <Panel titulo={`Cubrir ${hueco.turno}`} sub={`${fechaCorta(hueco.fecha)} · ${horasTurno(hueco.turno, hueco.fecha)}`} onClose={onClose}>
      {BOLSA_ACTIVA && hueco.cerrado && !enBolsa ? (
        <div className="hueco-acc">
          <span><b>A3 sin cubrir.</b> Nadie lo cogió de la bolsa y la oferta se cerró 2 horas antes de empezar. Si hace falta, pónselo a alguien abajo (en la nota de cobertura cuenta −100, igual que si no se hace).</span>
        </div>
      ) : BOLSA_ACTIVA && (enBolsa ? (
        <div className="hueco-acc">
          <span><b>Está en la bolsa</b>{enBolsa.origen === "descanso_comp" ? " como descanso compensatorio" : enBolsa.origen === "cadena" ? " por un cambio de día" : ""}{enBolsa.extra ? " como A3 de más: lo ven principales y apoyos que libran y eventuales, y se cierra 2 horas antes de empezar" : ""}. Si se lo asignas a alguien aquí, se retira de la bolsa solo{enBolsa.extra ? " (en la nota de cobertura cuenta −100, como cubierto a mano)" : ""}.</span>
          <button className="btn-l" onClick={onRetirar}>Retirar de la bolsa</button>
        </div>
      ) : (
        <div className="hueco-acc">
          <span>Publícalo y lo verán {destinoDe(hueco.turno) === "plantilla" ? "las compañeras de plantilla que libran ese día (48 h primero las de apoyo)" : "las eventuales con acceso a la app"}. O asígnalo tú abajo.</span>
          <button className="btn-p" onClick={onPublicar}>Publicar en la bolsa</button>
        </div>
      ))}
      {onQuitarA3 && ( // #302
        <div className="hueco-acc">
          <span>¿Ese día no hace falta A3? Quítalo y deja de contar en la cobertura (ni bien ni mal).{enBolsa ? " Se retira de la bolsa sin avisar a nadie." : ""}</span>
          <button className="btn-l" onClick={onQuitarA3}>Quitar turno</button>
        </div>
      )}
      {libres.length === 0 ? <p className="empty">Nadie libre este día.</p> : (
        <ul className="lista-personas">
          {libres.map((u) => {
            const t = turnoDe[`${u.id}|${hueco.fecha}`];
            return (
              <li key={u.id}>
                <button onClick={() => onAsignar(u.id)}>
                  <Avatar nombre={u.nombre} size={30} />
                  <span className="n">{u.nombre}{u.eventual && <small> · eventual</small>}</span>
                  <span className="t">{t ? `Tenía: ${t}` : "Sin turno"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
