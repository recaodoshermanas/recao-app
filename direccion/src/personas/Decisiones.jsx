// #202 · Personas → Seguimiento → «Decisiones»: una sola bandeja con todo lo que espera a dirección.
// Cada tarjeta se responde con un botón. «Sí cuenta» emite el aviso con sus 48 h; si la trabajadora no alega,
// el fallo se anota solo (seg_auto_tick). Si alega, vuelve aquí como «Ha alegado». Las amonestaciones van en «Expedientes».
import { useEffect, useState, useCallback } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { Cargando, Panel, avisar, fechaCorta } from "../ui.jsx";
import { eur } from "../fmt.js";
import { MediasPartes } from "./MediasPartes.jsx"; // #268

export const TIPOS = [
  { id: "verif", label: "Verificaciones" },
  { id: "causa", label: "Tareas no hechas" },
  { id: "apoyo", label: "Al apoyo" },
  { id: "sin_cerrar", label: "Sin cerrar" },
  { id: "sin_verif", label: "Sin verificar" },
  { id: "alegado", label: "Han alegado" },
];
const ETIQ = { verif: "Verificación", causa: "Tarea no hecha", apoyo: "Pasadas al apoyo", sin_cerrar: "Turno sin cerrar", sin_verif: "Sin verificar", alegado: "Ha alegado" };
const PRISA_DIAS = 7;

const hoyMadrid = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
const diasHasta = (f, hoy) => Math.round((new Date(`${f}T12:00:00`) - new Date(`${hoy}T12:00:00`)) / 86400000);
const diaHora = (ts) => new Date(ts).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
const diaNum = (f) => { const p = String(f).slice(0, 10).split("-"); return `${p[2]}/${p[1]}`; };
const camaras = (pr, fecha) => (pr && pr.horario ? `de ${pr.horario.replace("–", " a ")} del ${diaNum(fecha)}` : `turno del ${diaNum(fecha)}`);

// #238: tres columnas por tipo. Las alegaciones van a la columna de su origen; lo que no es de ninguno de los
// tres tipos (turnos sin cerrar, sin verificar, alegaciones de esos avisos o manuales) va debajo, en «Otros avisos».
export const COLUMNAS = [
  { id: "verif", label: "Verificaciones" },
  { id: "causa", label: "Tareas no hechas" },
  { id: "apoyo", label: "Pasadas al apoyo" },
];
const ORIGEN_COL = { verificacion: "verif", causa: "causa", traspaso: "apoyo" };
export const columnaDe = (x) => (x.tipo === "alegado" ? ORIGEN_COL[x.origen] || "otros" : COLUMNAS.some((c) => c.id === x.tipo) ? x.tipo : "otros");

// Ordena por lo que se pasa antes: arriba lo que aún está en plazo, por días que le quedan;
// debajo lo que no tiene plazo o ya ha prescrito, lo más antiguo primero.
// #239: el plazo que cuenta es el de la falta mientras no ha prescrito y, después, el del plus (último día del mes del turno).
// «Corre prisa» = ese plazo se pasa en 7 días o menos.
export function ordenar(items, hoy) {
  const conDias = items.map((x) => {
    const diasFalta = x.vence ? diasHasta(x.vence, hoy) : null;
    const diasPlus = x.plus_hasta ? diasHasta(x.plus_hasta, hoy) : null;
    const vivos = [diasFalta, diasPlus].filter((d) => d != null && d >= 0);
    return { ...x, diasFalta, diasPlus, dias: vivos.length ? Math.min(...vivos) : diasFalta };
  });
  const vivo = (x) => x.dias != null && x.dias >= 0;
  return conDias.sort((a, b) => {
    if (vivo(a) !== vivo(b)) return vivo(a) ? -1 : 1;
    if (vivo(a)) return a.dias - b.dias || String(a.desde).localeCompare(String(b.desde));
    return String(a.fecha).localeCompare(String(b.fecha)) || String(a.desde).localeCompare(String(b.desde));
  }).map((x) => ({ ...x, prisa: vivo(x) && x.dias <= PRISA_DIAS }));
}

export async function cargarDecisiones() {
  const r = await sb.rpc("seg_decisiones", {});
  return (r && r.items) || [];
}

