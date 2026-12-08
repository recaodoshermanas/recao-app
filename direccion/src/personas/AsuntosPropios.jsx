// #276 · Personas → Vacaciones y cambios → Asuntos propios: peticiones (aprobar / rechazar en 48 h), tabla del año y apuntar días.
// #279 (cambios): dirección también puede apuntar días de 2026 (2 por persona); la app de trabajadoras sigue desde 2027.
// Las reglas viven en la base de datos (ap_comprobar, ap_admin_*): aquí se enseñan y se decide.
import { useEffect, useState, useCallback } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { Panel, Pestanas, avisar, hoyStr, fechaCorta, Cargando, Avatar, hace } from "../ui.jsx";

const ESTADOS = { pendiente: "Pendiente", aprobado: "Aprobado", rechazado: "Rechazado", cancelado: "Anulado" };
const CLASE = { pendiente: "e-pendiente", aprobado: "e-aceptado", rechazado: "e-rechazado", cancelado: "" };

export function AsuntosPropios({ trabReg, onCambio }) {
  const hoy = hoyStr();
  const [anio, setAnio] = useState(Math.max(2027, Number(hoy.slice(0, 4))));
  const [d, setD] = useState(null);
  const [vista, setVista] = useState("peticiones");
  const [busy, setBusy] = useState(null);
  const [rechazar, setRechazar] = useState(null);
  const [nuevo, setNuevo] = useState(false);
  const cargar = useCallback(async () => {
    try { setD(await sb.rpc("ap_admin_datos", { p_anio: anio })); }
    catch (e) { avisar("No se han podido cargar los asuntos propios", "mal"); setD({ solicitudes: [], tabla: [] }); }
  }, [anio]);
  useEffect(() => { setD(null); cargar(); }, [cargar]);

  const accion = async (clave, fn, ok) => {
    setBusy(clave);
    try { const r = await fn(); if (r && r.ok === false) throw new Error(r.motivo || "No se ha podido"); avisar(ok); await cargar(); onCambio && onCambio(); return true; }
    catch (e) { avisar(e.message || "No se ha podido", "mal"); return false; }
    finally { setBusy(null); }
  };
  const aprobar = (s) => accion(`a${s.id}`, () => sb.rpc("ap_admin_resolver", { p_id: s.id, p_estado: "aprobado" }), "Aprobado: el día ya sale como «Asuntos propios» en Horarios");
  const sacarBolsa = (s) => {
    const txt = s.estado === "pendiente"
      ? `Se publica en la bolsa el ${s.turno} del ${fechaCorta(s.fecha)} sin quitárselo a ${s.nombre}. Si alguien lo coge, su día de asuntos propios queda aprobado solo. ¿Seguro?`
      : `Se publica en la bolsa el ${s.turno} del ${fechaCorta(s.fecha)}. ¿Seguro?`;
    if (window.confirm(txt)) accion(`b${s.id}`, () => sb.rpc("ap_admin_sacar_bolsa", { p_id: s.id }), "Turno publicado en la bolsa");
  };

  if (!d) return <Cargando />;
  const pend = d.solicitudes.filter((s) => s.estado === "pendiente");
  const resto = d.solicitudes.filter((s) => s.estado !== "pendiente");

  return (
    <>
      <div className="filtros-linea" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <Pestanas valor={vista} onChange={setVista} etiqueta="Asuntos propios" opciones={[{ id: "peticiones", label: "Peticiones", n: pend.length }, { id: "tabla", label: `Días ${anio}` }]} />
        <span style={{ display: "inline-flex", gap: 6 }}>
          {[2026, 2027, 2028].filter((a) => a <= Number(hoy.slice(0, 4)) + 1).map((a) => <button key={a} className={a === anio ? "btn-p" : "btn-l"} onClick={() => setAnio(a)}>{a}</button>)}
        </span>
        <button className="btn-p" style={{ marginLeft: "auto" }} onClick={() => setNuevo(true)}>+ Añadir asuntos propios</button>
      </div>

      {vista === "peticiones" && (
        <div className="lista-sol">
          {pend.length === 0 && <div className="card vacio-ok"><b>✓</b> No hay peticiones de asuntos propios por decidir.</div>}
          {pend.map((s) => <Tarjeta key={s.id} s={s} hoy={hoy} busy={busy} onAprobar={() => aprobar(s)} onRechazar={() => setRechazar(s)} onBolsa={() => sacarBolsa(s)} />)}
          {resto.length > 0 && <h3 style={{ margin: "10px 2px 0", fontSize: 14 }}>Resueltas {anio}</h3>}
          {resto.map((s) => <Tarjeta key={s.id} s={s} hoy={hoy} busy={busy} onBolsa={() => sacarBolsa(s)} />)}
        </div>
      )}

      {vista === "tabla" && <Tabla anio={anio} tabla={d.tabla} busy={busy} onAlta={(uid, f) => accion(`f${uid}`, () => sb.rpc("ap_fijar_fecha_alta", { p_uid: uid, p_fecha: f || null }), "Fecha de alta guardada")} />}

      {rechazar && (
        <Rechazar s={rechazar} onClose={() => setRechazar(null)} onRechazar={async (m) => {
          if (await accion(`a${rechazar.id}`, () => sb.rpc("ap_admin_resolver", { p_id: rechazar.id, p_estado: "rechazado", p_motivo: m }), "Rechazado: se le ha avisado con el motivo")) setRechazar(null);
        }} />
      )}
      {nuevo && <Nuevo trabReg={trabReg} tabla={d.tabla} anio={anio} onClose={() => setNuevo(false)} onCrear={async (uid, f, nota) => {
        if (await accion("nuevo", () => sb.rpc("ap_admin_anadir", { p_uid: uid, p_fecha: f, p_nota: nota || null }), "Día apuntado y puesto en el horario")) setNuevo(false);
      }} />}
    </>
  );
}

