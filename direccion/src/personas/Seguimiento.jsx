// Personas · Seguimiento (#202): cuatro pestañas y ninguna subpestaña.
// «Decisiones» (todo lo que espera a dirección) · «Turnos» (cierres, verificación y proveedores) ·
// «Tareas» (por tarea, por persona y por equipo) · «Expedientes» (por persona; desde aquí se amonesta).
import { useEffect, useMemo, useState, useCallback } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { TareasEquipo } from "./TareasEquipo.jsx";
import { Decisiones, cargarDecisiones, TIPOS } from "./Decisiones.jsx";
import { Expedientes } from "./Expedientes.jsx";
import { MediasPartes, mediasDe } from "./MediasPartes.jsx"; // #268
import { Pestanas, useEquipo, hoyStr, masDias, fechaCorta, Cargando, Avatar, hace, n0, Panel } from "../ui.jsx";
import { eur } from "../fmt.js";

// Rutas: personas/seguimiento/<vista>[:detalle]. Las de antes siguen funcionando y caen en su sitio nuevo:
// cierres → turnos · incidencias → decisiones (verificaciones) · disciplina → decisiones · tareas-extra[:texto] → tareas (por tarea)
// tareas-equipo → tareas (por equipo). Los filtros de la bandeja: decisiones:verif, decisiones:sin_cerrar…
export function leerSub(sub) {
  const s = String(sub || "");
  const [v, ...resto] = s.split(":"); const det = resto.join(":") || null;
  if (v === "tareas-extra") return { vista: "tareas", modo: "tarea", tarea: det };
  if (v === "tareas-equipo") return { vista: "tareas", modo: "equipo", tarea: null };
  if (v === "tareas") return { vista: "tareas", modo: ["tarea", "persona", "equipo"].includes(det) ? det : "tarea", tarea: null };
  if (v === "cierres" || v === "turnos") return { vista: "turnos" };
  if (v === "incidencias") return { vista: "decisiones", filtro: "verif" };
  if (v === "disciplina" || v === "decisiones" || !v) return { vista: "decisiones", filtro: TIPOS.some((t) => t.id === det) ? det : "" };
  if (v === "expedientes") return { vista: "expedientes" };
  return { vista: "decisiones", filtro: "" };
}

export function Seguimiento({ sub }) {
  const ini = leerSub(sub);
  const [vista, setVista] = useState(ini.vista);
  const [filtro, setFiltro] = useState(ini.filtro || "");
  const [modo, setModo] = useState(ini.modo || "tarea");
  const [tareaFoco, setTareaFoco] = useState(ini.tarea || null);
  const [cierreFoco, setCierreFoco] = useState(null);
  const [cuenta, setCuenta] = useState(null);
  useEffect(() => { cargarDecisiones().then((l) => setCuenta(l.length)).catch(() => {}); }, []);
  useEffect(() => { const x = leerSub(sub); setVista(x.vista); setFiltro(x.filtro || ""); if (x.modo) setModo(x.modo); setTareaFoco(x.tarea || null); }, [sub]);
  const abrirCierre = (c) => { setCierreFoco(c); setVista("turnos"); };
  const onCuenta = useCallback((n) => setCuenta(n), []);
  return (
    <>
      <div className="barra-sec">
        <Pestanas valor={vista} onChange={(v) => { setVista(v); setCierreFoco(null); }} etiqueta="Seguimiento" opciones={[
          { id: "decisiones", label: "Decisiones", n: cuenta }, { id: "turnos", label: "Turnos" }, { id: "tareas", label: "Tareas" }, { id: "expedientes", label: "Expedientes" },
        ]} />
      </div>
      {vista === "decisiones" && <Decisiones filtro={filtro} setFiltro={setFiltro} onCuenta={onCuenta} />}
      {vista === "turnos" && <Cierres foco={cierreFoco} quitarFoco={() => setCierreFoco(null)} />}
      {vista === "tareas" && <Tareas modo={modo} setModo={setModo} tareaFoco={tareaFoco} onAbrirCierre={abrirCierre} />}
      {vista === "expedientes" && <Expedientes />}
    </>
  );
}

// «Tareas»: las tres vistas que antes eran tres pestañas. El periodo manda en «por tarea» y «por persona»;
// «por equipo» sigue yendo por meses, como hasta ahora.
const PERIODOS_T = [{ id: "7", label: "7 días" }, { id: "30", label: "30 días" }, { id: "90", label: "3 meses" }];
function Tareas({ modo, setModo, tareaFoco, onAbrirCierre }) {
  const [dias, setDias] = useState("30");
  return (
    <>
      <div className="filtros-linea">
        <Pestanas valor={modo} onChange={setModo} etiqueta="Vista" opciones={[{ id: "tarea", label: "Por tarea" }, { id: "persona", label: "Por persona" }, { id: "equipo", label: "Por equipo" }]} />
        {modo !== "equipo" && <Pestanas valor={dias} onChange={setDias} etiqueta="Periodo" opciones={PERIODOS_T} />}
      </div>
      {modo === "tarea" && <TareasExtra dias={dias} inicial={tareaFoco} onAbrirCierre={onAbrirCierre} />}
      {modo === "persona" && <Incidencias dias={dias} />}
      {modo === "equipo" && <TareasEquipo />}
    </>
  );
}