export function Decisiones({ onCuenta }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [fotos, setFotos] = useState(null);
  const [resol, setResol] = useState(null); // #266: { x, resultado } al mantener o quitar un fallo alegado
  const [motivo, setMotivo] = useState("");
  const cargar = useCallback(async () => {
    setError("");
    try { const l = await cargarDecisiones(); setItems(l); onCuenta && onCuenta(l.length); }
    catch (e) { setError("No se ha podido cargar la bandeja."); setItems([]); }
  }, [onCuenta]);
  useEffect(() => { cargar(); }, [cargar]);

  const quitar = (key) => setItems((l) => { const n = (l || []).filter((x) => x.key !== key); onCuenta && onCuenta(n.length); return n; });
  const hacer = async (x, fn, ok) => {
    setBusy(x.key);
    try { const r = await fn(); if (r && r.ok === false) throw new Error(r.error || "No se ha podido guardar"); avisar(ok); quitar(x.key); }
    catch (e) { avisar(e.message || "No se ha podido guardar", "error"); }
    setBusy("");
  };
  const disc = (action, extra) => sb.fn("disciplina", { action, ...extra });

  const acciones = {
    verif_si: (x) => hacer(x, () => disc("emitir_verificacion", { incidencia_id: x.id }), "Aviso enviado con sus 48 horas para alegar"),
    verif_no: (x) => hacer(x, () => disc("descartar_verificacion", { incidencia_id: x.id }), "Archivada: no se avisa a nadie"),
    causa_si: (x) => hacer(x, () => disc("revisar_causa", { cierre_item_id: x.id, decision: "rechazada" }), "Aviso enviado a las personas del turno con sus 48 horas"),
    causa_no: (x) => hacer(x, () => disc("revisar_causa", { cierre_item_id: x.id, decision: "validada" }), "Archivada: el motivo vale y no cuenta"),
    apoyo: (x, quien) => hacer(x, () => sb.rpc("seg_traspaso_decidir", { p_cierre_id: x.id, p_quien: quien }),
      quien === "nadie" ? "Guardado: no cuenta a nadie" : (quien === "apoyo" && x.apoyo_eventual) ? "Guardado. Es eventual: no lleva aviso ni plus" : `Aviso enviado ${quien === "principal" ? "a la principal" : "al apoyo"} con sus 48 horas`),
    reabrir: (x) => { if (!window.confirm(`Se reabre el cierre del turno de ${x.turno} del ${diaNum(x.fecha)}: a ${x.quien || "la principal"} le llega el aviso y tiene 48 horas para cerrarlo con la fecha original. Si lo cierra a tiempo, no hay fallo por no cerrar, pero la reapertura cuenta para la regla de 3 en 30 días. ¿Reabrir?`)) return; hacer(x, () => sb.rpc("reabrir_turno_cierre", { p_fecha: x.fecha, p_turno: x.turno }), "Turno reabierto: 48 horas para cerrarlo"); },
    dejar: (x) => hacer(x, () => disc("emitir_no_cierre", { fecha: x.fecha, turno: x.turno }), "Hecho: aviso a la principal con sus 48 horas"),
    visto: (x) => hacer(x, () => sb.rpc("seg_sin_verificar_visto", { p_fecha: x.fecha, p_turno: x.turno }), "Hecho"),
    // #266: mantener o quitar un fallo alegado abre la ventana con la alegación y el motivo (opcional) que leerá la trabajadora
    mantener: (x) => { setMotivo(""); setResol({ x, resultado: "confirmado" }); },
    quitarFallo: (x) => { setMotivo(""); setResol({ x, resultado: "sin_fallo" }); },
  };
  const confirmarResol = async () => {
    const { x, resultado } = resol;
    const nota = motivo.trim();
    setResol(null);
    await hacer(x, () => disc("resolver", { aviso_id: x.id, resultado, nota: nota || null }), resultado === "confirmado" ? "Fallo mantenido" : "Fallo quitado");
  };
  const verFotos = async (x) => {
    setFotos({ x, lista: null });
    try { const r = await sb.fn("incidencias", { action: "detalle", id: x.id }); setFotos({ x, lista: (r.fotos && r.fotos.length ? r.fotos : (r.foto ? [r.foto] : [])), partes: Array.isArray(r.partes) && r.partes.length ? r.partes : null }); }
    catch (e) { setFotos({ x, lista: [] }); }
  };

  if (!items) return <Cargando />;
  const hoy = hoyMadrid();
  const orden = ordenar(items, hoy);
  const de = (c) => orden.filter((x) => columnaDe(x) === c);
  const otros = de("otros");
  const props = { hoy, busy, acciones, verFotos };
  return (
    <>
      {error && <p className="empty">{error}</p>}
      {!error && (
        <>
          <div className="dec-cols">
            {COLUMNAS.map((c) => {
              const l = de(c.id);
              return (
                <section key={c.id} className={`dec-col c-${c.id}`} aria-label={`${c.label}: ${l.length}`}>
                  <h3 className="dec-col-cab"><span>{c.label}</span><span className="dec-col-n">{l.length}</span></h3>
                  {l.length === 0 ? <p className="dec-vacio">Nada que decidir ✓</p> : l.map((x) => <Tarjeta key={x.key} x={x} {...props} />)}
                </section>
              );
            })}
          </div>
          {otros.length > 0 && <><h3 className="dec-tit">Otros avisos · {otros.length}</h3><div className="dec-lista dec-otros">{otros.map((x) => <Tarjeta key={x.key} x={x} {...props} />)}</div></>}
          <p className="sub dec-pie">Al decir «sí cuenta», le llega el aviso escrito con sus 48 horas para alegar. Si no alega, el fallo se anota solo y no vuelve a aparecer aquí; si alega, vuelve a su columna con la marca «Ha alegado». Las amonestaciones no están en este trámite: se ponen desde «Expedientes». El fallo del plus se puede decidir hasta el último día del mes del turno; lo que no se decida sale de aquí y queda en «Expedientes → Historial de decisiones» como no decidido.</p>
        </>
      )}
      {resol && (
        <Panel titulo={resol.resultado === "confirmado" ? "Mantener el fallo" : "Quitar el fallo"} sub={`${resol.x.quien || "La trabajadora"} · turno de ${resol.x.turno} · ${fechaCorta(resol.x.fecha)}`} onClose={() => setResol(null)}
          pie={<div style={{ display: "flex", gap: 8 }}><button className="btn-l" onClick={() => setResol(null)}>Cancelar</button><button className="btn-p" onClick={confirmarResol}>{resol.resultado === "confirmado" ? "Mantener el fallo" : "Quitar el fallo"}</button></div>}>
          <p className="dec-linea"><b>{resol.x.tarea || "Fallo"}</b>{resol.x.descripcion ? ` · ${resol.x.descripcion}` : ""}</p>
          <div className="dec-alega" style={{ margin: "10px 0 14px" }}><small>Lo que dice {resol.x.quien || "la trabajadora"} ({diaHora(resol.x.alegacion_en)})</small><p>{resol.x.alegacion || "(sin texto)"}</p></div>
          <label className="campo">Motivo (opcional): la trabajadora lo leerá<textarea rows={4} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder={resol.resultado === "confirmado" ? "p. ej. No cerraste la tarea dentro del plazo" : "p. ej. Las cámaras confirman que la tarea se hizo"} /></label>
          <p className="sub">Le llega en el aviso de respuesta a su alegación. Una vez enviado no se puede cambiar. Si lo dejas vacío, la decisión se guarda igual, sin motivo.</p>
        </Panel>
      )}
      {fotos && (
        <Panel titulo={fotos.x.tarea} sub={`Fotos de ${fotos.x.reporta || "la compañera"} · ${fechaCorta(fotos.x.fecha)}`} onClose={() => setFotos(null)}>
          {/* #258: verificación por partes: cada parte que no estaba bien, con su observación y sus fotos */}
          {fotos.lista !== null && fotos.partes ? fotos.partes.map((pp, k) => (
            <div key={k} style={{ marginBottom: 16 }}>
              <p style={{ margin: "0 0 4px", fontWeight: 700 }}>✗ {pp.comprobacion}</p>
              {pp.comentario && <p className="pf" style={{ margin: "0 0 6px" }}>“{pp.comentario}”</p>}
              {(pp.fotos || []).map((u, i) => <img key={i} className="foto-inc" src={u} alt={`Foto ${i + 1} de ${pp.comprobacion}`} style={{ marginBottom: 10 }} />)}
            </div>
          )) : fotos.lista === null ? <Cargando texto="Cargando fotos…" /> : fotos.lista.length === 0 ? <p className="empty">Sin fotos.</p> : fotos.lista.map((u, i) => <img key={i} className="foto-inc" src={u} alt={`Foto ${i + 1} de ${fotos.x.tarea}`} style={{ marginBottom: 10 }} />)}
        </Panel>
      )}
    </>
  );
}