function Tarjeta({ s, hoy, busy, onAprobar, onRechazar, onBolsa }) {
  const c = s.comprobar || {};
  const checks = (c.checks || []).filter((x) => x.k !== "turno" || !x.ok);
  const mal = checks.filter((x) => !x.ok && x.k !== "antelacion");
  const cubierto = !!s.cubre;
  const enBolsa = s.bolsa && s.bolsa.estado === "abierto";
  const b = busy === `a${s.id}` || busy === `b${s.id}`;
  const futuro = s.fecha > hoy;
  return (
    <article className={`card sol ${b ? "ocupado" : ""}`} style={s.fuera_plazo ? { borderColor: "var(--down)", boxShadow: "inset 4px 0 0 var(--down)" } : undefined}>
      <div className="sol-cab">
        <Avatar nombre={s.nombre} size={36} />
        <div className="sol-t">
          <h3>{s.nombre} <small>· asuntos propios{s.urgencia ? " · " : ""}{s.urgencia && <b style={{ color: "var(--down)" }}>URGENCIA</b>}{s.origen === "direccion" ? " · apuntado por dirección" : ""}</small></h3>
          <p><b>{fechaCorta(s.fecha)}</b> · su turno: <b>{s.turno}</b> · pedido {hace(s.creado_en)}{s.resuelto_por ? ` · resuelto por ${s.resuelto_por}` : ""}</p>
        </div>
        <span className={`estado ${CLASE[s.estado] || ""}`}>{ESTADOS[s.estado] || s.estado}</span>
      </div>
      {s.fuera_plazo && <p className="sol-alerta">Fuera de plazo: lleva más de 48 horas sin contestar.</p>}
      {s.estado === "pendiente" && (
        <ul style={{ listStyle: "none", padding: 0, margin: "12px 0 0", display: "grid", gap: 4, fontSize: 13.5 }}>
          {checks.map((x) => (
            <li key={x.k} style={{ color: x.ok ? "var(--text-2)" : x.k === "antelacion" ? "#8A5A0B" : "var(--down)", fontWeight: x.ok ? 500 : 700 }}>
              {x.ok ? "✓" : x.k === "antelacion" ? "!" : "✗"} {x.txt}
            </li>
          ))}
          {c.motivo && !c.checks?.length && <li style={{ color: "var(--down)", fontWeight: 700 }}>✗ {c.motivo}</li>}
        </ul>
      )}
      {s.estado === "pendiente" && mal.length > 0 && <p className="sol-alerta">Algo ha cambiado desde que lo pidió y ya no cumple todas las reglas. Decides tú.</p>}
      {s.estado === "pendiente" && s.urgencia && (
        <p className="sub" style={{ marginTop: 10 }}>{cubierto ? <>✓ El {s.turno} de ese día ya lo tiene {s.cubre}: se puede aprobar.</>
          : enBolsa ? <>Su turno está en la bolsa sin quitárselo{s.bolsa.sin_quitar ? "" : ""}. Si alguien lo coge, el día queda aprobado solo.</>
          : <>Para aprobarla, primero cubre el {s.turno}: asígnaselo a otra persona en Horarios o sácalo a la bolsa.</>}</p>
      )}
      {s.estado === "aprobado" && futuro && (
        <p className="sub" style={{ marginTop: 10 }}>{cubierto ? <>✓ Su {s.turno} lo cubre {s.cubre}.</> : enBolsa ? <>Su {s.turno} está en la bolsa, esperando a que alguien lo coja.</> : <b style={{ color: "var(--down)" }}>Su {s.turno} está sin cubrir.</b>}</p>
      )}
      {s.estado === "rechazado" && s.motivo_rechazo && <p className="sub" style={{ marginTop: 10 }}>Motivo: {s.motivo_rechazo}</p>}
      {s.nota && <p className="sub" style={{ marginTop: 6 }}>{s.nota}</p>}
      {(s.estado === "pendiente" || (s.estado === "aprobado" && futuro && !cubierto && !enBolsa)) && (
        <div className="sol-acc">
          {s.estado === "pendiente" && <button className="btn-ok" disabled={b || (s.urgencia && !cubierto)} title={s.urgencia && !cubierto ? "Primero cubre el turno" : ""} onClick={onAprobar}>Aprobar</button>}
          {s.estado === "pendiente" && <button className="btn-l" disabled={b} onClick={onRechazar}>Rechazar</button>}
          {((s.estado === "pendiente" && s.urgencia && !cubierto && !enBolsa) || s.estado === "aprobado") && <button className="btn-l" disabled={b} onClick={onBolsa}>Sacar el turno a la bolsa</button>}
        </div>
      )}
    </article>
  );
}