// #199: tareas que la principal pasó al apoyo al cerrar
const porValorar = (x) => (x.estado === "no_hecha" || x.estado === "sin_cerrar") && !x.valoracion;
const horaDe = (ts) => new Date(ts).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
function resultadoTraspaso(x) {
  if (x.estado === "hecha") return `hecha a las ${horaDe(x.cerrado_en)}`;
  if (x.estado === "no_hecha" && x.a_medias) return `a medias (${horaDe(x.cerrado_en)})`;
  if (x.estado === "no_hecha") return `no hecha (${horaDe(x.cerrado_en)})`;
  if (x.estado === "sin_cerrar") return "sin cerrar";
  return "todavía puede cerrarla";
}

// #202: quién se queda con una tarea pasada al apoyo que quedó sin hacer (se decide en «Decisiones»)
function cuentaTxt(x, nombreDe) {
  const c = x.cuenta_a || (x.valoracion === "repercute" ? "apoyo" : x.valoracion === "no_repercute" ? "nadie" : null);
  if (c === "principal") return "Dirección: cuenta a la principal";
  if (c === "apoyo") return `Dirección: cuenta a ${nombreDe[x.apoyo_id] || "la persona de apoyo"}`;
  if (c === "nadie") return "Dirección: no cuenta a nadie";
  return "Pendiente de decidir en «Decisiones»";
}
const VERIF_TXT = { verificado: ["✓ verificado", "ok"], fallo: ["✗ sin verificar", "mal"], exento_venta: ["— domingo de mucha venta", ""], sin_responsable: ["— nadie fichado en la ventana", ""], pendiente: ["… por revisar", ""], abierta: ["… puede verificarse", ""] };
const horaMad = (ts) => new Date(ts).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
function Verif({ i }) {
  if (!i) return <span className="vf">—</span>;
  const [t, cls] = VERIF_TXT[i.verif] || ["—", ""];
  return <span className={`vf ${cls}`}>{t}{i.verif === "verificado" && i.verif_en ? ` · ${horaMad(i.verif_en)}` : ""}{i.verif === "fallo" && i.responsable ? <small>fallo a {i.responsable}</small> : null}{i.verif === "exento_venta" && i.venta_franja != null ? <small>{eur(i.venta_franja)} de 15 a 17</small> : null}</span>;
}
// Bocadillo con los proveedores del turno: al pasar el ratón o al tocarlo en el móvil
function Provs({ i, k, abierto, setAbierto }) {
  const l = (i && i.proveedores) || null;
  if (!l) return <span className="pv">—</span>;
  if (l.length === 0) return <span className="pv">Ninguno</span>;
  return (
    <span className="pv con-boc" onMouseEnter={() => setAbierto(k)} onMouseLeave={() => setAbierto(null)}
      onClick={(e) => { e.stopPropagation(); setAbierto(abierto ? null : k); }}>
      <u>{l.length} {l.length === 1 ? "proveedor" : "proveedores"}</u>
      {abierto && <span className="bocadillo" role="tooltip">{l.map((p) => <span key={p.id}><b>{p.proveedor}</b> {p.hora}</span>)}</span>}
    </span>
  );
}

// #201: estado de cada tarea del cierre (los cierres anteriores solo tienen hecha / no hecha)
const estDe = (i) => i.estado || (i.hecha ? "hecha" : "no_hecha");
const EST = {
  hecha: { ico: "✓", cls: "hecha", txt: "Hecha" },
  a_medias: { ico: "½", cls: "medias", txt: "A medias" },
  no_procedia: { ico: "–", cls: "noproc", txt: "No procedía" },
  no_hecha: { ico: "✗", cls: "no", txt: "No hecha" },
};
function cuentaEstados(items) {
  const r = { hecha: 0, a_medias: 0, no_procedia: 0, no_hecha: 0 };
  (items || []).forEach((i) => { r[estDe(i)]++; });
  r.cuentan = r.hecha + r.a_medias + r.no_hecha; // «No procedía» no cuenta en el porcentaje
  return r;
}
const pctDe = (e) => (e.cuentan ? Math.round((e.hecha / e.cuentan) * 100) : null);