function Plazo({ x }) {
  if (x.tipo === "sin_cerrar") return <span className="dec-plazo prisa">{x.puede_reabrir ? `reabrir hasta ${diaHora(x.reabrir_hasta)}` : "ya no se puede reabrir"}</span>;
  // #239: verificaciones, tareas no hechas y pasadas al apoyo llevan dos plazos: el de la falta y el del plus.
  if (x.plus_hasta) {
    const plus = <span className={x.diasPlus != null && x.diasPlus <= 3 ? "prisa" : ""}>Plus: hasta el {diaNum(x.plus_hasta)}</span>;
    if (x.diasFalta == null) return <span className="dec-plazo">{plus}</span>;
    if (x.diasFalta < 0) return <span className="dec-plazo"><span className="dec-solo-plus" title="Pasado el plazo de la falta solo se puede decidir el fallo del plus">Solo plus</span> Ya no se puede amonestar · {plus}</span>;
    return <span className="dec-plazo"><span className={x.diasFalta <= 3 ? "prisa" : ""}>Falta: hasta el {diaNum(x.vence)}</span> · {plus}</span>;
  }
  if (x.dias == null) return <span className="dec-plazo">sin plazo</span>;
  if (x.dias < 0) return <span className="dec-plazo pasado" title="Pasado el plazo se puede confirmar el fallo del plus, pero no poner la falta">prescrita · solo plus</span>;
  return <span className={`dec-plazo ${x.dias <= 3 ? "prisa" : ""}`}>{x.dias === 0 ? "prescribe hoy" : x.dias === 1 ? "prescribe mañana" : `prescribe en ${x.dias} días`}</span>;
}

