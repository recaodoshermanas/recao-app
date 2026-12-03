// Personas · Documentos · Documentación interna · Protocolos · Fichas de tareas (#257)
// Registro de todas las tareas del cierre de turno con su ficha «Cómo se hace»: dónde, comprobaciones (una por línea)
// y foto de referencia. Solo dirección escribe. Cada guardado crea una versión nueva; las anteriores se conservan
// con su fecha, para saber qué ficha valía en cada cierre. La app de las trabajadoras muestra siempre la última.
import { useCallback, useEffect, useState } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { Cargando, avisar } from "../ui.jsx";

const DIAS = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const fecha = (ts) => (ts ? new Date(ts).toLocaleString("es-ES", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const cuando = (t) => (t.dia_semana ? DIAS[t.dia_semana] : "Todos los días");

// Reduce la foto en el navegador (máx. 1280 px, JPEG) para que cargue rápido en el móvil
const reducirFoto = (archivo) => new Promise((ok, mal) => {
  const url = URL.createObjectURL(archivo);
  const img = new Image();
  img.onload = () => {
    const max = 1280, k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", 0.8));
  };
  img.onerror = () => { URL.revokeObjectURL(url); mal(new Error("No se ha podido leer la foto")); };
  img.src = url;
});

export function FichasTareas() {
  const [d, setD] = useState(null);
  const [abierta, setAbierta] = useState(null);
  const cargar = useCallback(async () => {
    try {
      const [tareas, fichas] = await Promise.all([
        sb.select("cierre_tareas", "select=id,turno,orden,texto,dia_semana,grupo&activa=eq.true&order=turno.asc,orden.asc"),
        sb.select("cierre_tarea_fichas", "select=id,tarea_id,version,donde,comprobaciones,foto_id,publicada_en&order=tarea_id.asc,version.desc"),
      ]);
      setD({ tareas, fichas });
    } catch (e) { avisar(e.message || "No se han podido cargar las fichas", "mal"); setD((x) => x || { tareas: [], fichas: [] }); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  if (!d) return <Cargando texto="Cargando fichas de tareas…" />;

  const versiones = (id) => d.fichas.filter((f) => f.tarea_id === id);
  const sinFoto = d.tareas.filter((t) => { const v = versiones(t.id)[0]; return !v || !v.foto_id; }).length;
  const orden = (a, b) => (a.dia_semana || 0) - (b.dia_semana || 0) || a.orden - b.orden;
  const bloques = ["mañana", "tarde"].map((tn) => ({ tn, tareas: d.tareas.filter((t) => t.turno === tn).sort(orden) }));

  return (
    <>
      <div className="head"><div><h2>Fichas de tareas</h2><p className="sub">Cómo se hace cada tarea del cierre de turno: dónde, qué tiene que estar hecho (una comprobación por línea) y la foto de cómo tiene que quedar. Las trabajadoras la ven con el botón «Cómo se hace» al cerrar el turno; siempre la última versión guardada aquí. Cada cambio guarda una versión nueva con su fecha.</p></div></div>
      {sinFoto > 0 && <p className="pf" style={{ margin: "0 0 10px" }}>{sinFoto} {sinFoto === 1 ? "tarea sin foto" : "tareas sin foto"} de referencia.</p>}
      {bloques.map(({ tn, tareas }) => (
        <div key={tn} style={{ marginBottom: 16 }}>
          <div className="pf" style={{ padding: "4px 2px 6px", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em", fontSize: 11 }}>Turno de {tn}</div>
          <div className="card" style={{ padding: 0 }}>
            {tareas.map((t, i) => {
              const vs = versiones(t.id); const v = vs[0]; const ab = abierta === t.id;
              return (
                <div key={t.id} style={{ borderTop: i ? "1px solid var(--line)" : "none" }}>
                  <div onClick={() => setAbierta(ab ? null : t.id)} style={{ display: "flex", gap: "4px 12px", alignItems: "center", flexWrap: "wrap", padding: "11px 14px", cursor: "pointer" }}>
                    <span style={{ flex: "1 1 220px", minWidth: 0 }}>
                      <b style={{ display: "block" }}>{t.texto}</b>
                      <span className="pf">{cuando(t)}{v ? ` · ${v.comprobaciones.length} ${v.comprobaciones.length === 1 ? "comprobación" : "comprobaciones"} · v${v.version} desde ${fecha(v.publicada_en)}` : ""}</span>
                    </span>
                    {!v ? <span className="chip-mal">Sin ficha</span> : !v.foto_id ? <span className="pf" style={{ fontWeight: 700 }}>Sin foto</span> : null}
                    <button className="btn-l" onClick={(e) => { e.stopPropagation(); setAbierta(ab ? null : t.id); }}>{ab ? "Cerrar" : v ? "Ver / cambiar" : "Escribir ficha"}</button>
                  </div>
                  {ab && <Editor key={`${t.id}-${v?.version || 0}`} tarea={t} vs={vs} todas={d} onGuardado={cargar} />}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}

function Foto({ id, alto = 220 }) {
  const [src, setSrc] = useState(null);
  useEffect(() => { setSrc(null); if (id) sb.select("cierre_fichas_fotos", `select=datos&id=eq.${id}`).then((r) => setSrc(r?.[0]?.datos || "")).catch(() => setSrc("")); }, [id]);
  if (!id) return null;
  if (src === null) return <p className="pf">Cargando foto…</p>;
  if (!src) return <p className="pf">No se ha podido cargar la foto.</p>;
  return <img src={src} alt="Foto de referencia" style={{ maxWidth: "100%", maxHeight: alto, borderRadius: 10, border: "1px solid var(--line)", display: "block" }} />;
}

function Editor({ tarea, vs, todas, onGuardado }) {
  const v = vs[0];
  const [donde, setDonde] = useState(v?.donde || "");
  const [lineas, setLineas] = useState(v?.comprobaciones?.length ? [...v.comprobaciones] : [""]);
  const [fotoId, setFotoId] = useState(v?.foto_id || null);
  const [fotoNueva, setFotoNueva] = useState(null); // data URL pendiente de subir
  const [busy, setBusy] = useState(false);
  const [verVer, setVerVer] = useState(null);
  const [momento, setMomento] = useState("");

  const mover = (i, d) => setLineas((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return n; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const elegirFoto = async (f) => { if (!f) return; try { setFotoNueva(await reducirFoto(f)); } catch (e) { avisar(e.message, "mal"); } };
  const copiarDe = (id) => {
    const o = todas.fichas.find((f) => f.tarea_id === Number(id)); if (!o) return;
    setDonde(o.donde || ""); setLineas([...o.comprobaciones]); setFotoId(o.foto_id || null); setFotoNueva(null);
    avisar("Copiada. Revísala y pulsa «Guardar» para publicarla.");
  };
  const guardar = async () => {
    const c = lineas.map((x) => x.trim()).filter(Boolean);
    if (!c.length) { avisar("Escribe al menos una comprobación", "mal"); return; }
    setBusy(true);
    try {
      let fid = fotoId;
      if (fotoNueva) fid = await sb.rpc("cierre_ficha_subir_foto", { p_datos: fotoNueva });
      const ver = await sb.rpc("cierre_ficha_guardar", { p_tarea_id: tarea.id, p_donde: donde, p_comprobaciones: c, p_foto_id: fid });
      avisar(v && ver === v.version ? "No había cambios" : `Guardada la versión ${ver}. La app ya muestra la ficha nueva.`);
      setFotoNueva(null);
      onGuardado();
    } catch (e) { avisar(e.message || "No se ha podido guardar", "mal"); }
    setBusy(false);
  };
  // Qué versión valía en un momento dado (p. ej. la hora de inicio de un turno pasado)
  const valia = momento ? [...vs].sort((a, b) => b.version - a.version).find((x) => new Date(x.publicada_en) <= new Date(momento)) : null;
  const otras = todas.tareas.filter((t) => t.id !== tarea.id && todas.fichas.some((f) => f.tarea_id === t.id));

  return (
    <div style={{ borderTop: "1px solid var(--line)", padding: "12px 14px 16px", maxWidth: 720 }}>
      <label className="campo">Dónde<textarea rows={2} value={donde} onChange={(e) => setDonde(e.target.value)} placeholder="Opcional. P. ej.: puerta de entrada, fachada y poyetes. Los escalones no." /></label>
      <div className="pf" style={{ fontWeight: 700, margin: "4px 0 6px" }}>Está hecha cuando… (una comprobación por línea; nada de varias cosas en una línea)</div>
      {lineas.map((x, i) => (
        <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 6 }}>
          <input value={x} onChange={(e) => setLineas((l) => l.map((y, j) => (j === i ? e.target.value : y)))} style={{ flex: 1, minWidth: 0 }} aria-label={`Comprobación ${i + 1}`} />
          <button className="btn-l" style={{ padding: "6px 9px" }} disabled={i === 0} onClick={() => mover(i, -1)} aria-label="Subir">↑</button>
          <button className="btn-l" style={{ padding: "6px 9px" }} disabled={i === lineas.length - 1} onClick={() => mover(i, 1)} aria-label="Bajar">↓</button>
          <button className="btn-l" style={{ padding: "6px 9px" }} onClick={() => setLineas((l) => (l.length > 1 ? l.filter((_, j) => j !== i) : [""]))} aria-label="Quitar">×</button>
        </div>
      ))}
      <button className="btn-txt" onClick={() => setLineas((l) => [...l, ""])}>+ Añadir comprobación</button>

      <div className="pf" style={{ fontWeight: 700, margin: "14px 0 6px" }}>Foto de referencia (cómo tiene que quedar)</div>
      {fotoNueva ? <img src={fotoNueva} alt="Foto nueva" style={{ maxWidth: "100%", maxHeight: 220, borderRadius: 10, border: "1px solid var(--line)", display: "block" }} /> : fotoId ? <Foto id={fotoId} /> : <p className="pf" style={{ marginTop: 0 }}>Sin foto. La ficha sale sin foto en la app.</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "8px 0 14px" }}>
        <label className="btn-l" style={{ display: "inline-block" }}>{fotoId || fotoNueva ? "Cambiar foto" : "Subir foto"}<input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { elegirFoto(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {(fotoId || fotoNueva) && <button className="btn-txt" onClick={() => { setFotoId(null); setFotoNueva(null); }}>Quitar foto</button>}
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn-p" disabled={busy} onClick={guardar}>{busy ? "Guardando…" : v ? "Guardar versión nueva" : "Guardar ficha"}</button>
        {otras.length > 0 && (
          <select value="" onChange={(e) => copiarDe(e.target.value)} style={{ maxWidth: 300 }} aria-label="Copiar la ficha de otra tarea">
            <option value="">Copiar la ficha de otra tarea…</option>
            {otras.map((t) => <option key={t.id} value={t.id}>{t.texto} · {t.turno} · {cuando(t)}</option>)}
          </select>
        )}
      </div>

      {vs.length > 0 && (
        <>
          <h4 style={{ margin: "22px 0 4px", fontSize: 14 }}>Versiones</h4>
          {vs.map((x, i) => (
            <div key={x.id} style={{ borderTop: "1px solid var(--line)", padding: "8px 0" }}>
              <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
                <b>v{x.version}</b>
                <span className="pf" style={{ color: "inherit", display: "inline" }}>{i === 0 ? "Vigente" : "Anterior"} · publicada {fecha(x.publicada_en)}{i > 0 ? ` · valió hasta ${fecha(vs[i - 1].publicada_en)}` : ""}{x.foto_id ? " · con foto" : " · sin foto"}</span>
                <button className="btn-txt" style={{ marginLeft: "auto" }} onClick={() => setVerVer(verVer === x.id ? null : x.id)}>{verVer === x.id ? "Ocultar" : "Ver"}</button>
              </div>
              {verVer === x.id && <ContenidoFicha f={x} />}
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", marginTop: 12 }}>
            <label className="campo" style={{ marginBottom: 0 }}>¿Qué ficha valía el…?<input type="datetime-local" value={momento} onChange={(e) => setMomento(e.target.value)} /></label>
            {momento && <span className="pf" style={{ paddingBottom: 8 }}>{valia ? `La v${valia.version} (publicada ${fecha(valia.publicada_en)}).` : "Ninguna: la ficha todavía no existía."}</span>}
          </div>
        </>
      )}
    </div>
  );
}

function ContenidoFicha({ f }) {
  return (
    <div style={{ background: "var(--grid)", borderRadius: 10, padding: "10px 12px", margin: "6px 0 4px", fontSize: 13.5 }}>
      {f.donde && <p style={{ margin: "0 0 6px" }}><b>Dónde:</b> {f.donde}</p>}
      <ul style={{ margin: "0 0 6px", paddingLeft: 18 }}>{f.comprobaciones.map((c, i) => <li key={i}>{c}</li>)}</ul>
      {f.foto_id && <Foto id={f.foto_id} alto={160} />}
    </div>
  );
}