function Rechazar({ s, onClose, onRechazar }) {
  const [m, setM] = useState("");
  return (
    <Panel titulo="Rechazar asuntos propios" sub={`${s.nombre} · ${fechaCorta(s.fecha)}`} onClose={onClose} ancho="460px"
      pie={<button className="btn-p" disabled={!m.trim()} onClick={() => onRechazar(m.trim())}>Rechazar y avisarle</button>}>
      <label className="campo">Motivo (obligatorio: se lo mandamos tal cual)<textarea rows={3} value={m} onChange={(e) => setM(e.target.value)} autoFocus /></label>
      <p className="sub">El día no le cuenta: lo puede pedir otro día.</p>
    </Panel>
  );
}

function Tabla({ anio, tabla, busy, onAlta }) {
  return (
    <div className="card">
      <h2 style={{ margin: 0 }}>Días de asuntos propios · {anio}</h2>
      <p className="sub">{anio === 2026 ? "2026: 2 días por trabajadora de plantilla, solo los apunta dirección (desde Horarios o «+ Añadir asuntos propios»). Caducan el 31-12-2026." : "2 días por trabajadora de plantilla; quien entra de alta desde el 1 de julio, 1 ese año. Cuentan los aprobados y los pendientes. Sin fecha de alta se cuentan 2."}</p>
      <div className="tabla-scroll">
        <table className="ranking saldos">
          <thead><tr><th>Persona</th><th>Fecha de alta</th><th className="r">Tiene</th><th className="r">Cogidos</th><th className="r">Pendientes</th><th className="r">Quedan</th></tr></thead>
          <tbody>
            {tabla.map((t) => (
              <tr key={t.usuario_id}>
                <td><span className="link-persona"><Avatar nombre={t.nombre} size={26} />{t.nombre}</span></td>
                <td><FechaAlta valor={t.fecha_alta} busy={busy === `f${t.usuario_id}`} onGuardar={(f) => onAlta(t.usuario_id, f)} /></td>
                <td className="r">{t.tiene}</td>
                <td className="r">{t.cogidos}</td>
                <td className="r">{t.pendientes || "–"}</td>
                <td className="r b">{t.quedan}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function FechaAlta({ valor, busy, onGuardar }) {
  const [ed, setEd] = useState(false);
  const [v, setV] = useState(valor || "");
  if (!ed) return <button className="btn-txt" disabled={busy} onClick={() => { setV(valor || ""); setEd(true); }} style={{ textAlign: "left", color: valor ? undefined : "#8A5A0B", fontWeight: valor ? undefined : 700 }}>{valor ? fechaCorta(valor) : "Falta la fecha de alta"}</button>;
  return (
    <span className="num-ed-f">
      <input type="date" value={v} onChange={(e) => setV(e.target.value)} autoFocus onKeyDown={(e) => { if (e.key === "Escape") setEd(false); }} />
      <button className="btn-l" onClick={() => { onGuardar(v); setEd(false); }}>OK</button>
    </span>
  );
}

function Nuevo({ trabReg, tabla, anio, onClose, onCrear }) {
  const [uid, setUid] = useState(trabReg[0]?.id || "");
  const [f, setF] = useState("");
  const [nota, setNota] = useState("");
  const quedan = Object.fromEntries((tabla || []).map((t) => [t.usuario_id, t.quedan]));
  return (
    <Panel titulo="Añadir asuntos propios" sub="Un día que se pidió fuera de la app: queda aprobado, sale en Horarios y cuenta igual" onClose={onClose} ancho="460px"
      pie={<button className="btn-p" disabled={!uid || !f} onClick={() => onCrear(uid, f, nota.trim())}>Añadir</button>}>
      <label className="campo">Persona<select value={uid} onChange={(e) => setUid(e.target.value)}>{trabReg.map((t) => <option key={t.id} value={t.id}>{t.nombre}{quedan[t.id] != null ? ` · le quedan ${quedan[t.id]} en ${anio}` : ""}</option>)}</select></label>
      <label className="campo">Día<input type="date" min="2026-01-01" value={f} onChange={(e) => setF(e.target.value)} /></label>
      <label className="campo">Nota (opcional)<input value={nota} maxLength={160} onChange={(e) => setNota(e.target.value)} placeholder="Lo pidió por WhatsApp el…" /></label>
      <p className="sub">Tiene que tener turno ese día y que nadie más tenga asuntos propios ese día.</p>
    </Panel>
  );
}
