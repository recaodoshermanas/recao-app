// #271 · Refuerzos: turnos de más con día y horas a medida (los publica dirección; los coge cualquiera que pueda).
// No cambian Mañana/Tarde/Apoyos ni la cobertura. Las horas se apuntan solas como horas extra cuando termina.
import { useCallback, useEffect, useState } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { fechaLarga, hoyYmd, plazo } from "../../../src/lib/bolsa.js";
import { Panel, avisar } from "../ui.jsx";

const errTxt = (e) => { const m = String((e && e.message) || ""); const mm = m.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/); try { if (mm) return JSON.parse('"' + mm[1] + '"'); } catch (x) { /* noop */ } return m; };
const lista = (xs) => (xs && xs.length ? xs.join(", ") : "—");
const cierra = (ts) => new Date(ts).toLocaleString("es-ES", { timeZone: "Europe/Madrid", weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const ESTADO = { abierto: "En la bolsa", cubierto: "Cubierto", sin_cubrir: "Sin cubrir" };

// #271 (cambios): ya no se usa como tarjeta aparte; los refuerzos salen en la lista de Bolsa.jsx.
export function Refuerzos() {
  const [l, setL] = useState(null);
  const [nuevo, setNuevo] = useState(false);
  const [busy, setBusy] = useState(null);
  const cargar = useCallback(async () => {
    try { const r = await sb.rpc("refuerzo_panel", {}); setL(Array.isArray(r) ? r : []); } catch (e) { setL([]); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  async function accion(fn, r, ok) {
    setBusy(r.id);
    try { const x = await sb.rpc(fn, { p_id: r.id }); if (x && x.ok) { avisar(ok); cargar(); } else avisar("No se ha podido: " + ((x && x.motivo) || "error"), "mal"); }
    catch (e) { avisar(errTxt(e) || "No se ha podido", "mal"); }
    setBusy(null);
  }

  const hoy = hoyYmd();
  const vienen = (l || []).filter((r) => r.fecha >= hoy);
  const pasados = (l || []).filter((r) => r.fecha < hoy);
  const fila = (r) => (
    <li key={r.id} className="ref-fila">
      <div className="ref-f">
        <b>{fechaLarga(r.fecha)} · {r.ini}–{r.fin}</b> <small>({String(r.horas).replace(".00", "").replace(".", ",")} h)</small>
        {r.nota && <small className="ref-nota"> · {r.nota}</small>}
        <div className="ref-det">
          <span className={`ref-est ${r.estado}`}>{ESTADO[r.estado] || r.estado}</span>
          {r.estado === "cubierto" && <> · <b>{r.quien}</b>{r.horas_apuntadas ? " · horas extra apuntadas" : " · las horas se apuntan solas al terminar"}</>}
          {r.estado === "abierto" && <> · {plazo(r.fecha).urgente ? "urgente · " : ""}se cierra {cierra(r.limite_en)} · pueden: {lista(r.pueden)} · no pueden: {lista(r.no_pueden)}</>}
          {r.estado === "sin_cubrir" && <> · nadie lo cogió antes del plazo</>}
        </div>
      </div>
      {r.estado === "abierto" && <button className="btn-l" disabled={busy === r.id} onClick={() => accion("refuerzo_retirar", r, "Refuerzo retirado de la bolsa")}>Retirar</button>}
      {r.estado === "cubierto" && !r.horas_apuntadas && <button className="btn-l" disabled={busy === r.id} onClick={() => { if (window.confirm(`¿Anular el refuerzo de ${r.quien}? Se le avisa y, si aún hay plazo, vuelve a la bolsa.`)) accion("refuerzo_anular", r, "Anulado"); }}>Anular</button>}
    </li>
  );

  return (
    <div className="card">
      <div className="head">
        <div><h2>Refuerzos</h2><p className="sub">Una persona de más unas horas concretas. No cambia los turnos fijos ni la cobertura. Lo puede coger cualquiera que ese día no trabaje a esas horas y tenga 12 h de descanso. Las horas se le apuntan como horas extra.</p></div>
        <button className="btn-p" onClick={() => setNuevo(true)}>Publicar refuerzo</button>
      </div>
      {!l ? <p className="empty">Cargando…</p> : vienen.length === 0 && pasados.length === 0 ? <p className="empty">No hay refuerzos publicados.</p> : (
        <ul className="ref-lista">
          {vienen.map(fila)}
          {pasados.length > 0 && <li className="ref-sep">Últimos 14 días</li>}
          {pasados.map(fila)}
        </ul>
      )}
      {nuevo && <NuevoRefuerzo onClose={() => setNuevo(false)} onHecho={() => { setNuevo(false); cargar(); }} />}
    </div>
  );
}

export function NuevoRefuerzo({ onClose, onHecho }) {
  const [f, setF] = useState({ fecha: "", ini: "", fin: "", nota: "" });
  const [busy, setBusy] = useState(false);
  const fallo = !f.fecha || !f.ini || !f.fin ? "Elige el día, la hora de inicio y la de fin"
    : f.ini < "07:00" || f.fin > "23:00" ? "Tiene que estar entre las 7:00 y las 23:00"
    : f.fin <= f.ini ? "La hora de fin tiene que ser posterior a la de inicio" : null;
  async function publicar() {
    if (fallo) return avisar(fallo, "mal");
    setBusy(true);
    try {
      const r = await sb.rpc("refuerzo_publicar", { p_fecha: f.fecha, p_ini: f.ini, p_fin: f.fin, p_nota: f.nota.trim() || null });
      const n = r && r.avisos && r.avisos.personas_avisadas;
      avisar(r && r.avisos && r.avisos.fuera_de_horario ? "Publicado. Los avisos salen a partir de las 9:00." : `Publicado. Avisadas: ${n || 0} personas.`);
      onHecho();
    } catch (e) { avisar(errTxt(e) || "No se ha podido publicar", "mal"); }
    finally { setBusy(false); }
  }
  return (
    <Panel titulo="Publicar refuerzo" sub="Un día, con su hora de inicio y de fin. Si hace falta varios días, publica uno por día." onClose={onClose} ancho="460px"
      pie={<button className="btn-p" disabled={busy || !!fallo} title={fallo || undefined} onClick={publicar}>{busy ? "Publicando…" : "Publicar en la bolsa"}</button>}>
      <div className="fila-campos">
        <label className="campo">Día<input type="date" min={hoyYmd()} value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
        <label className="campo">Desde<input type="time" min="07:00" max="23:00" step="900" value={f.ini} onChange={(e) => setF({ ...f, ini: e.target.value })} /></label>
        <label className="campo">Hasta<input type="time" min="07:00" max="23:00" step="900" value={f.fin} onChange={(e) => setF({ ...f, fin: e.target.value })} /></label>
      </div>
      {f.fecha && f.ini && f.fin && fallo && <p className="b-aviso">{fallo}</p>}
      <label className="campo">Nota (opcional)<input value={f.nota} maxLength={200} onChange={(e) => setF({ ...f, nota: e.target.value })} placeholder="p. ej. descarga de proveedor" /></label>
      <p className="b-va">Lo verán principales, apoyos y eventuales que ese día no trabajen a esas horas. Avisos de 9:00 a 22:00; se puede coger hasta 2 horas antes de empezar.</p>
    </Panel>
  );
}
