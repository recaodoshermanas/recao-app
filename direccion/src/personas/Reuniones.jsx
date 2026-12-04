// Personas · Equipo · Reuniones (#262): temas pendientes por equipo (pareja principal + apoyo), guion de la reunión e historial.
// Todo pasa por funciones de la base de datos que solo deja usar a dirección. Claude puede apuntar temas con equipo_reunion_apuntar.
import { useCallback, useEffect, useState } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { Panel, Cargando, avisar, confirmar, Avatar } from "../ui.jsx";
import "./reuniones.css";

const fechaHora = (ts) => (ts ? new Date(ts).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }) : "–");
const nombreCorto = (n) => (n || "?").split(" ")[0];
const nombreEquipo = (p) => `${nombreCorto(p.principal)} y ${nombreCorto(p.apoyo)}`;

export function Reuniones() {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [guion, setGuion] = useState(null); // id de pareja
  const [historial, setHistorial] = useState(null); // id de pareja
  const [paraTodos, setParaTodos] = useState(false);
  const cargar = useCallback(() => {
    sb.rpc("equipo_reuniones_panel", {}).then((r) => { setD(Array.isArray(r) ? r : []); setError(null); }).catch((e) => setError(e.message || "No se ha podido cargar"));
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  if (error) return <div className="card"><p>{error}</p></div>;
  if (!d) return <Cargando />;
  const eq = (id) => d.find((p) => p.id === id);
  return (
    <div className="reu">
      <div className="reu-cab">
        <p className="sub">Apunta durante la semana los temas que quieres tratar con cada equipo. Al reunirte, «Empezar reunión» te da el guion. Solo lo ve dirección; no se avisa a nadie.</p>
        <button className="btn-l" onClick={() => setParaTodos(true)}>+ Tema para varios equipos</button>
      </div>
      {!d.length && <div className="card"><p>No hay parejas activas. Se configuran en Seguimiento → Tareas por equipo → Parejas.</p></div>}
      <div className="reu-grid">
        {d.map((p) => <Tarjeta key={p.id} p={p} onCambio={cargar} onGuion={() => setGuion(p.id)} onHistorial={() => setHistorial(p.id)} />)}
      </div>
      {paraTodos && <ParaVarios equipos={d} onClose={() => setParaTodos(false)} onHecho={() => { setParaTodos(false); cargar(); }} />}
      {guion && eq(guion) && <Guion p={eq(guion)} onCambio={cargar} onClose={() => setGuion(null)} />}
      {historial && eq(historial) && <Historial p={eq(historial)} onClose={() => setHistorial(null)} />}
    </div>
  );
}

function Tarjeta({ p, onCambio, onGuion, onHistorial }) {
  const [txt, setTxt] = useState("");
  const [editando, setEditando] = useState(null); // { id, texto }
  const [ocupado, setOcupado] = useState(false);
  const pendientes = p.temas.filter((t) => t.estado === "pendiente");
  const tratados = p.temas.filter((t) => t.estado === "tratado");
  const anadir = async () => {
    if (!txt.trim()) return;
    setOcupado(true);
    try { await sb.rpc("equipo_reunion_tema_add", { p_parejas: [p.id], p_texto: txt.trim() }); setTxt(""); avisar("Tema apuntado"); onCambio(); }
    catch (e) { avisar(e.message || "No se ha podido guardar", "error"); }
    setOcupado(false);
  };
  const guardarEdicion = async () => {
    try { await sb.rpc("equipo_reunion_tema_editar", { p_id: editando.id, p_texto: editando.texto }); setEditando(null); avisar("Tema cambiado"); onCambio(); }
    catch (e) { avisar(e.message || "No se ha podido guardar", "error"); }
  };
  const quitar = async (t) => {
    if (!(await confirmar(`¿Borrar el tema «${t.texto}»?`))) return;
    try { await sb.rpc("equipo_reunion_tema_quitar", { p_id: t.id }); avisar("Tema borrado"); onCambio(); }
    catch (e) { avisar(e.message || "No se ha podido borrar", "error"); }
  };
  return (
    <section className="card reu-tarjeta">
      <header className="reu-tcab">
        <div className="reu-avs"><Avatar nombre={p.principal} size={30} /><Avatar nombre={p.apoyo} size={30} /></div>
        <div>
          <h3>{p.principal} <small>principal</small></h3>
          <h3>{p.apoyo} <small>apoyo</small></h3>
        </div>
        <span className={`reu-n ${pendientes.length ? "" : "cero"}`} title="Temas pendientes">{pendientes.length}</span>
      </header>
      <p className="reu-ult">{p.ultima ? `Última reunión: ${fechaHora(p.ultima)}` : "Aún no hay reuniones"}{tratados.length > 0 && <b> · reunión a medias ({tratados.length} tratado{tratados.length === 1 ? "" : "s"})</b>}</p>
      {pendientes.length > 0 ? (
        <ol className="reu-temas">
          {pendientes.map((t) => (
            <li key={t.id}>
              {editando?.id === t.id ? (
                <div className="reu-editar">
                  <input value={editando.texto} onChange={(e) => setEditando({ ...editando, texto: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") guardarEdicion(); if (e.key === "Escape") setEditando(null); }} autoFocus aria-label="Texto del tema" />
                  <button className="btn-l" onClick={guardarEdicion} disabled={!editando.texto.trim()}>Guardar</button>
                  <button className="btn-txt" onClick={() => setEditando(null)}>Cancelar</button>
                </div>
              ) : (
                <>
                  <span className="reu-texto">{t.texto}<small>{fechaHora(t.apuntado_en)} · {t.apuntado_por || "dirección"}</small></span>
                  <span className="reu-acc">
                    <button className="btn-txt" onClick={() => setEditando({ id: t.id, texto: t.texto })}>Editar</button>
                    <button className="btn-txt" onClick={() => quitar(t)} aria-label={`Borrar ${t.texto}`}>Borrar</button>
                  </span>
                </>
              )}
            </li>))}
        </ol>
      ) : <p className="sub">Sin temas pendientes.</p>}
      <div className="reu-nuevo">
        <input value={txt} onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") anadir(); }} placeholder="Nuevo tema para este equipo…" aria-label={`Nuevo tema para ${nombreEquipo(p)}`} />
        <button className="btn-l" onClick={anadir} disabled={ocupado || !txt.trim()}>Añadir</button>
      </div>
      <div className="reu-pie">
        <button className="btn-p" onClick={onGuion} disabled={!p.temas.length}>{tratados.length ? "Seguir reunión" : "Empezar reunión"}</button>
        <button className="btn-l" onClick={onHistorial} disabled={!p.n_reuniones}>Historial{p.n_reuniones ? ` (${p.n_reuniones})` : ""}</button>
      </div>
    </section>
  );
}

function ParaVarios({ equipos, onClose, onHecho }) {
  const [txt, setTxt] = useState("");
  const [sel, setSel] = useState(() => new Set(equipos.map((p) => p.id)));
  const [ocupado, setOcupado] = useState(false);
  const todos = sel.size === equipos.length;
  const cambiar = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const guardar = async () => {
    setOcupado(true);
    try { const n = await sb.rpc("equipo_reunion_tema_add", { p_parejas: [...sel], p_texto: txt.trim() }); avisar(`Tema apuntado en ${n} equipo${n === 1 ? "" : "s"}`); onHecho(); }
    catch (e) { avisar(e.message || "No se ha podido guardar", "error"); setOcupado(false); }
  };
  return (
    <Panel titulo="Tema para varios equipos" sub="Se crea un tema en la lista de cada equipo marcado." onClose={onClose}
      pie={<button className="btn-p" onClick={guardar} disabled={ocupado || !txt.trim() || !sel.size}>Añadir a {todos ? "todos los equipos" : `${sel.size} equipo${sel.size === 1 ? "" : "s"}`}</button>}>
      <label className="campo"><span>Tema</span><textarea rows={3} value={txt} onChange={(e) => setTxt(e.target.value)} autoFocus /></label>
      <div className="reu-sel">
        <label><input type="checkbox" checked={todos} onChange={() => setSel(todos ? new Set() : new Set(equipos.map((p) => p.id)))} /> <b>Todos los equipos</b></label>
        {equipos.map((p) => <label key={p.id}><input type="checkbox" checked={sel.has(p.id)} onChange={() => cambiar(p.id)} /> {p.principal} y {p.apoyo}</label>)}
      </div>
    </Panel>
  );
}

function Guion({ p, onCambio, onClose }) {
  const [temas, setTemas] = useState(p.temas);
  const [notas, setNotas] = useState(() => Object.fromEntries(p.temas.map((t) => [t.id, t.nota || ""])));
  const [arrastra, setArrastra] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    // Si cambian los temas por fuera (p. ej. Claude apunta uno), se añaden al final sin perder el orden ni las notas escritas.
    setTemas((ant) => { const ids = new Set(ant.map((t) => t.id)); const nuevos = new Map(p.temas.map((t) => [t.id, t])); return [...ant.filter((t) => nuevos.has(t.id)).map((t) => nuevos.get(t.id)), ...p.temas.filter((t) => !ids.has(t.id))]; });
    setNotas((n) => { const c = { ...n }; p.temas.forEach((t) => { if (!(t.id in c)) c[t.id] = t.nota || ""; }); return c; });
  }, [p.temas]);
  const guardarOrden = async (lista) => {
    setTemas(lista);
    try { await sb.rpc("equipo_reunion_tema_orden", { p_pareja: p.id, p_ids: lista.map((t) => t.id) }); onCambio(); }
    catch (e) { avisar(e.message || "No se ha podido guardar el orden", "error"); }
  };
  const mover = (desde, hasta) => {
    if (desde === hasta || hasta < 0 || hasta >= temas.length) return;
    const l = [...temas]; const [x] = l.splice(desde, 1); l.splice(hasta, 0, x); guardarOrden(l);
  };
  const tratar = async (t, tratado) => {
    try {
      await sb.rpc("equipo_reunion_tema_tratar", { p_id: t.id, p_tratado: tratado, p_nota: notas[t.id] || "" });
      setTemas((l) => l.map((x) => (x.id === t.id ? { ...x, estado: tratado ? "tratado" : "pendiente", nota: notas[t.id] || "" } : x)));
      onCambio();
    } catch (e) { avisar(e.message || "No se ha podido guardar", "error"); }
  };
  const guardarNota = async (t) => {
    if ((t.nota || "") === (notas[t.id] || "")) return;
    try { await sb.rpc("equipo_reunion_tema_tratar", { p_id: t.id, p_tratado: t.estado === "tratado", p_nota: notas[t.id] || "" }); setTemas((l) => l.map((x) => (x.id === t.id ? { ...x, nota: notas[t.id] || "" } : x))); onCambio(); }
    catch (e) { avisar(e.message || "No se ha podido guardar la nota", "error"); }
  };
  const tratados = temas.filter((t) => t.estado === "tratado").length;
  const cerrar = async () => {
    const quedan = temas.length - tratados;
    if (!(await confirmar(`¿Cerrar la reunión con ${tratados} tema${tratados === 1 ? "" : "s"} tratado${tratados === 1 ? "" : "s"}?${quedan ? ` ${quedan} quedará${quedan === 1 ? "" : "n"} pendiente${quedan === 1 ? "" : "s"} para la próxima.` : ""}`))) return;
    setOcupado(true);
    try {
      for (const t of temas) if (t.estado === "tratado" && (t.nota || "") !== (notas[t.id] || "")) await sb.rpc("equipo_reunion_tema_tratar", { p_id: t.id, p_tratado: true, p_nota: notas[t.id] || "" });
      await sb.rpc("equipo_reunion_cerrar", { p_pareja: p.id }); avisar("Reunión guardada en el historial"); onCambio(); onClose();
    } catch (e) { avisar(e.message || "No se ha podido cerrar", "error"); setOcupado(false); }
  };
  return (
    <Panel titulo={`Reunión con ${nombreEquipo(p)}`} sub="Arrastra para cambiar el orden. Marca «Tratado» y escribe lo acordado; lo que no dé tiempo se queda para la próxima." onClose={onClose} ancho="min(720px, 100vw)"
      pie={<button className="btn-p" onClick={cerrar} disabled={ocupado || !tratados}>Cerrar reunión ({tratados} de {temas.length} tratados)</button>}>
      {!temas.length && <p className="sub">No hay temas pendientes.</p>}
      <ol className="reu-guion">
        {temas.map((t, i) => (
          <li key={t.id} className={`${t.estado === "tratado" ? "hecho" : ""} ${arrastra === i ? "arrastrando" : ""}`} draggable
            onDragStart={(e) => { setArrastra(i); e.dataTransfer.effectAllowed = "move"; }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); if (arrastra != null) mover(arrastra, i); setArrastra(null); }}
            onDragEnd={() => setArrastra(null)}>
            <div className="reu-gfila">
              <span className="reu-asa" aria-hidden="true">⋮⋮</span>
              <span className="reu-num">{i + 1}</span>
              <span className="reu-gtexto">{t.texto}<small>Apuntado el {fechaHora(t.apuntado_en)} por {t.apuntado_por || "dirección"}</small></span>
              <span className="reu-flechas">
                <button className="btn-txt" onClick={() => mover(i, i - 1)} disabled={i === 0} aria-label="Subir">↑</button>
                <button className="btn-txt" onClick={() => mover(i, i + 1)} disabled={i === temas.length - 1} aria-label="Bajar">↓</button>
              </span>
              <label className="reu-tratado"><input type="checkbox" checked={t.estado === "tratado"} onChange={(e) => tratar(t, e.target.checked)} /> Tratado</label>
            </div>
            <textarea rows={2} placeholder="Qué se ha acordado (opcional)" value={notas[t.id] || ""} onChange={(e) => setNotas({ ...notas, [t.id]: e.target.value })} onBlur={() => guardarNota(t)} aria-label={`Nota de ${t.texto}`} />
          </li>))}
      </ol>
    </Panel>
  );
}

function Historial({ p, onClose }) {
  const [h, setH] = useState(null);
  useEffect(() => { sb.rpc("equipo_reunion_historial", { p_pareja: p.id }).then((r) => setH(Array.isArray(r) ? r : [])).catch((e) => { avisar(e.message || "No se ha podido cargar", "error"); setH([]); }); }, [p.id]);
  return (
    <Panel titulo={`Historial de ${nombreEquipo(p)}`} sub="Reuniones anteriores, de la más reciente a la más antigua." onClose={onClose} ancho="min(720px, 100vw)">
      {!h ? <Cargando /> : !h.length ? <p className="sub">Aún no hay reuniones cerradas.</p> : h.map((r) => (
        <section key={r.id} className="reu-hist">
          <h4>{new Date(r.fecha).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h4>
          <p className="sub">Con {r.principal} y {r.apoyo}{r.cerrada_por ? ` · cerrada por ${r.cerrada_por}` : ""}</p>
          <ul>{r.temas.map((t, i) => <li key={i}><b>{t.texto}</b>{t.nota ? <span>{t.nota}</span> : <span className="sub">Sin nota</span>}</li>)}</ul>
        </section>))}
    </Panel>
  );
}