// #222: hora a la que se hizo la tarea (solo las que la piden, p. ej. «Limpieza del suelo»)
const horaTareaDe = (i) => { const h = i && i.horas && i.horas[0] && i.horas[0].hora; return h ? String(h).slice(0, 5) : null; };

// #223: paqueterías marcadas en «Picar paquetería»
function paqTarea(i) {
  const d = i && i.paq && i.paq[0] && i.paq[0].detalle; if (!Array.isArray(d)) return null;
  const pic = d.filter(x => x.estado === "picada").map(x => x.nombre), fal = d.filter(x => x.estado === "falta").map(x => x.nombre);
  return <small>Paqueterías · picadas: {pic.join(", ") || "ninguna"}{fal.length ? ` · faltaban: ${fal.join(", ")}` : ""}</small>;
}

// #224: observaciones de cada tarea (en las pasadas al apoyo pueden dejarla la principal y el apoyo)
function obsTarea(i, nombreDe) {
  const l = (i && i.obs) || []; if (!l.length) return null;
  return l.map((o, k) => <small key={`obs${k}`}>Observación{l.length > 1 || (nombreDe && i.apoyo_id) ? ` de ${(nombreDe && nombreDe[o.autor_id]) || "—"}` : ""}: “{o.texto}”</small>);
}

// #225: resultado de la verificación del turno siguiente, tarea a tarea
const VERIF_TAREA = { bien: "Verificación: bien", no_estaba: "Verificación: no estaba hecha", si_procedia: "Verificación: sí procedía" };
function verifTarea(inf, i) {
  const r = inf && inf.verif_tareas && inf.verif_tareas[String(i.id)];
  if (r) return <small style={{ color: r === "bien" ? "var(--ok, #2D8B4E)" : "var(--bad, #C44D3F)", fontWeight: 600 }}>{VERIF_TAREA[r]}</small>;
  if (inf && inf.verif === "verificado" && inf.verif_una_a_una === false && estDe(i) === "hecha") return <small>Verificado sin marcar tarea a tarea (antes del cambio)</small>;
  return null;
}

// #265: la verificación parte por parte de una tarea (comprobaciones de la ficha que valía ese turno)
const partesDe = (inf, i) => { const v = inf && inf.verif_partes && inf.verif_partes[String(i.id)]; return v && Array.isArray(v.partes) && v.partes.length ? v.partes : null; };
const nMalDe = (inf, i) => (partesDe(inf, i) || []).filter((p) => p && p.ok === false).length;
function PartesTarea({ inf, i, fotos, verGrande }) {
  const l = partesDe(inf, i);
  if (!l) return <div className="partes-verif"><small>Sin verificación por partes</small></div>;
  const incId = inf && inf.verif_inc && inf.verif_inc[String(i.id)];
  const fo = incId ? fotos[incId] : null; // undefined = cargando · "error" · { partes }
  return (
    <ul className="partes-verif">
      {l.map((p, k) => {
        if (p.ok !== false) return <li key={k} className="bien">{p.comprobacion}</li>;
        const det = fo && fo.partes ? fo.partes.find((x) => x.comprobacion === p.comprobacion) : null;
        const fs = (det && det.fotos) || [];
        const com = p.comentario || (det && det.comentario);
        return (
          <li key={k} className="mal">
            <b>✗ {p.comprobacion}</b>
            {com && <small>“{com}”</small>}
            {incId && (fo === undefined ? <small>Cargando fotos…</small> : fo === "error" ? <small>No se han podido cargar las fotos</small> : fs.length > 0 ? (
              <div className="partes-fotos">{fs.map((u, j) => <button key={j} type="button" onClick={(e) => { e.stopPropagation(); verGrande({ url: u, titulo: p.comprobacion }); }}><img src={u} alt={`Foto ${j + 1} de ${p.comprobacion}`} loading="lazy" /></button>)}</div>
            ) : <small>Sin fotos</small>)}
          </li>
        );
      })}
    </ul>
  );
}

const PERIODOS = [{ id: "7", label: "7 días" }, { id: "30", label: "30 días" }, { id: "90", label: "90 días" }];

// #272: en «Revisión de caducidades», a qué hora se envió y qué productos se reportaron
function caducTarea(cd, i) {
  if (!cd || !/^revisi[oó]n de caducidades/i.test(i.tarea_texto || "")) return null;
  const l = cd.productos || [];
  return <>
    {cd.envio && <small>Enviada en el momento a las {cd.envio.hora}{cd.envio.quien ? ` por ${cd.envio.quien}` : ""}</small>}
    {l.length === 0 ? (cd.envio ? <small>Sin productos reportados</small> : null) : l.map((p, k) => <small key={k}>· {p.observacion} — {p.con_pegatina ? "con pegatina" : "sin pegatina"} · {p.hora}{p.quien ? ` · ${p.quien}` : ""}{p.decisiones ? " · a Decisiones" : ""}</small>)}
  </>;
}

