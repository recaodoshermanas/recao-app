// Personas · Equipo: directorio con ficha por persona, plus del mes, horas extra y cuentas.
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { TURNOS, horasTurno } from "../../../src/lib/turnos.js";
import { resumenCalendario, totalDefecto } from "../../../src/lib/vacaciones.js";
import { Panel, Pestanas, useEquipo, avisar, hoyStr, masDias, fechaCorta, Cargando, Avatar, n0, ir } from "../ui.jsx";
import { FechaAlta } from "./AsuntosPropios.jsx"; // #276
import { eur } from "../fmt.js";
import { telNormalizado, TEL_AYUDA } from "../../../src/views/owner/UsuariosView.jsx";
import { Novedades } from "./Novedades.jsx";
import { PlusFestivo } from "./PlusFestivo.jsx";
import { HorasPorConfirmar, usePorConfirmar } from "./HorasPorConfirmar.jsx"; // #39
import { Formacion } from "./Formacion.jsx"; // #79
import { Reuniones } from "./Reuniones.jsx"; // #262
import { AREAS_ACCESO, areasDe, modoDireccion, entraEnApp, resumenAccesos, soloVe } from "../../../src/lib/accesos.js"; // ACCESOS

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
// ACCESOS: «colaborador» = sin puesto en tienda (solo panel). sinTienda = no hace turnos (dirección o sin puesto)
const sinTienda = (u) => u.rol === "admin" || u.rol === "colaborador";
const tipoDe = (u) => (u.rol === "admin" ? "Dirección" : u.rol === "colaborador" ? "Sin puesto en tienda" : u.eventual ? "Eventual" : (u.tipo_turno || u.jornada) === "principal" ? "Principal" : (u.tipo_turno || u.jornada) === "apoyo" ? "Apoyo" : "Equipo");
const ABREV = { "Mañana": "M", "Tarde": "T", "Apoyo 1": "A1", "Apoyo 2": "A2", "Apoyo 3": "A3", "Descanso": "D", "Vacaciones": "V", "Baja": "B", "Permiso": "P", "Formación": "F", "Libre (debe)": "LD", "Asuntos propios": "AP" };
const ultimoDia = (a, m) => new Date(a, m, 0).getDate();
// #274: los refuerzos (horas extra de la bolsa o puestos por dirección) se ven como un turno más
// Pablo 07/12: casilla rellena como un turno, con su color propio. Si ese día también tiene turno, salen las dos casillas.
const REF_ESTILO = { background: "#2E8C8C", color: "#fff" };
const DOS = { display: "flex", flexDirection: "column", alignItems: "stretch", justifyContent: "stretch", gap: 2, padding: 0, background: "transparent", overflow: "hidden" };
const MITAD = { flex: 1, display: "grid", placeItems: "center", borderRadius: 5, fontStyle: "normal", lineHeight: 1 };
const cargarRefuerzos = (desde, hasta) => sb.rpc("refuerzo_horarios", { p_desde: desde, p_hasta: hasta }).then((l) => {
  const m = {}; (Array.isArray(l) ? l : []).forEach((x) => { ((m[x.usuario_id] ||= {})[x.fecha] ||= []).push(x); }); return m;
}).catch(() => ({}));
const refTxt = (rs) => (rs || []).map((x) => `Refuerzo ${x.ini}–${x.fin}`).join(" · ");
// Casilla de la tira de días: turno y/o refuerzo
const casilla = (f, t, rs) => {
  const inf = t && TURNOS[t]; const hayR = rs && rs.length > 0;
  const dos = !!(inf && hayR);
  const txt = dos ? <><i style={{ ...MITAD, background: inf.bg, color: inf.fg }}>{ABREV[t] || t}</i><i style={{ ...MITAD, ...REF_ESTILO }}>R</i></> : t ? ABREV[t] : hayR ? "R" : "·";
  const style = dos ? DOS : inf ? { background: inf.bg, color: inf.fg } : hayR ? REF_ESTILO : undefined;
  const title = `${fechaCorta(f)}: ${[t, hayR ? refTxt(rs) : ""].filter(Boolean).join(" + ") || "sin turno"}`;
  return { txt, style, title, dos };
};
const pctTxt = (v) => (v == null ? "–" : `${Math.round(n0(v) * 100)} %`);

// extra puede ser "formacion" o "formacion:<id de la persona>" (desde el aviso de 21 días)
export function Equipo({ user, extra }) {
  const [vista, setVista] = useState(String(extra || "").startsWith("formacion") ? "formacion" : "personas");
  const personaFoco = String(extra || "").startsWith("formacion:") ? String(extra).slice("formacion:".length) : null;
  const { equipo, recargarEquipo } = useEquipo();
  // #287: «ficha:<id>» abre directamente la ficha de esa persona (enlace desde la bandeja de WhatsApp)
  const [ficha, setFicha] = useState(() => (String(extra || "").startsWith("ficha:") ? String(extra).slice(6) : null));
  useEffect(() => { if (String(extra || "").startsWith("ficha:")) { setVista("personas"); setFicha(String(extra).slice(6)); } }, [extra]);
  const [nueva, setNueva] = useState(false);
  const { lista: porConfirmar, recargar: recargarHoras } = usePorConfirmar(); // #39
  if (!equipo) return <Cargando />;
  return (
    <>
      <div className="barra-sec">
        <Pestanas valor={vista} onChange={setVista} etiqueta="Equipo" opciones={[{ id: "personas", label: "Personas" }, { id: "plus", label: "Plus del mes" }, { id: "horas", label: "Horas extra", n: (porConfirmar || []).length }, { id: "festivos", label: "Plus festivos" }, { id: "formacion", label: "Formación" }, { id: "novedades", label: "Novedades" }, { id: "reuniones", label: "Reuniones" }]} />
        {vista !== "novedades" && vista !== "formacion" && vista !== "reuniones" && <div className="acciones"><button className="btn-p" onClick={() => setNueva(true)}>+ Nueva cuenta</button></div>}
      </div>
      {vista === "personas" && <Directorio equipo={equipo} onFicha={setFicha} />}
      {vista === "plus" && <Plus equipo={equipo} />}
      {vista === "horas" && <><HorasPorConfirmar lista={porConfirmar} onCambio={recargarHoras} /><Horas equipo={equipo} refresco={porConfirmar} /></>}
      {vista === "festivos" && <PlusFestivo equipo={equipo} />}
      {vista === "formacion" && <Formacion inicial={personaFoco} />}
      {vista === "novedades" && <Novedades />}
      {vista === "reuniones" && <Reuniones />}
      {ficha && <Ficha persona={equipo.find((u) => u.id === ficha) || null} yo={user} onClose={() => setFicha(null)} onCambio={recargarEquipo} />}
      {nueva && <NuevaCuenta onClose={() => setNueva(false)} onCreada={async () => { await recargarEquipo(); setNueva(false); }} />}
    </>
  );
}