function Pruebas({ x, conFotos, verFotos }) {
  const pr = x.pruebas || {};
  const provs = pr.proveedores || [];
  return (
    <>
      <div className="dec-pruebas">
        <div><small>Ventas del turno</small><b>{pr.ventas != null ? eur(pr.ventas) : "—"}</b></div>
        <div title={provs.map((p) => `${p.proveedor} ${p.hora}`).join(" · ")}><small>Proveedores</small><b>{provs.length || "Ninguno"}</b>{provs.length > 0 && <em>{provs.map((p) => p.hora).join(" y ")}</em>}</div>
        <div><small>Cámaras</small><b className="dec-cam">{camaras(pr, x.fecha)}</b></div>
        {conFotos && <div><small>Fotos</small><b>{x.fotos || 0}</b>{x.fotos > 0 && <button className="dec-link" onClick={() => verFotos(x)}>Ver {x.fotos === 1 ? "la foto" : `las ${x.fotos} fotos`}</button>}</div>}
      </div>
      {pr.eventual && <p className="dec-eventual"><b>Turno con eventual</b> ({pr.eventual}): comprueba de quién era la tarea. Si era de la eventual, di que no cuenta.</p>}
    </>
  );
}

function Tarjeta({ x, busy, acciones, verFotos }) {
  const ocupado = busy === x.key;
  const cab = (titulo) => (
    <div className="dec-cab">{x.prisa && <span className="dec-prisa">Corre prisa</span>}{(x.tipo === "alegado" || columnaDe(x) === "otros") && <span className={`dec-tipo t-${x.tipo}`}>{ETIQ[x.tipo]}</span>}<b className="dec-titulo">{titulo}</b><Plazo x={x} /></div>
  );
  const turnoTxt = `Turno de ${x.turno} · ${fechaCorta(x.fecha)}`;
  if (x.tipo === "verif") return (
    <div className="card dec-card">
      {cab(x.tarea)}
      {x.caducado /* #259: producto caducado sin pegatina; el turno es el de la revisión anterior de esa zona */
        ? <p className="dec-linea">Revisión de la zona que cuenta: {turnoTxt.toLowerCase()} · responsable <b>{x.quien || "—"}</b> · lo encontró <b>{x.reporta || "—"}</b>{x.fotos ? `, con ${x.fotos === 1 ? "1 foto" : `${x.fotos} fotos`}` : ""}</p>
        : <p className="dec-linea">{turnoTxt} · lo dejó sin hacer <b>{x.quien || "—"}</b> · lo reportó <b>{x.reporta || "—"}</b>{x.fotos ? `, con ${x.fotos === 1 ? "1 foto" : `${x.fotos} fotos`}` : ""}</p>}
      {x.comentario && <p className="dec-cita" style={{ whiteSpace: "pre-line" }}>“{x.comentario}”</p>}
      <Pruebas x={x} conFotos verFotos={verFotos} />
      <div className="dec-preg"><span>¿Cuenta?</span><button className="btn-p" disabled={ocupado} onClick={() => acciones.verif_si(x)}>Sí, cuenta</button><button className="btn-l" disabled={ocupado} onClick={() => acciones.verif_no(x)}>No cuenta</button></div>
    </div>
  );
  if (x.tipo === "causa") return (
    <div className="card dec-card">
      {cab(x.tarea)}
      <p className="dec-linea">{turnoTxt} · <b>{x.quien || "—"}</b>{x.apoyo ? <> y {x.apoyo}</> : null}</p>
      <p className="dec-cita">“{x.comentario || "(sin motivo)"}”</p>
      <Pruebas x={x} verFotos={verFotos} />
      <div className="dec-preg"><span>¿Cuenta?</span><button className="btn-p" disabled={ocupado} onClick={() => acciones.causa_si(x)}>Sí, cuenta</button><button className="btn-l" disabled={ocupado} onClick={() => acciones.causa_no(x)}>No cuenta</button></div>
      <p className="sub dec-nota">Si cuenta, el aviso va a las dos personas del turno, como hasta ahora.</p>
    </div>
  );
  if (x.tipo === "apoyo") {
    const tareas = x.tareas || [];
    const porTarea = x.n ? x.minutos / x.n : null;
    const ambar = porTarea != null && porTarea < x.umbral;
    const hechas = tareas.filter((t) => t.estado === "hecha").length;
    const fin = (t) => t.estado === "hecha" ? `hecha${t.hora ? ` a las ${t.hora}` : ""}` : t.estado === "no_hecha" ? (t.a_medias ? "a medias" : "no hecha") : t.estado === "sin_cerrar" ? "sin cerrar" : "pendiente";
    return (
      <div className={`card dec-card ${ambar ? "ambar" : ""}`}>
        {cab(`${x.n} ${x.n === 1 ? "tarea" : "tareas"} · ${tareas.map((t) => t.texto).join(", ")}`)}
        <p className="dec-linea">{turnoTxt} · <b>{x.quien || "La principal"}</b> se las pasó a <b>{x.apoyo || "la persona de apoyo"}</b>{x.apoyo_eventual ? " (eventual)" : ""}</p>
        <div className="dec-pruebas">
          <div><small>Le pasó</small><b>{x.n} {x.n === 1 ? "tarea" : "tareas"}</b></div>
          <div><small>A {x.apoyo || "la apoyo"} le quedaban</small><b>{x.minutos} min</b></div>
          <div><small>Resultado</small><b>{hechas} {hechas === 1 ? "hecha" : "hechas"} · {tareas.length - hechas} sin hacer</b></div>
        </div>
        <ul className="dec-tareas">{tareas.map((t, i) => { const p = t.partes && Array.isArray(t.partes.comprobaciones) ? t.partes : null; return <li key={i} className={t.estado === "hecha" ? "ok" : "mal"}><span>{t.estado === "hecha" ? "✓" : "✗"}</span><div style={{ display: "inline" }}>{t.texto} · {p ? `A medias · ${(p.hechas || []).filter(Boolean).length}/${p.comprobaciones.length}` : fin(t)}{p ? <MediasPartes p={p} sinTitulo /> : t.justificacion ? <em> “{t.justificacion}”</em> : null}</div></li>; })}</ul>
        {ambar && <p className="dec-ambar">{Math.round(porTarea)} minutos por tarea. Por debajo de {x.umbral}, así que míralo antes de decidir: puede que no le diera tiempo a nadie.</p>}
        <div className="dec-preg"><span>¿A quién cuenta?</span><button className="btn-p" disabled={ocupado} onClick={() => acciones.apoyo(x, "principal")}>A la principal</button><button className="btn-p" disabled={ocupado} onClick={() => acciones.apoyo(x, "apoyo")}>Al apoyo</button><button className="btn-l" disabled={ocupado} onClick={() => acciones.apoyo(x, "nadie")}>A nadie</button></div>
        {x.apoyo_eventual && <p className="sub dec-nota">{x.apoyo} es eventual: si dices que cuenta al apoyo, queda registrado, pero no lleva aviso ni resta plus.</p>}
      </div>
    );
  }
  if (x.tipo === "sin_cerrar") return (
    <div className="card dec-card">
      {cab(`${x.turno === "mañana" ? "Mañana" : "Tarde"} · ${fechaCorta(x.fecha)}`)}
      <p className="dec-linea">El plazo para cerrarlo terminó el {diaHora(x.plazo_fin)} · principal <b>{x.quien || "—"}</b>{x.reabierto_vencido ? " · se reabrió y pasaron sus 48 horas sin cerrarlo" : ""}</p>
      <p className="dec-cita normal"><b>El fallo ya está contado:</b> no hay nada que decidir. {x.puede_reabrir ? "Si no lo reabres, el aviso le llega solo al pasar las 72 horas. " : "El aviso le llega solo en la siguiente pasada. "}Reabrir sirve para que no se pierda el registro del turno.</p>
      <div className="dec-preg"><span>{x.puede_reabrir ? "¿Lo reabres?" : "¿Qué hago?"}</span>{x.puede_reabrir && <button className="btn-p" disabled={ocupado} onClick={() => acciones.reabrir(x)}>Reabrir</button>}<button className="btn-l" disabled={ocupado} onClick={() => acciones.dejar(x)}>Dejarlo así</button></div>
      <p className="sub dec-nota">«Dejarlo así» envía ya el aviso a la principal con sus 48 horas para alegar.</p>
    </div>
  );
  if (x.tipo === "sin_verif") return (
    <div className="card dec-card">
      {cab(`Cierre de ${x.prev_turno} · ${fechaCorta(x.prev_fecha)}`)}
      <p className="dec-linea">Lo cerró <b>{x.cerro || "—"}</b> · tocaba verificarlo en el turno de {x.turno} del {diaNum(x.fecha)}, hasta las {x.hasta} · no se verificó</p>
      <p className="dec-cita normal">El aviso a <b>{x.quien || "la responsable"}</b> ya salió solo (supuesto 5){x.aviso_alegado ? " y ha alegado: lo tienes también como «Ha alegado»." : ". Si no alega en 48 horas, el fallo se anota solo; si alega, vuelve aquí."}</p>
      <div className="dec-preg"><button className="btn-l" disabled={ocupado} onClick={() => acciones.visto(x)}>Entendido</button></div>
    </div>
  );
  if (x.tipo === "alegado") return (
    <div className="card dec-card">
      {cab(`${x.quien || "—"} · ${x.tarea || (x.descripcion || "").slice(0, 60)}`)}
      <p className="dec-linea">{turnoTxt} · {x.descripcion}</p>
      <div className="dec-alega"><small>Lo que dice {x.quien || "la trabajadora"} ({diaHora(x.alegacion_en)})</small><p>{x.alegacion || "(sin texto)"}</p></div>
      <Pruebas x={x} verFotos={verFotos} />
      <div className="dec-preg"><span>¿Mantienes el fallo?</span><button className="btn-p" disabled={ocupado} onClick={() => acciones.mantener(x)}>Lo mantengo</button><button className="btn-l" disabled={ocupado} onClick={() => acciones.quitarFallo(x)}>Lo quito</button></div>
      <p className="sub dec-nota">«Lo mantengo» anota el fallo sin poner falta. Si además quieres amonestar, hazlo desde «Expedientes».</p>
    </div>
  );
  return null;
}