function Cierres({ foco, quitarFoco }) {
  const hoy = hoyStr();
  const { equipo } = useEquipo();
  const [dias, setDias] = useState("7");
  const [uid, setUid] = useState("");
  const [filas, setFilas] = useState(null);
  const [abierto, setAbierto] = useState(null);
  const [info, setInfo] = useState({});
  const [bocadillo, setBocadillo] = useState(null);
  const [tareaAb, setTareaAb] = useState(null); // #265: tarea desplegada («cierre-item»)
  const [fotosInc, setFotosInc] = useState({}); // #265: fotos de cada incidencia, se cargan al desplegar
  const [fotoGrande, setFotoGrande] = useState(null);
  const [caduc, setCaduc] = useState({}); // #272: revisión de caducidades (hora de envío y productos) por cierre
  const abrirTarea = (c, i) => {
    const k = `${c.id}-${i.id}`;
    if (tareaAb === k) { setTareaAb(null); return; }
    setTareaAb(k);
    const inf = info[c.id]; const incId = inf && inf.verif_inc && inf.verif_inc[String(i.id)];
    if (incId && fotosInc[incId] === undefined) {
      sb.fn("incidencias", { action: "detalle", id: incId })
        .then((r) => setFotosInc((m) => ({ ...m, [incId]: { partes: Array.isArray(r.partes) ? r.partes : [] } })))
        .catch(() => setFotosInc((m) => ({ ...m, [incId]: "error" })));
    }
  };
  const cargar = useCallback(async () => {
    setFilas(null);
    const q = "select=*,items:cierre_items(id,tarea_texto,hecha,justificacion,estado,origen_item_id,horas:cierre_horas(hora),paq:cierre_paqueterias(detalle),medias:cierre_medias_partes(comprobaciones,hechas,comentario),obs:cierre_observaciones(texto,autor_id)),extras:cierre_tareas_extra(texto,obs:cierre_observaciones(texto,autor_id)),traspasos:cierre_traspasos(id,tarea_texto,apoyo_id,estado,a_medias,justificacion,cerrado_en,valoracion,cuenta_a,horas:cierre_horas(hora),paq:cierre_paqueterias(detalle),medias:cierre_medias_partes(comprobaciones,hechas,comentario),obs:cierre_observaciones(texto,autor_id)),caja:cierres_caja(caja1_efectivo,caja1_tarjeta,caja2_efectivo,caja2_tarjeta,tickets:facturas_proveedores(proveedor,importe,caja))&order=fecha.desc,completado_en.desc"
      + (foco ? `&id=eq.${foco.cierre_id}` : (uid ? `&usuario_id=eq.${uid}` : "") + `&fecha=gte.${masDias(hoy, -(Number(dias) - 1))}`);
    try {
      const r = await sb.select("cierres_turno", q); setFilas(r); if (foco && r[0]) setAbierto(r[0].id);
      // #202: verificación del turno siguiente y proveedores del turno (si falla, la fila sale con «—»)
      setInfo({});
      setCaduc({});
      if (r.length) sb.rpc("seg_caducidades_cierres", { p_ids: r.map((c) => c.id) }).then((l) => setCaduc(Object.fromEntries((l || []).map((x) => [x.cierre_id, x])))).catch(() => {});
      if (r.length) sb.rpc("seg_turnos_info", { p_ids: r.map((c) => c.id) }).then((l) => setInfo(Object.fromEntries((l || []).map((x) => [x.cierre_id, x])))).catch(() => {});
    } catch (e) { setFilas([]); }
  }, [dias, uid, hoy, foco]);
  useEffect(() => { cargar(); }, [cargar]);
  const nombreDe = useMemo(() => Object.fromEntries((equipo || []).map((u) => [u.id, u.nombre])), [equipo]);
  const trab = (equipo || []).filter((u) => u.rol === "trabajadora" && !u.eventual);
  const tot = (filas || []).reduce((a, c) => { const e = cuentaEstados(c.items); a.n++; ["hecha", "a_medias", "no_procedia", "no_hecha", "cuentan"].forEach((k) => { a[k] += e[k]; }); a.extra += (c.extras || []).length; a.valorar += (c.traspasos || []).filter(porValorar).length; return a; }, { n: 0, hecha: 0, a_medias: 0, no_procedia: 0, no_hecha: 0, cuentan: 0, extra: 0, valorar: 0 });
  // #201: cuántas tareas de cada estado por persona (quien firmó el cierre)
  const porPersona = Object.values((filas || []).reduce((a, c) => {
    const k = c.usuario_id; const e = cuentaEstados(c.items);
    const x = (a[k] ||= { id: k, nombre: nombreDe[k] || "—", n: 0, hecha: 0, a_medias: 0, no_procedia: 0, no_hecha: 0, cuentan: 0 });
    x.n++; ["hecha", "a_medias", "no_procedia", "no_hecha", "cuentan"].forEach((q) => { x[q] += e[q]; });
    return a;
  }, {})).sort((a, b) => a.nombre.localeCompare(b.nombre));
  return (
    <>
      <div className="filtros-linea">
        {foco ? <button className="btn-l" onClick={quitarFoco}>‹ Ver todos los cierres</button> : <>
        <Pestanas valor={dias} onChange={setDias} etiqueta="Periodo" opciones={PERIODOS} />
        <select value={uid} onChange={(e) => setUid(e.target.value)} aria-label="Persona"><option value="">Todo el equipo</option>{trab.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select>
        </>}
      </div>
      {!filas ? <Cargando /> : (
        <div className="card">
          <div className="head">
            <div><h2>{tot.n} cierres</h2><p className="sub">{tot.cuentan ? `${pctDe(tot)} % de las tareas hechas · ${tot.a_medias} a medias · ${tot.no_hecha} no hechas · ${tot.no_procedia} no procedía (no cuentan)` : tot.no_procedia ? `${tot.no_procedia} no procedía` : "Sin tareas registradas"}{tot.extra ? ` · ${tot.extra} extra` : ""}{tot.valorar ? ` · ${tot.valorar} pasadas al apoyo por decidir` : ""}</p></div>
          </div>
          {porPersona.length > 0 && !foco && (
            <div className="tabla-scroll" style={{ overflowX: "auto", marginBottom: 14 }}>
              <table className="tabla-estados" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead><tr style={{ textAlign: "left", color: "var(--muted)" }}><th style={{ padding: "6px 8px" }}>Persona</th><th>Cierres</th><th>Hechas</th><th>A medias</th><th>No hechas</th><th>No procedía</th><th>% hechas</th></tr></thead>
                <tbody>
                  {porPersona.map((x) => (
                    <tr key={x.id} style={{ borderTop: "1px solid var(--line, #eee)" }}>
                      <td style={{ padding: "6px 8px" }}><b>{x.nombre}</b></td><td>{x.n}</td><td>{x.hecha}</td><td>{x.a_medias}</td><td>{x.no_hecha}</td><td>{x.no_procedia}</td><td>{pctDe(x) == null ? "—" : `${pctDe(x)} %`}</td>
                    </tr>))}
                </tbody>
              </table>
              <p className="sub" style={{ marginTop: 6 }}>Por quien firmó el cierre. «No procedía» no cuenta en el porcentaje; «A medias» cuenta como no hecha para quien la deja, sin restar plus.</p>
            </div>
          )}
          {filas.length === 0 ? <p className="empty">No hay cierres en este periodo.</p> : (
            <ul className="cierres con-info">
              <li className="cierre-cab" aria-hidden="true"><span>Día</span><span>Quién cerró</span><span>Tareas</span><span>Verificación</span><span>Proveedores</span><span className="v">Ventas</span><span></span></li>
              {filas.map((c) => {
                const it = c.items || []; const est = cuentaEstados(it); const hechas = est.hecha; const ex = c.extras || []; const tr = c.traspasos || [];
                const caja = c.caja && c.caja[0];
                const ventas = caja ? n0(caja.caja1_efectivo) + n0(caja.caja1_tarjeta) + n0(caja.caja2_efectivo) + n0(caja.caja2_tarjeta) : null;
                // #264: «Ventas» = ventas del turno según el TPV (mismo cálculo que en Decisiones); el recuento de caja queda solo en el detalle
                const inf = info[c.id];
                const tpv = inf && inf.ventas_tpv != null ? Number(inf.ventas_tpv) : null;
                const tpvTxt = !inf ? "—" : tpv != null ? eur(tpv) : "Sin datos de TPV";
                const open = abierto === c.id;
                return (
                  <li key={c.id} className={open ? "abierto" : ""}>
                    <button className="cierre-fila" onClick={() => setAbierto(open ? null : c.id)} aria-expanded={open}>
                      <span className="f">{fechaCorta(c.fecha)}<small>{c.turno}</small></span>
                      <span className="p"><Avatar nombre={nombreDe[c.usuario_id]} size={24} />{nombreDe[c.usuario_id] || "—"}</span>
                      <span className={`t ${hechas < est.cuentan ? "mal" : "ok"}`}>{it.length ? `${hechas}/${est.cuentan} tareas` : "—"}{est.a_medias > 0 && <em className="extra-n" title={`${est.a_medias} a medias`}>½{est.a_medias}</em>}{est.no_procedia > 0 && <em className="extra-n" title={`${est.no_procedia} no procedía`}>–{est.no_procedia}</em>}{ex.length > 0 && <em className="extra-n" title={`${ex.length} tareas extra`}>+{ex.length}</em>}{tr.length > 0 && <em className="extra-n" title={`${tr.length} pasadas al apoyo`}>→{tr.length}</em>}</span>
                      <Verif i={info[c.id]} />
                      <Provs i={info[c.id]} k={c.id} abierto={bocadillo === c.id} setAbierto={setBocadillo} />
                      <span className="v">{tpvTxt}</span>
                      <span className="nota">{c.notas ? "📝" : ""}</span>
                    </button>
                    {open && (
                      <div className="cierre-det">
                        {inf && (
                          <dl className="kv">
                            <dt>Ventas del turno (TPV)</dt><dd>{tpv != null ? eur(tpv, 2) : "Sin datos de TPV"}</dd>
                          </dl>
                        )}
                        {caja && (
                          <dl className="kv">
                            <dt>Caja 1 · efectivo / tarjeta</dt><dd>{eur(caja.caja1_efectivo, 2)} / {eur(caja.caja1_tarjeta, 2)}</dd>
                            <dt>Caja 2 · efectivo / tarjeta</dt><dd>{eur(caja.caja2_efectivo, 2)} / {eur(caja.caja2_tarjeta, 2)}</dd>
                            <dt>Recuento de caja (total)</dt><dd>{eur(ventas, 2)}</dd>
                            {(caja.tickets || []).length > 0 && <><dt>Pagado a proveedores desde la caja</dt><dd>{eur((caja.tickets || []).reduce((s, t) => s + n0(t.importe), 0), 2)}<em>{caja.tickets.map((t) => t.proveedor).join(", ")}</em></dd></>}
                          </dl>
                        )}
                        {it.length > 0 && (
                          <ul className="checklist ver">
                            {it.map((i, k) => { const e = EST[estDe(i)]; const nMal = nMalDe(info[c.id], i); const ab = tareaAb === `${c.id}-${i.id}`; return <li key={k} className={`${e.cls} tarea-desp${ab ? " ab" : ""}`} role="button" tabIndex={0} aria-expanded={ab} onClick={() => abrirTarea(c, i)} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); abrirTarea(c, i); } }}><span>{e.ico}</span><div>{i.tarea_texto}{horaTareaDe(i) && ` · hecha · ${horaTareaDe(i)}`}{nMal > 0 && <em className="partes-mal-n">{nMal === 1 ? "1 parte mal" : `${nMal} partes mal`}</em>}{i.origen_item_id ? <small>Venía a medias del turno anterior</small> : null}{e.cls === "medias" && (mediasDe(i) ? <MediasPartes p={mediasDe(i)} /> : <small>A medias · queda: “{i.justificacion}”</small>)}{paqTarea(i)}{caducTarea(caduc[c.id], i)}{e.cls === "noproc" && <small>No procedía</small>}{e.cls === "no" && i.justificacion && <small>“{i.justificacion}”</small>}{obsTarea(i)}{verifTarea(info[c.id], i)}{ab && <PartesTarea inf={info[c.id]} i={i} fotos={fotosInc} verGrande={setFotoGrande} />}</div></li>; })}
                          </ul>
                        )}
                        {it.length > 0 && <p className="sub resumen-cierre">{hechas} hechas · {est.a_medias} a medias · {est.no_hecha} no hechas · {est.no_procedia} no procedía{ex.length ? ` · +${ex.length} extra` : ""}</p>}
                        {tr.length > 0 && (
                          <>
                            <h3 className="sub-tit">Pasadas al apoyo</h3>
                            <p className="sub">No cuentan ni como hechas ni como no hechas para {nombreDe[c.usuario_id] || "la principal"}.</p>
                            <ul className="checklist ver">
                              {tr.map((x) => (
                                <li key={x.id} className={x.estado === "hecha" ? "hecha" : x.estado === "pendiente" ? "" : "no"}>
                                  <span>{x.estado === "hecha" ? "✓" : x.estado === "pendiente" ? "…" : "✗"}</span>
                                  <div>
                                    {x.tarea_texto}{horaTareaDe(x) && ` · hecha · ${horaTareaDe(x)}`}
                                    {paqTarea(x)}
                                    {obsTarea(x, nombreDe)}
                                    <small>Pasada a {nombreDe[x.apoyo_id] || "la persona de apoyo"} · {resultadoTraspaso(x)}</small>
                                    {x.estado === "no_hecha" && (mediasDe(x) ? <MediasPartes p={mediasDe(x)} /> : x.justificacion && <small>“{x.justificacion}”</small>)}
                                    {(x.estado === "no_hecha" || x.estado === "sin_cerrar") && <small>{cuentaTxt(x, nombreDe)}</small>}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </>
                        )}
                        {ex.length > 0 && (
                          <>
                            <h3 className="sub-tit">Tareas extra</h3>
                            <ul className="checklist ver">
                              {ex.map((x, k) => <li key={k} className="hecha extra"><span>+</span><div>{x.texto}{obsTarea(x)}</div></li>)}
                            </ul>
                          </>
                        )}
                        {c.notas && <p className="nota-txt">{c.notas}</p>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {fotoGrande && (
        <Panel titulo={fotoGrande.titulo} onClose={() => setFotoGrande(null)}>
          <img className="foto-inc" src={fotoGrande.url} alt={`Foto de ${fotoGrande.titulo}`} />
        </Panel>
      )}
    </>
  );
}

function Incidencias({ dias }) {
  const [lista, setLista] = useState(null);
  const [quien, setQuien] = useState("");
  const [foto, setFoto] = useState(null);
  useEffect(() => { sb.fn("incidencias", { action: "listar" }).then((r) => setLista(r.incidencias || [])).catch(() => setLista([])); }, []);
  if (!lista) return <Cargando />;
  const desde = Date.now() - Number(dias) * 86400000;
  const per = lista.filter((x) => new Date(x.creado_en).getTime() >= desde);
  const ranking = Object.values(per.reduce((a, x) => { const k = x.cerrado_por || "?"; (a[k] ||= { id: k, nombre: x.cerrado_por_nombre || "—", n: 0 }).n++; return a; }, {})).sort((a, b) => b.n - a.n);
  const max = ranking[0]?.n || 1;
  const vis = per.filter((x) => !quien || x.cerrado_por === quien);
  const verFoto = async (x) => {
    setFoto({ x, url: null });
    try { const r = await sb.fn("incidencias", { action: "detalle", id: x.id }); setFoto({ x, url: (r.fotos && r.fotos[0]) || r.foto || "" }); } catch (e) { setFoto({ x, url: "" }); }
  };
  return (
    <>
      {quien && <div className="filtros-linea"><button className="btn-l" onClick={() => setQuien("")}>Quitar filtro</button></div>}
      <div className="grid sin-margen">
        <div className="card c5">
          <h2>Quién deja tareas sin hacer</h2>
          <p className="sub">Tareas que la compañera del turno siguiente marcó como no hechas · pulsa para filtrar</p>
          {ranking.length === 0 ? <p className="empty">Nada en este periodo ✓</p> : (
            <ul className="ranking-barras">
              {ranking.map((r) => (
                <li key={r.id}><button className={quien === r.id ? "sel" : ""} onClick={() => setQuien(quien === r.id ? "" : r.id)}>
                  <span className="n">{r.nombre}</span><span className="b"><i style={{ width: `${(r.n / max) * 100}%` }} /></span><b>{r.n}</b>
                </button></li>
              ))}
            </ul>
          )}
        </div>
        <div className="card c7">
          <h2>{vis.length} tareas sin hacer</h2>
          <ul className="incidencias">
            {vis.map((x) => (
              <li key={x.id}>
                <div className="i-t"><b>{x.tarea_texto}</b><span className="pf">{fechaCorta(x.fecha)} · turno de {x.turno} · lo dejó {x.cerrado_por_nombre || "—"} · avisó {x.reportado_por_nombre || "—"} · {hace(x.creado_en)}</span>{x.comentario && <span className="i-c">“{x.comentario}”</span>}</div>
                <button className="btn-l" onClick={() => verFoto(x)}>Foto</button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {foto && (
        <Panel titulo={foto.x.tarea_texto} sub={fechaCorta(foto.x.fecha)} onClose={() => setFoto(null)}>
          {foto.url === null ? <p className="empty">Cargando foto…</p> : foto.url ? <img className="foto-inc" src={foto.url} alt={`Foto de ${foto.x.tarea_texto}`} /> : <p className="empty">Sin foto.</p>}
        </Panel>
      )}
    </>
  );
}

// #56 · Tareas extra apuntadas en los cierres: agrupadas por texto, repetidas y detalle
const dondeTurno = (m, t) => (m && t ? "mañana y tarde" : m ? "mañana" : t ? "tarde" : "—");

function TareasExtra({ dias, inicial, onCambio, onAbrirCierre }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [detalle, setDetalle] = useState(inicial ? { clave: inicial } : null);
  const pDias = dias === "todo" ? null : Number(dias);
  const cargar = useCallback(async () => {
    setDatos(null); setError("");
    try { setDatos(await sb.rpc("tareas_extra_resumen", { p_dias: pDias })); } catch (e) { setError("No se han podido cargar las tareas extra."); setDatos({ lista: [], repiten: 0 }); }
  }, [pDias]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { if (inicial) setDetalle({ clave: inicial }); }, [inicial]);
  if (!datos) return <Cargando />;
  const lista = datos.lista || [];
  return (
    <>
      {datos.repiten > 0 && <p className="aviso-repite">{datos.repiten === 1 ? "1 tarea se repite" : `${datos.repiten} tareas se repiten`} · 3 veces o más en los últimos 30 días</p>}
      <div className="card">
        <div className="head"><div><h2>{lista.length} {lista.length === 1 ? "tarea extra" : "tareas extra"}</h2><p className="sub">Lo que las trabajadoras apuntan al cerrar el turno y no está en la lista · pulsa una para ver el detalle</p></div></div>
        {error && <p className="empty">{error}</p>}
        {!error && lista.length === 0 ? <p className="empty">No se ha apuntado ninguna tarea extra en este periodo.</p> : (
          <ul className="te-lista">
            {lista.map((t) => (
              <li key={t.clave}>
                <button className={t.se_repite ? "repite" : ""} onClick={() => setDetalle({ clave: t.clave })}>
                  <span className="te-txt"><b>{t.texto}</b><small>{t.personas} {t.personas === 1 ? "persona" : "personas"} · suele ser de {dondeTurno(t.manana, t.tarde)}</small></span>
                  {t.se_repite && <span className="chip-mal">Se repite</span>}
                  <span className="te-n"><b>{t.veces}</b><small>{t.veces === 1 ? "vez" : "veces"}</small></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {detalle && <DetalleExtra clave={detalle.clave} pDias={pDias} onClose={() => setDetalle(null)} onRevisada={() => { cargar(); onCambio && onCambio(); }} onAbrirCierre={(c) => { setDetalle(null); onAbrirCierre(c); }} />}
    </>
  );
}

function DetalleExtra({ clave, pDias, onClose, onRevisada, onAbrirCierre }) {
  const [d, setD] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const cargar = useCallback(async () => {
    try { setD(await sb.rpc("tareas_extra_detalle", { p_clave: clave, p_dias: pDias })); } catch (e) { setD({ error: true }); }
  }, [clave, pDias]);
  useEffect(() => { cargar(); }, [cargar]);
  const revisar = async () => {
    setGuardando(true);
    try { await sb.rpc("tareas_extra_revisar", { p_clave: clave }); await cargar(); onRevisada(); } catch (e) { /* noop */ }
    setGuardando(false);
  };
  const titulo = d && d.texto ? d.texto : "Tarea extra";
  return (
    <Panel titulo={titulo} sub={d && !d.error ? (pDias ? `En el periodo elegido` : "Desde el principio") : undefined} onClose={onClose}
      pie={d && !d.error && d.veces > 0 ? (d.se_repite
        ? <button className="btn-p" onClick={revisar} disabled={guardando}>{guardando ? "Guardando…" : "Marcar como revisada"}</button>
        : <p className="sub">{d.revisada_en ? `Revisada ${hace(d.revisada_en)}. Si se vuelve a apuntar 3 veces en 30 días, saldrá otra vez como «Se repite».` : "No se repite: menos de 3 veces en los últimos 30 días."}</p>) : null}>
      {!d ? <Cargando /> : d.error ? <p className="empty">No se ha podido cargar el detalle.</p> : d.veces === 0 ? <p className="empty">No hay cierres con esta tarea en el periodo elegido.</p> : (
        <>
          {d.se_repite && <p className="aviso-repite">Se repite: {d.veces_30} veces en los últimos 30 días</p>}
          <dl className="kv">
            <dt>Veces</dt><dd>{d.veces}</dd>
            <dt>Personas</dt><dd>{d.personas}</dd>
            <dt>Por turno</dt><dd>Mañana {d.manana} · Tarde {d.tarde}</dd>
          </dl>
          <h3 className="sub-tit">Quién la hace</h3>
          <ul className="ranking-barras">
            {(d.quien || []).map((q) => (
              <li key={q.usuario_id}><div className="te-quien"><span className="n">{q.nombre}</span><span className="b"><i style={{ width: `${(q.veces / (d.quien[0]?.veces || 1)) * 100}%` }} /></span><b>{q.veces}</b></div></li>
            ))}
          </ul>
          <h3 className="sub-tit">Cierres</h3>
          <ul className="te-cierres">
            {(d.cierres || []).map((c) => (
              <li key={c.cierre_id}><button onClick={() => onAbrirCierre(c)}><span>{fechaCorta(c.fecha)} · {c.turno}</span><span>{c.nombre}</span><span aria-hidden="true">›</span></button></li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