// #112: mini calendario del mes en cada tarjeta. Los turnos de cada mes se cargan una vez para todo el equipo.
const finMes = (ym) => `${ym}-${String(ultimoDia(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)))).padStart(2, "0")}`;
const sumaMes = (ym, d) => { const t = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + d; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
const esTrabajo = (t) => { const k = TURNOS[t]?.tipo; return k === "completo" || k === "apoyo"; };
function MesPersona({ uid, hoy, turnos, refs, pedir }) {
  const [ym, setYm] = useState(hoy.slice(0, 7));
  useEffect(() => { pedir(ym); }, [ym, pedir]);
  const datos = turnos[ym];
  const mapa = datos?.[uid] || {};
  const rmapa = refs?.[ym]?.[uid] || {};
  const n = Object.values(mapa).filter(esTrabajo).length;
  const a = Number(ym.slice(0, 4)); const m = Number(ym.slice(5, 7));
  const vacios = (new Date(a, m - 1, 1).getDay() + 6) % 7;
  const parar = (e) => e.stopPropagation();
  return (
    <div className="te-mes" onClick={parar} onKeyDown={parar}>
      <div className="te-mes-cab">
        <button type="button" className="te-mes-fl" aria-label="Mes anterior" onClick={() => setYm(sumaMes(ym, -1))}>‹</button>
        <span>{MESES[m - 1][0].toUpperCase() + MESES[m - 1].slice(1)} {a} · {datos ? `${n} ${n === 1 ? "día" : "días"} de trabajo` : "…"}</span>
        <button type="button" className="te-mes-fl" aria-label="Mes siguiente" onClick={() => setYm(sumaMes(ym, 1))}>›</button>
      </div>
      <div className="te-mes-grid">
        {["L", "M", "X", "J", "V", "S", "D"].map((d, i) => <i key={i} className="te-mes-dow">{d}</i>)}
        {Array.from({ length: vacios }, (_, i) => <i key={"v" + i} />)}
        {Array.from({ length: ultimoDia(a, m) }, (_, i) => {
          const f = `${ym}-${String(i + 1).padStart(2, "0")}`; const t = mapa[f]; const inf = t && TURNOS[t]; const rs = rmapa[f];
          const colorea = inf && (esTrabajo(t) || t === "Vacaciones");
          const dos = colorea && rs;
          const style = dos ? { ...DOS, border: 0 } : colorea ? { background: inf.bg, color: inf.fg } : rs ? { ...REF_ESTILO, border: 0 } : undefined;
          return <button type="button" key={f} className={`te-mes-d ${f === hoy ? "hoy" : ""}`} style={style}
            title={`${fechaCorta(f)}: ${[t, rs ? refTxt(rs) : ""].filter(Boolean).join(" + ") || "sin turno"}`} onClick={() => ir(`personas/horarios/${f}:${uid}`)}>
            {dos ? <><i style={{ ...MITAD, background: inf.bg, color: inf.fg }}>{i + 1}</i><i style={{ ...MITAD, ...REF_ESTILO, fontSize: 9 }}>R</i></> : <>{i + 1}{rs ? "·R" : ""}</>}</button>;
        })}
      </div>
    </div>
  );
}

function Directorio({ equipo, onFicha }) {
  const hoy = hoyStr();
  const [hor, setHor] = useState({});
  const [turnos, setTurnos] = useState({}); // "AAAA-MM" → { usuario_id: { fecha: turno } }
  const [refs, setRefs] = useState({}); // #274: "AAAA-MM" → { usuario_id: { fecha: [refuerzos] } }
  const [refSem, setRefSem] = useState({}); // #274: próximos 7 días
  const pedidos = useRef(new Set());
  const pedirMes = useCallback((ym) => {
    if (pedidos.current.has(ym)) return;
    pedidos.current.add(ym);
    const tramo = (d, h) => sb.select("horarios", `select=usuario_id,fecha,turno&fecha=gte.${ym}-${d}&fecha=lte.${h}&limit=5000`);
    Promise.all([tramo("01", `${ym}-15`), tramo("16", finMes(ym))]).then((rs) => {
      const m = {}; rs.flat().forEach((h) => { (m[h.usuario_id] ||= {})[h.fecha] = h.turno; });
      setTurnos((t) => ({ ...t, [ym]: m }));
    }).catch(() => { pedidos.current.delete(ym); setTurnos((t) => ({ ...t, [ym]: {} })); });
    cargarRefuerzos(`${ym}-01`, finMes(ym)).then((m) => setRefs((r) => ({ ...r, [ym]: m })));
  }, []);
  const [verInactivos, setVerInactivos] = useState(false);
  useEffect(() => {
    sb.select("horarios", `select=usuario_id,fecha,turno&fecha=gte.${hoy}&fecha=lte.${masDias(hoy, 6)}`)
      .then((r) => { const m = {}; r.forEach((h) => { (m[h.usuario_id] ||= {})[h.fecha] = h.turno; }); setHor(m); }).catch(() => {});
    cargarRefuerzos(hoy, masDias(hoy, 6)).then(setRefSem);
  }, [hoy]);
  const grupos = [
    { id: "Principal", t: "Principales" }, { id: "Apoyo", t: "Apoyos" }, { id: "Equipo", t: "Equipo" }, { id: "Eventual", t: "Eventuales" }, { id: "Dirección", t: "Dirección" }, { id: "Sin puesto en tienda", t: "Sin puesto en tienda" },
  ];
  const visibles = equipo.filter((u) => verInactivos || u.activo);
  const dias = Array.from({ length: 7 }, (_, i) => masDias(hoy, i));
  return (
    <>
      {grupos.map((g) => {
        const ps = visibles.filter((u) => tipoDe(u) === g.id);
        if (!ps.length) return null;
        return (
          <section key={g.id} className="grupo-eq">
            <h2 className="h-grupo">{g.t} <small>{ps.length}</small></h2>
            <div className="tarjetas-eq">
              {ps.map((u) => {
                const t = hor[u.id]?.[hoy];
                return (
                  <div key={u.id} role="button" tabIndex={0} className={`card tarjeta-eq ${u.activo ? "" : "inactiva"}`} onClick={() => onFicha(u.id)} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onFicha(u.id); } }}>
                    <div className="te-cab"><Avatar nombre={u.nombre} size={40} /><div><b>{u.nombre}</b><span>{u.activo ? (u.rol === "colaborador" ? resumenAccesos(u) : u.rol === "admin" ? "Dirección" : u.eventual ? `Eventual · ${u.auth_id ? "con acceso a la app" : "sin acceso a la app"}` : tipoDe(u)) : "Desactivada"}</span></div></div>
                    {!sinTienda(u) && (
                      <div className="te-sem" aria-label="Turnos de los próximos 7 días">
                        {dias.map((f) => { const c = casilla(f, hor[u.id]?.[f], refSem[u.id]?.[f]); return <span key={f} className={`ts ${f === hoy ? "hoy" : ""}`} style={c.style} title={c.title}>{c.txt}</span>; })}
                      </div>
                    )}
                    {!sinTienda(u) && <p className="te-hoy">{t ? `Hoy: ${t}${TURNOS[t]?.horas ? " · " + horasTurno(t, hoy) : ""}${refSem[u.id]?.[hoy] ? " + " + refTxt(refSem[u.id][hoy]) : ""}` : refSem[u.id]?.[hoy] ? `Hoy: ${refTxt(refSem[u.id][hoy])}` : "Hoy no trabaja"}</p>}
                    {!sinTienda(u) && <MesPersona uid={u.id} hoy={hoy} turnos={turnos} refs={refs} pedir={pedirMes} />}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      <div className="te-leyenda" aria-label="Leyenda de colores">
        {["Mañana", "Tarde", "Apoyo 1", "Apoyo 2", "Apoyo 3", "Vacaciones"].map((t) => <span key={t}><i style={{ background: TURNOS[t].bg }} />{t}</span>)}
        <span><i className="libre" />Libre</span>
      </div>
      <label className="chk"><input type="checkbox" checked={verInactivos} onChange={(e) => setVerInactivos(e.target.checked)} /> Ver también las cuentas desactivadas</label>
    </>
  );
}

function Ficha({ persona, yo, onClose, onCambio }) {
  const hoy = hoyStr(); const anio = Number(hoy.slice(0, 4)); const mes = Number(hoy.slice(5, 7));
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dialogo, setDialogo] = useState(null); // #49: desactivar / borrar con turnos futuros
  const [acceso, setAcceso] = useState(false);
  const cargar = useCallback(async () => {
    if (!persona) return;
    const uid = persona.id;
    const [hor, vac, sal, sols, horas, f30, s90, plus, deb, refz] = await Promise.all([
      sb.select("horarios", `select=fecha,turno&usuario_id=eq.${uid}&fecha=gte.${hoy}&fecha=lte.${masDias(hoy, 13)}&order=fecha.asc`).catch(() => []),
      sb.select("horarios", `select=fecha&usuario_id=eq.${uid}&turno=eq.Vacaciones&fecha=gte.${anio}-01-01&fecha=lte.${anio}-12-31`).catch(() => []),
      sb.select("vacaciones_saldo", `select=dias_totales&usuario_id=eq.${uid}&anio=eq.${anio}`).catch(() => []),
      sb.select("vacaciones_solicitudes", `select=*&usuario_id=eq.${uid}&order=fecha_inicio.desc`).catch(() => []),
      sb.select("horas_extras", `select=*&usuario_id=eq.${uid}&fecha=gte.${anio}-${String(mes).padStart(2, "0")}-01&order=fecha.desc`).catch(() => []),
      persona.eventual || sinTienda(persona) ? null : sb.rpc("disc_fallos_30", { p_uid: uid }).catch(() => null),
      persona.eventual || sinTienda(persona) ? null : sb.rpc("disc_falsedades_90", { p_uid: uid }).catch(() => null),
      persona.eventual || sinTienda(persona) ? null : sb.rpc("plus_calculo", { p_uid: uid, p_anio: anio, p_mes: mes }).catch(() => null),
      persona.eventual || sinTienda(persona) ? null : sb.rpc("dias_debidos_resumen", { p_desde: hoy, p_hasta: hoy }).catch(() => null), // #197
      sinTienda(persona) ? {} : cargarRefuerzos(hoy, masDias(hoy, 13)), // #274
    ]);
    setD({ hor, refz: refz?.[uid] || {}, vac: resumenCalendario(sal[0]?.dias_totales ?? totalDefecto(anio), vac.map((x) => x.fecha), sols, hoy), horas, f30, s90, plus: Array.isArray(plus) ? plus[0] : plus, sueltos: [anio, anio + 1].map((a) => ({ anio: a, usados: sols.filter((s) => s.clase === "suelto" && s.estado !== "rechazado" && Number(String(s.fecha_inicio).slice(0, 4)) === a).reduce((t, s) => t + (s.dias || 0), 0), pend: sols.filter((s) => s.clase === "suelto" && s.estado === "pendiente" && Number(String(s.fecha_inicio).slice(0, 4)) === a).reduce((t, s) => t + (s.dias || 0), 0) })), proxVac: sols.filter((s) => s.estado === "aceptado" && s.fecha_fin >= hoy).sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio))[0] , debe: deb && (deb.nomina || []).includes(uid) ? Number((deb.saldos || {})[uid] || 0) : null });
  }, [persona, hoy, anio, mes]);
  useEffect(() => { setD(null); cargar(); }, [cargar]);
  if (!persona) return null;
  const esYo = yo && yo.id === persona.id;
  const cuenta = async (body, ok) => {
    setBusy(true);
    try { const r = await sb.fn("gestion-usuarios", body); if (r && r.ok === false) throw new Error(r.error); avisar(ok); await onCambio(); setBusy(false); return true; }
    catch (e) { avisar(e.message || "No se ha podido", "mal"); setBusy(false); return false; }
  };
  const guardarDatos = async (cambios, aviso) => {
    if (aviso && !window.confirm(aviso)) return false;
    return cuenta({ action: "actualizar", id: persona.id, ...cambios }, "Datos guardados");
  };
  const turnosFuturos = async () => { try { return (await sb.rpc("turnos_futuros_persona", { p_uid: persona.id })) || []; } catch (e) { return []; } };
  const pedirDesactivar = async () => { setBusy(true); const t = await turnosFuturos(); setBusy(false); setDialogo({ tipo: "desactivar", turnos: t }); };
  const pedirBorrar = async () => { setBusy(true); const t = await turnosFuturos(); setBusy(false); setDialogo({ tipo: "borrar", turnos: t }); };
  return (
    <>
    <Panel titulo={persona.nombre} sub={`${tipoDe(persona)}${persona.email ? " · " + persona.email : ""}${persona.telefono ? " · " + persona.telefono : ""}`} onClose={onClose} ancho="560px">
      {!d ? <p className="empty">Cargando…</p> : (
        <>
          {!sinTienda(persona) && (
            <section className="ficha-sec">
              <h3>Próximos 14 días</h3>
              <div className="te-sem grande">
                {Array.from({ length: 14 }, (_, i) => masDias(hoy, i)).map((f) => {
                  const c = casilla(f, d.hor.find((h) => h.fecha === f)?.turno, d.refz[f]);
                  return <button type="button" key={f} className={`ts ${f === hoy ? "hoy" : ""}`} style={{ border: 0, cursor: "pointer", fontFamily: "inherit", ...(c.style || {}) }} title={c.title} onClick={() => ir(`personas/horarios/${f}:${persona.id}`)}><small style={c.dos ? { textAlign: "center" } : undefined}>{fechaCorta(f).split(" ")[0]}</small>{c.txt}</button>;
                })}
              </div>
            </section>
          )}
          {!persona.eventual && !sinTienda(persona) && (
            <div className="ficha-kpis">
              <div><span>Vacaciones que le quedan</span><b>{d.vac.restantes}</b><small>de {d.vac.total} · {d.vac.cogidos} cogidas{d.vac.pendientes ? ` · ${d.vac.pendientes} pendientes` : ""}</small></div>
              {d.sueltos.map((x) => (
                <div key={x.anio}><span>Días sueltos {x.anio}</span>{x.anio >= 2027 ? <><b>{Math.max(0, 3 - x.usados)}<small>/3</small></b><small>le quedan · {x.usados} usados{x.pend ? ` (${x.pend} pendientes)` : ""}</small></> : <><b>–</b><small>en {x.anio} no hay tope de sueltos (se piden como siempre)</small></>}</div>
              ))}
              <div className={n0(d.f30) >= 3 ? "mal" : ""}><span>Fallos · 30 días</span><b>{d.f30 ?? "–"}<small>/4</small></b><small>{n0(d.s90)} de 3 falsedades en 90 días</small></div>
              <div className={persona.fecha_alta ? "" : "mal"}><span>Fecha de alta</span><b style={{ fontSize: 15 }}><FechaAlta valor={persona.fecha_alta} busy={busy} onGuardar={async (f) => { setBusy(true); try { const r = await sb.rpc("ap_fijar_fecha_alta", { p_uid: persona.id, p_fecha: f || null }); if (r && r.ok === false) throw new Error(r.motivo); avisar("Fecha de alta guardada"); await onCambio(); } catch (e) { avisar(e.message || "No se ha podido", "mal"); } setBusy(false); }} /></b><small>{persona.fecha_alta ? "de asuntos propios: 1 día el año del alta si es desde el 1 de julio; si no, 2" : "Falta: mientras tanto se le cuentan 2 días de asuntos propios"}</small></div>{/* #276 */}
              {d.debe != null && <div className={d.debe > 0 ? "mal" : ""}><span>Días que debe</span><b>{d.debe}</b><small>turnos cubiertos desde la bolsa, menos devoluciones</small></div>}
              <div><span>Plus de {MESES[mes - 1]}</span><b>{d.plus ? eur(d.plus.total, 2) : "–"}</b><small>{d.plus ? `mensual ${pctTxt(d.plus.pct_mensual)} · trayectoria ${pctTxt(d.plus.pct_tray)}` : ""}</small></div>
            </div>
          )}
          {d.proxVac && <p className="sub">Próximas vacaciones: {fechaCorta(d.proxVac.fecha_inicio)} → {fechaCorta(d.proxVac.fecha_fin)} ({d.proxVac.dias} días)</p>}
          {!sinTienda(persona) && (
            <section className="ficha-sec">
              <h3>Horas extra de {MESES[mes - 1]} <small>{d.horas.reduce((s, h) => s + n0(h.horas), 0).toLocaleString("es-ES")} h</small></h3>
              {d.horas.length === 0 ? <p className="empty">Ninguna.</p> : <ul className="pq-l">{d.horas.map((h) => <li key={h.id}><span>{fechaCorta(h.fecha)}{h.nota && <span className="pf">{h.nota}</span>}</span><b>{n0(h.horas).toLocaleString("es-ES")} h</b></li>)}</ul>}
            </section>
          )}
          <DatosPersona persona={persona} busy={busy} onGuardar={guardarDatos} />
          {persona.auth_id && <Accesos persona={persona} esYo={esYo} busy={busy} onGuardar={(c) => cuenta({ action: "actualizar", id: persona.id, ...c }, "Accesos guardados")} />}
          <section className="ficha-sec">
            <h3>Cuenta</h3>
            {esYo ? <p className="sub">Es tu cuenta: no puedes desactivarla ni quitarte el acceso de dirección.</p> : null}
            <div className="acc-cuenta">
              {persona.eventual && !persona.auth_id && <button className="btn-p" disabled={busy} onClick={() => setAcceso(true)}>Dar acceso a la app</button>}
              {!esYo && <button className="btn-l" disabled={busy} onClick={() => (persona.activo ? pedirDesactivar() : cuenta({ action: "actualizar", id: persona.id, activo: true }, "Cuenta activada"))}>{persona.activo ? "Desactivar cuenta" : "Activar cuenta"}</button>}
              {persona.auth_id && <button className="btn-l" disabled={busy} onClick={() => { const p = window.prompt(`Nueva contraseña para ${persona.nombre} (mínimo 8 caracteres)`); if (p && p.length >= 8) cuenta({ action: "resetear_password", id: persona.id, password: p }, "Contraseña cambiada"); else if (p) avisar("Mínimo 8 caracteres", "mal"); }}>Cambiar contraseña</button>}
              {persona.eventual && !esYo && <button className="btn-txt peligro" disabled={busy} onClick={pedirBorrar}>Borrar persona</button>}
            </div>
            {!persona.eventual && !sinTienda(persona) && <p className="sub">Las trabajadoras de plantilla no se borran, solo se desactivan: así se conserva su historial.</p>}
            {sinTienda(persona) && <p className="sub">Las personas de dirección o sin puesto en tienda no se borran, solo se desactivan.</p>}
          </section>
        </>
      )}
    </Panel>
    {dialogo && <ConfirmarTurnos persona={persona} dialogo={dialogo} busy={busy} onClose={() => setDialogo(null)}
      onHecho={async (turnos) => {
        const ok = dialogo.tipo === "borrar"
          ? await cuenta({ action: "eliminar_eventual", id: persona.id }, "Persona borrada")
          : await cuenta({ action: "actualizar", id: persona.id, activo: false, turnos }, turnos === "bolsa" ? "Cuenta desactivada: sus turnos han salido a la bolsa" : "Cuenta desactivada");
        setDialogo(null); if (ok && dialogo.tipo === "borrar") onClose();
      }} />}
    {acceso && <DarAcceso persona={persona} onClose={() => setAcceso(false)} onHecho={async () => { setAcceso(false); await onCambio(); }} />}
    </>
  );
}

// #49: datos de la persona editables desde su perfil
const TIPOS = [{ id: "principal", t: "Principal" }, { id: "apoyo", t: "Apoyo" }, { id: "eventual", t: "Eventual" }, { id: "oficina", t: "Sin puesto en tienda" }]; // ACCESOS: oficina
const tipoId = (p) => (p.rol === "colaborador" ? "oficina" : p.eventual ? "eventual" : (p.tipo_turno || p.jornada) === "apoyo" ? "apoyo" : (p.tipo_turno || p.jornada) === "principal" ? "principal" : "");
function DatosPersona({ persona, busy, onGuardar }) {
  const [edit, setEdit] = useState(false);
  const base = () => ({ nombre: persona.nombre || "", email: persona.email || "", tel: persona.telefono || "", tipo: tipoId(persona) });
  const [f, setF] = useState(base);
  useEffect(() => { setF(base()); setEdit(false); }, [persona.id, persona.nombre, persona.email, persona.telefono, persona.eventual, persona.tipo_turno, persona.jornada]); // eslint-disable-line
  const esAdmin = persona.rol === "admin";
  const telN = f.tel.trim() ? telNormalizado(f.tel) : "";
  const ok = f.nombre.trim() && telN !== null && (!persona.auth_id || /\S+@\S+\.\S+/.test(f.email));
  const guardar = async () => {
    const c = { nombre: f.nombre.trim(), telefono: telN || "" };
    const avisos = [];
    if (persona.auth_id && f.email.trim().toLowerCase() !== (persona.email || "").toLowerCase()) { c.email = f.email.trim(); avisos.push(`${persona.nombre} entrará en la app con el nuevo email (${c.email}). Díselo.`); }
    if (!esAdmin && f.tipo && f.tipo !== tipoId(persona)) { c.tipo = f.tipo; avisos.push(f.tipo === "oficina" ? "Sin puesto en tienda no tiene app ni turnos: solo entra en las áreas del panel que le des (necesita al menos una)." : "Cambiar el tipo de puesto cambia lo que ve en la app (eventuales o plantilla) y si entra en el plus."); }
    if (await onGuardar(c, avisos.length ? avisos.join("\n\n") + "\n\n¿Guardar?" : null)) setEdit(false);
  };
  return (
    <section className="ficha-sec">
      <h3>Datos {!edit && <button className="btn-l" onClick={() => setEdit(true)}>Editar</button>}</h3>
      {!edit ? (
        <ul className="pq-l">
          <li><span>Nombre</span><b>{persona.nombre}</b></li>
          <li><span>{persona.auth_id ? "Email (con el que entra)" : "Email"}</span><b>{persona.email || (persona.eventual ? "Sin acceso a la app" : "–")}</b></li>
          <li><span>Móvil</span><b>{persona.telefono || "–"}</b></li>
          <li><span>Puesto</span><b>{tipoDe(persona)}</b></li>
        </ul>
      ) : (
        <>
          <label className="campo">Nombre<input value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
          {persona.auth_id && <label className="campo">Email (con el que entra en la app)<input type="email" autoCapitalize="none" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>}
          <label className="campo">Móvil (avisos por WhatsApp)<input type="tel" inputMode="tel" value={f.tel} onChange={(e) => setF({ ...f, tel: e.target.value })} placeholder="612 345 678" /></label>
          <p className="sub" style={f.tel && telN === null ? { color: "var(--down)" } : undefined}>{f.tel && telN === null ? "Formato no válido. " : ""}{TEL_AYUDA}</p>
          {!esAdmin && <div className="campo">Tipo de puesto
            <div className="seg">{TIPOS.map((t) => <button key={t.id} aria-pressed={f.tipo === t.id} onClick={() => setF({ ...f, tipo: t.id })}>{t.t}</button>)}</div>
          </div>}
          <div className="acc-cuenta">
            <button className="btn-p" disabled={!ok || busy} onClick={guardar}>{busy ? "Guardando…" : "Guardar"}</button>
            <button className="btn-l" disabled={busy} onClick={() => { setF(base()); setEdit(false); }}>Cancelar</button>
          </div>
        </>
      )}
    </section>
  );
}

// #49: desactivar o borrar con los turnos futuros a la vista
function ConfirmarTurnos({ persona, dialogo, busy, onClose, onHecho }) {
  const borrar = dialogo.tipo === "borrar";
  const t = dialogo.turnos;
  const [que, setQue] = useState("mantener");
  return (
    <Panel titulo={borrar ? `Borrar a ${persona.nombre}` : `Desactivar a ${persona.nombre}`} onClose={onClose} ancho="460px"
      pie={<button className={borrar ? "btn-l peligro" : "btn-p"} disabled={busy} onClick={() => onHecho(borrar ? "bolsa" : t.length ? que : "mantener")}>{busy ? "Un momento…" : borrar ? "Borrar para siempre" : "Desactivar cuenta"}</button>}>
      {borrar && <p className="sub"><b>Se borra para siempre</b>{persona.auth_id ? ", también su cuenta de acceso" : ""}. No se puede deshacer.</p>}
      {t.length > 0 ? (
        <>
          <p>Tiene {t.length} {t.length === 1 ? "turno" : "turnos"} de trabajo desde hoy:</p>
          <ul className="pq-l" style={{ maxHeight: 200, overflow: "auto" }}>{t.map((x) => <li key={x.fecha}><span>{fechaCorta(x.fecha)}</span><b>{x.turno} · {horasTurno(x.turno, x.fecha)}</b></li>)}</ul>
          {borrar ? <p className="sub">Al confirmar, esos turnos salen a la bolsa.</p> : (
            <div className="campo">¿Qué hacemos con ellos?
              <div className="seg"><button aria-pressed={que === "mantener"} onClick={() => setQue("mantener")}>Mantener los turnos</button><button aria-pressed={que === "bolsa"} onClick={() => setQue("bolsa")}>Lanzarlos a la bolsa</button></div>
              <small>{que === "bolsa" ? "Se le quitan del horario y salen a la bolsa con las reglas de siempre (Apoyos a eventuales; Mañana y Tarde a la plantilla)." : "Se quedan asignados a esta persona."}</small>
            </div>
          )}
        </>
      ) : <p className="sub">No tiene turnos de trabajo desde hoy.</p>}
      {!borrar && <p className="sub">Desactivada no puede entrar en la app, no recibe avisos ni ofertas de la bolsa y no aparece entre quienes pueden cubrir un turno. Se puede volver a activar.</p>}
    </Panel>
  );
}

function DarAcceso({ persona, onClose, onHecho }) {
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [tel, setTel] = useState(persona.telefono || "");
  const [busy, setBusy] = useState(false);
  const telN = telNormalizado(tel);
  const valido = /\S+@\S+\.\S+/.test(email) && pass.length >= 8 && !!telN;
  async function crear() {
    setBusy(true);
    try { const r = await sb.fn("gestion-usuarios", { action: "dar_acceso_eventual", id: persona.id, email: email.trim(), password: pass, telefono: telN }); if (r && r.ok === false) throw new Error(r.error); avisar("Acceso creado: pásale su email y contraseña"); await onHecho(); }
    catch (e) { avisar(e.message || "No se ha podido crear el acceso", "mal"); }
    setBusy(false);
  }
  return (
    <Panel titulo={`Acceso para ${persona.nombre}`} sub="Entrará en app.elrecao.com y solo verá los apoyos que puede coger" onClose={onClose} ancho="460px"
      pie={<button className="btn-p" disabled={!valido || busy} onClick={crear}>{busy ? "Creando…" : "Crear acceso"}</button>}>
      <label className="campo">Email<input type="email" autoCapitalize="none" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@correo.com" /></label>
      <label className="campo">Contraseña temporal<input autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Mínimo 8 caracteres" /></label>
      <label className="campo">Móvil (avisos por WhatsApp)<input type="tel" inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="612 345 678" /></label>
      <p className="sub" style={tel && telN === null ? { color: "var(--down)" } : undefined}>{tel && telN === null ? "Formato no válido. " : ""}{TEL_AYUDA}</p>
      <p className="sub">Pásale el email y la contraseña en persona o por teléfono, no por escrito en un grupo.</p>
    </Panel>
  );
}

// ACCESOS: a qué entra cada persona. App de tienda sí/no y panel de dirección: nada, algunas áreas o todas.
const MODOS_DIR = [{ id: "no", t: "Sin acceso" }, { id: "algunas", t: "Algunas áreas" }, { id: "todas", t: "Todas (dirección)" }];
function ElegirAccesos({ app, setApp, dir, setDir, areas, setAreas, sinPuesto, bloquearDir }) {
  const cambiarArea = (id) => setAreas(areas.includes(id) ? areas.filter((x) => x !== id) : [...areas, id]);
  return (
    <>
      <label className="chk">
        <input type="checkbox" checked={!sinPuesto && app} disabled={sinPuesto} onChange={(e) => setApp(e.target.checked)} /> Entra en la app de tienda (app.elrecao.com)
      </label>
      {sinPuesto && <p className="sub">Sin puesto en tienda no tiene app: solo entra en el panel.</p>}
      <div className="campo">Panel de dirección (direccion.elrecao.com)
        <div className="seg">{MODOS_DIR.map((m) => <button key={m.id} type="button" disabled={bloquearDir} aria-pressed={dir === m.id} onClick={() => setDir(m.id)}>{m.t}</button>)}</div>
        {dir === "todas" && <small>Dirección completa: ve y gestiona todo el panel, también cuentas y ajustes.</small>}
      </div>
      {dir === "algunas" && (
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text-2)", marginBottom: 4 }}>Áreas a las que entra</div>
          {AREAS_ACCESO.map((a) => (
            <label key={a.id} className="chk" style={{ display: "flex", marginTop: 8, opacity: a.suelta ? 1 : 0.55 }} title={a.suelta ? undefined : "De momento esta área solo se puede dar con dirección completa"}>
              <input type="checkbox" style={{ width: 16, height: 16, margin: 0 }} checked={areas.includes(a.id)} disabled={!a.suelta} onChange={() => cambiarArea(a.id)} /> {a.label}{a.soloVer && <small style={{ fontWeight: 500 }}> · solo ver, sin cambiar nada</small>}{!a.suelta && <small style={{ fontWeight: 500 }}> · de momento solo con dirección completa</small>}
            </label>
          ))}
        </div>
      )}
    </>
  );
}
// Devuelve el motivo si la combinación no vale (o "" si vale)
function fallaAccesos({ app, dir, areas, sinPuesto }) {
  if (dir === "algunas" && !areas.length) return "Elige al menos un área del panel.";
  if (sinPuesto && dir === "no") return "Sin puesto en tienda tiene que entrar en alguna área del panel.";
  if (!app && dir === "no") return "Sin app ni panel no podría entrar en ningún sitio.";
  return "";
}

function Accesos({ persona, esYo, busy, onGuardar }) {
  const base = () => ({ app: entraEnApp(persona), dir: modoDireccion(persona), areas: areasDe(persona).filter((a) => AREAS_ACCESO.find((x) => x.id === a)?.suelta) });
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState(base);
  useEffect(() => { setF(base()); setEdit(false); }, [persona.id, persona.rol, persona.acceso_app, (persona.areas_direccion || []).join(), (persona.areas_lectura || []).join()]); // eslint-disable-line
  const sinPuesto = persona.rol === "colaborador" || (persona.rol === "admin" && f.dir !== "todas");
  const falla = fallaAccesos({ ...f, sinPuesto });
  const guardar = async () => {
    const c = { acceso_app: sinPuesto ? false : f.app, direccion: f.dir, ...(f.dir === "algunas" ? { areas: f.areas } : {}) };
    const avisos = [];
    if (persona.rol === "admin" && f.dir !== "todas") avisos.push(`${persona.nombre} dejará de ser dirección completa. Queda sin puesto en tienda: si trabaja en la tienda, ponle su puesto en Datos.`);
    if (persona.rol !== "admin" && f.dir === "todas") avisos.push(`${persona.nombre} pasará a dirección completa: verá y gestionará todo el panel (cuentas, finanzas, personas…) y dejará de contar como trabajadora de tienda.`);
    if (avisos.length && !window.confirm(avisos.join("\n\n") + "\n\n¿Guardar?")) return;
    if (await onGuardar(c)) setEdit(false);
  };
  return (
    <section className="ficha-sec">
      <h3>Accesos {!edit && <button className="btn-l" onClick={() => setEdit(true)}>Editar</button>}</h3>
      {!edit ? (
        <ul className="pq-l">
          <li><span>App de tienda</span><b>{entraEnApp(persona) ? "Sí" : "No"}</b></li>
          <li><span>Panel de dirección</span><b>{persona.rol === "admin" ? "Todo" : areasDe(persona).length ? areasDe(persona).map((a) => (AREAS_ACCESO.find((x) => x.id === a)?.label || a) + (soloVe(persona, a) ? " (solo ver)" : "")).join(", ") : "No"}</b></li>
        </ul>
      ) : (
        <>
          <ElegirAccesos app={f.app} setApp={(v) => setF({ ...f, app: v })} dir={f.dir} setDir={(v) => setF({ ...f, dir: v })} areas={f.areas} setAreas={(v) => setF({ ...f, areas: v })} sinPuesto={sinPuesto} bloquearDir={esYo} />
          {esYo && <p className="sub">Es tu cuenta: no puedes quitarte la dirección completa.</p>}
          {falla && <p className="sub" style={{ color: "var(--down)" }}>{falla}</p>}
          <div className="acc-cuenta">
            <button className="btn-p" disabled={!!falla || busy} onClick={guardar}>{busy ? "Guardando…" : "Guardar"}</button>
            <button className="btn-l" disabled={busy} onClick={() => { setF(base()); setEdit(false); }}>Cancelar</button>
          </div>
        </>
      )}
    </section>
  );
}

// #230: también se abre desde Selección → Ranking («Contratar y empezar acogida») con los datos de la candidata
export function NuevaCuenta({ onClose, onCreada, inicial, titulo }) {
  const [f, setF] = useState({ nombre: "", email: "", password: "", tel: "", tipo: "principal", acceso: false, app: true, dir: "no", areas: [], ...(inicial || {}) });
  const [busy, setBusy] = useState(false);
  const ev = f.tipo === "eventual";
  const sinPuesto = f.tipo === "oficina";
  const pideCuenta = !ev || f.acceso;
  const telN = telNormalizado(f.tel);
  const falla = ev ? "" : fallaAccesos({ app: f.app, dir: f.dir, areas: f.areas, sinPuesto });
  // Qué falta para poder crear (se enseña junto al botón)
  const motivo = !f.nombre.trim() ? "Falta el nombre." : falla ? falla
    : pideCuenta && !/\S+@\S+\.\S+/.test(f.email) ? "Falta el email (o no es válido)."
    : pideCuenta && f.password.length < 8 ? "La contraseña tiene que tener al menos 8 caracteres."
    : pideCuenta && !telN ? (f.tel ? "El móvil no tiene un formato válido." : "Falta el móvil.") : "";
  const ok = !motivo;
  const crear = async () => {
    setBusy(true);
    try {
      const r = ev
        ? await sb.fn("gestion-usuarios", { action: "crear_eventual", nombre: f.nombre.trim(), telefono: telN || undefined, acceso: f.acceso, email: f.email.trim().toLowerCase(), password: f.password })
        : await sb.fn("gestion-usuarios", {
          action: "crear", tipo: f.dir === "todas" ? "admin" : f.tipo, direccion: f.dir, ...(f.dir === "algunas" ? { areas: f.areas } : {}),
          acceso_app: sinPuesto ? false : f.app, email: f.email.trim().toLowerCase(), nombre: f.nombre.trim(), password: f.password, telefono: telN,
        });
      if (r && r.ok === false) throw new Error(r.error);
      avisar(ev && !f.acceso ? "Persona creada sin acceso a la app" : "Cuenta creada"); await onCreada(r);
    } catch (e) { avisar(e.message || "No se ha podido crear", "mal"); }
    setBusy(false);
  };
  return (
    <Panel titulo={titulo || "Nueva cuenta"} sub="Elige su puesto en la tienda y a qué entra: la app, el panel de dirección o los dos." onClose={onClose}
      pie={<>{motivo && <span className="sub" style={{ marginRight: 12 }}>{motivo}</span>}<button className="btn-p" disabled={!ok || busy} onClick={crear}>{busy ? "Creando…" : "Crear"}</button></>}>
      {f.dir !== "todas" ? (
        <div className="campo">Puesto en la tienda
          <div className="seg">{TIPOS.map((t) => <button key={t.id} aria-pressed={f.tipo === t.id} onClick={() => setF({ ...f, tipo: t.id })}>{t.t}</button>)}</div>
          {sinPuesto && <small>Para quien no hace turnos (p. ej. redes sociales): no sale en horarios, plus ni cobertura.</small>}
        </div>
      ) : <p className="sub">Dirección completa: no hace turnos en la tienda.</p>}
      <label className="campo">Nombre<input value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
      {ev && <label className="chk"><input type="checkbox" checked={f.acceso} onChange={(e) => setF({ ...f, acceso: e.target.checked })} /> Darle acceso a la app ahora</label>}
      {pideCuenta && (
        <>
          <label className="campo">Email<input type="email" autoCapitalize="none" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <label className="campo">{ev ? "Contraseña temporal" : "Contraseña inicial"}<input type="text" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="Mínimo 8 caracteres" /></label>
        </>
      )}
      <label className="campo">Móvil (avisos por WhatsApp){pideCuenta ? "" : " · opcional"}<input type="tel" inputMode="tel" value={f.tel} onChange={(e) => setF({ ...f, tel: e.target.value })} placeholder="612 345 678" /></label>
      <p className="sub" style={f.tel && telN === null ? { color: "var(--down)" } : undefined}>{f.tel && telN === null ? "Formato no válido. " : ""}{TEL_AYUDA}</p>
      {!ev && (
        <section className="ficha-sec">
          <h3>Accesos</h3>
          <ElegirAccesos app={f.app} setApp={(v) => setF({ ...f, app: v })} dir={f.dir} setDir={(v) => setF({ ...f, dir: v })} areas={f.areas} setAreas={(v) => setF({ ...f, areas: v })} sinPuesto={sinPuesto && f.dir !== "todas"} />
        </section>
      )}
    </Panel>
  );
}

function SelMes({ anio, mes, onChange }) {
  const mover = (k) => { let m = mes + k, a = anio; if (m < 1) { m = 12; a--; } if (m > 12) { m = 1; a++; } onChange(a, m); };
  return <div className="nav-sem"><button className="btn-l" onClick={() => mover(-1)} aria-label="Mes anterior">‹</button><b className="mes-txt">{MESES[mes - 1]} {anio}</b><button className="btn-l" onClick={() => mover(1)} aria-label="Mes siguiente">›</button></div>;
}

function Plus({ equipo }) {
  const hoy = new Date();
  const [anio, setAnio] = useState(hoy.getFullYear()); const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [filas, setFilas] = useState(null);
  const trab = useMemo(() => equipo.filter((u) => u.rol === "trabajadora" && u.activo && !u.eventual), [equipo]);
  useEffect(() => {
    let vivo = true; setFilas(null);
    Promise.all(trab.map((t) => sb.rpc("plus_calculo", { p_uid: t.id, p_anio: anio, p_mes: mes }).then((r) => ({ t, c: Array.isArray(r) ? r[0] : r })).catch(() => ({ t, c: null }))))
      .then((r) => { if (vivo) setFilas(r); });
    return () => { vivo = false; };
  }, [trab, anio, mes]);
  const total = (filas || []).reduce((s, f) => s + n0(f.c?.total), 0);
  const exportar = () => {
    const pct = (v) => (v == null ? "" : Math.round(v * 100) + "%");
    // BOLSA: si plus_calculo devuelve los días como apoyo y como principal, van también al CSV con las bases
    const conDias = filas.some((f) => f.c && f.c.dias_apoyo != null);
    const nu = (v) => String(v ?? "").replace(".", ",");
    const cab = ["Trabajadora", "Turnos programados", "Turnos computables", ...(conDias ? ["Días apoyo", "Días principal", "Base mensual", "Base trayectoria"] : []), "Fallos mes", "Fallos trayectoria", "% mensual", "Importe mensual", "% trayectoria", "Importe trayectoria", "Total"];
    const rows = filas.map((f) => { const c = f.c || {}; return [f.t.nombre, c.turnos_prog ?? "", c.turnos_comp ?? "", ...(conDias ? [c.dias_apoyo ?? "", c.dias_principal ?? "", nu(c.base_mensual), nu(c.base_tray)] : []), c.fallos_mes ?? "", c.fallos_tray ?? "", pct(c.pct_mensual), nu(c.importe_mensual), pct(c.pct_tray), nu(c.importe_tray), nu(c.total)]; });
    const csv = [cab, ...rows].map((r) => r.map((x) => `"${String(x)}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a"); a.href = url; a.download = `plus_${anio}_${String(mes).padStart(2, "0")}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  return (
    <div className="card">
      <div className="head">
        <div><h2>Plus de {MESES[mes - 1]} · {filas ? eur(total, 2) : "…"}</h2><p className="sub">Base × porcentaje según turnos y fallos (mensual) y trayectoria. Lo calcula la base de datos.</p></div>
        <div className="nav-sem"><SelMes anio={anio} mes={mes} onChange={(a, m) => { setAnio(a); setMes(m); }} />{filas && <button className="btn-l" onClick={exportar}>Descargar CSV</button>}</div>
      </div>
      {!filas ? <p className="empty">Calculando…</p> : (
        <div className="tabla-scroll">
          <table className="ranking">
            <thead><tr><th>Persona</th><th className="r">Turnos</th><th className="r">Fallos mes</th><th className="r">Mensual</th><th className="r">Fallos tray.</th><th className="r">Trayectoria</th><th className="r">Total</th></tr></thead>
            <tbody>
              {filas.map(({ t, c }) => (
                <tr key={t.id}>
                  <td><span className="pn">{t.nombre}</span>{n0(c?.dias_apoyo) > 0 && n0(c?.dias_principal) > 0 && <span className="pf">base proporcional: {c.dias_apoyo} días de apoyo y {c.dias_principal} de principal</span>}</td>
                  <td className="r">{c ? `${c.turnos_comp ?? "–"}/${c.turnos_prog ?? "–"}` : "–"}</td>
                  <td className={`r ${n0(c?.fallos_mes) ? "down" : ""}`}>{c?.fallos_mes ?? "–"}</td>
                  <td className="r">{c ? <>{eur(c.importe_mensual, 2)}<span className="pf">{eur(c.base_mensual, 0)} × {pctTxt(c.pct_mensual)}</span></> : "–"}</td>
                  <td className="r">{c?.fallos_tray ?? "–"}</td>
                  <td className="r">{c ? <>{eur(c.importe_tray, 2)}<span className="pf">{eur(c.base_tray, 0)} × {pctTxt(c.pct_tray)}</span></> : "–"}</td>
                  <td className="r b">{c ? eur(c.total, 2) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="sub fuera">Prorrateo al 100 % (mes completo). Falta afinar el prorrateo de meses parciales y la media en vacaciones.</p>
    </div>
  );
}

function Horas({ equipo, refresco }) {
  const hoy = new Date();
  const [anio, setAnio] = useState(hoy.getFullYear()); const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [filas, setFilas] = useState(null);
  const [nueva, setNueva] = useState(false);
  const trab = useMemo(() => equipo.filter((u) => u.rol === "trabajadora" && u.activo), [equipo]);
  const nombreDe = useMemo(() => Object.fromEntries(equipo.map((u) => [u.id, u.nombre])), [equipo]);
  const mm = String(mes).padStart(2, "0");
  const cargar = useCallback(async () => {
    setFilas(null);
    try { setFilas(await sb.select("horas_extras", `select=*&fecha=gte.${anio}-${mm}-01&fecha=lte.${anio}-${mm}-${ultimoDia(anio, mes)}&order=fecha.asc`)); } catch (e) { setFilas([]); }
  }, [anio, mes, mm]);
  useEffect(() => { cargar(); }, [cargar, refresco]);
  const porPersona = Object.entries((filas || []).reduce((a, h) => { (a[h.usuario_id] ||= []).push(h); return a; }, {})).sort((a, b) => (nombreDe[a[0]] || "").localeCompare(nombreDe[b[0]] || ""));
  const total = (filas || []).reduce((s, h) => s + n0(h.horas), 0);
  const borrar = async (h) => { if (!window.confirm("¿Borrar estas horas?")) return; try { await sb.delete("horas_extras", `id=eq.${h.id}`); avisar("Horas borradas"); cargar(); } catch (e) { avisar("No se ha podido", "mal"); } };
  return (
    <div className="card">
      <div className="head">
        <div><h2>Horas extra de {MESES[mes - 1]} · {total.toLocaleString("es-ES")} h</h2><p className="sub">Registro manual por persona.</p></div>
        <div className="nav-sem"><SelMes anio={anio} mes={mes} onChange={(a, m) => { setAnio(a); setMes(m); }} /><button className="btn-p" onClick={() => setNueva(true)}>+ Añadir</button></div>
      </div>
      {!filas ? <p className="empty">Cargando…</p> : porPersona.length === 0 ? <p className="empty">No hay horas extra este mes.</p> : (
        <div className="horas-grid">
          {porPersona.map(([uid, hs]) => (
            <div key={uid} className="horas-p">
              <h3><Avatar nombre={nombreDe[uid]} size={26} />{nombreDe[uid] || "—"}<b>{hs.reduce((s, h) => s + n0(h.horas), 0).toLocaleString("es-ES")} h</b></h3>
              <ul className="pq-l">{hs.map((h) => <li key={h.id}><span>{fechaCorta(h.fecha)}{h.nota && <span className="pf">{h.nota}</span>}</span><span className="der"><b>{n0(h.horas).toLocaleString("es-ES")} h</b><button className="x" onClick={() => borrar(h)} aria-label="Borrar">×</button></span></li>)}</ul>
            </div>
          ))}
        </div>
      )}
      {nueva && <NuevasHoras trab={trab} anio={anio} mes={mes} onClose={() => setNueva(false)} onGuardar={async (row) => {
        try { await sb.insert("horas_extras", row); avisar("Horas añadidas"); setNueva(false); cargar(); } catch (e) { avisar("No se ha podido guardar", "mal"); }
      }} />}
    </div>
  );
}

function NuevasHoras({ trab, anio, mes, onClose, onGuardar }) {
  const mm = String(mes).padStart(2, "0");
  const hoy = hoyStr();
  const def = hoy.startsWith(`${anio}-${mm}`) ? hoy : `${anio}-${mm}-01`;
  const [uid, setUid] = useState(""); const [fecha, setFecha] = useState(def); const [horas, setHoras] = useState(""); const [nota, setNota] = useState("");
  const h = parseFloat(String(horas).replace(",", "."));
  return (
    <Panel titulo="Añadir horas extra" onClose={onClose}
      pie={<button className="btn-p" disabled={!uid || !(h > 0) || !fecha} onClick={() => onGuardar({ usuario_id: uid, fecha, horas: h, nota: nota.trim() || null })}>Guardar</button>}>
      <label className="campo">Persona<select value={uid} onChange={(e) => setUid(e.target.value)}><option value="">Elegir…</option>{trab.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
      <div className="fila-campos">
        <label className="campo">Fecha<input type="date" value={fecha} min={`${anio}-${mm}-01`} max={`${anio}-${mm}-${ultimoDia(anio, mes)}`} onChange={(e) => setFecha(e.target.value)} /></label>
        <label className="campo">Horas<input type="number" step="0.5" min="0" value={horas} onChange={(e) => setHoras(e.target.value)} placeholder="2" /></label>
      </div>
      <label className="campo">Motivo<input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Opcional" /></label>
    </Panel>
  );
}
