// #257: ficha «Cómo se hace» de cada tarea del cierre de turno.
// Las fichas las escribe dirección en el panel (Documentos → Documentación interna → Protocolos → Fichas de tareas).
// Aquí solo se leen: siempre la última versión publicada. La foto de referencia se pide al abrir la ficha.
import { useEffect, useState } from "react";
import { F, SF, C } from "../lib/styles.js";
import { sb } from "../lib/supabase.js";

// Última versión de la ficha de cada tarea: { [tarea_id]: ficha }
export function useFichasTareas() {
  const [fichas, setFichas] = useState({});
  useEffect(() => {
    let vivo = true;
    sb.select("cierre_tarea_fichas", "select=id,tarea_id,version,donde,comprobaciones,foto_id,publicada_en&order=tarea_id.asc,version.desc")
      .then((d) => { if (!vivo) return; const m = {}; (d || []).forEach((f) => { if (!m[f.tarea_id]) m[f.tarea_id] = f; }); setFichas(m); })
      .catch(() => { if (vivo) setFichas({}); });
    return () => { vivo = false; };
  }, []);
  return fichas;
}

export function BotonComoSeHace({ onClick }) {
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onClick(); }}
      style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 6, background: "#F4EFE6", color: C.goldSub, border: "none", borderRadius: 999, padding: "5px 11px", fontFamily: F, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
      Cómo se hace
    </button>
  );
}

export function FichaComoSeHace({ titulo, ficha, onClose }) {
  const [foto, setFoto] = useState(null); // null = cargando / sin foto; string = data URL
  const [fotoErr, setFotoErr] = useState(false);
  useEffect(() => {
    setFoto(null); setFotoErr(false);
    if (!ficha?.foto_id) return;
    sb.select("cierre_fichas_fotos", `select=datos&id=eq.${ficha.foto_id}`).then((d) => setFoto(d?.[0]?.datos || null)).catch(() => setFotoErr(true));
  }, [ficha?.foto_id]);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  if (!ficha) return null;
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(44,44,44,.45)", zIndex: 1000, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div role="dialog" aria-label={`Cómo se hace: ${titulo}`} onClick={(e) => e.stopPropagation()}
        style={{ background: C.cream, width: "100%", maxWidth: 520, maxHeight: "90vh", overflowY: "auto", borderRadius: "20px 20px 0 0", padding: "18px 18px 26px", boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: C.mutL }}>Cómo se hace</div>
            <div style={{ fontFamily: SF, fontSize: 21, color: C.char, lineHeight: 1.2, marginTop: 2 }}>{titulo}</div>
          </div>
          <button onClick={onClose} aria-label="Cerrar" style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 999, width: 34, height: 34, fontSize: 18, lineHeight: 1, color: C.mut, cursor: "pointer", flexShrink: 0 }}>×</button>
        </div>
        {ficha.donde && (
          <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "10px 12px", marginBottom: 12 }}>
            <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: C.mutL, marginBottom: 3 }}>Dónde</div>
            <div style={{ fontFamily: F, fontSize: 14, color: C.char, lineHeight: 1.45 }}>{ficha.donde}</div>
          </div>
        )}
        <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: C.mutL, margin: "0 2px 6px" }}>Está hecha cuando…</div>
        <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "4px 12px", marginBottom: 12 }}>
          {(ficha.comprobaciones || []).map((c, i) => (
            <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "9px 0", borderTop: i ? `1px solid ${C.brdL}` : "none" }}>
              <span style={{ width: 16, height: 16, borderRadius: 5, border: `2px solid ${C.brd}`, flexShrink: 0, marginTop: 1 }} />
              <span style={{ fontFamily: F, fontSize: 14, color: C.char, lineHeight: 1.4 }}>{c}</span>
            </div>
          ))}
        </div>
        {ficha.foto_id && (fotoErr ? null : foto ? (
          <div style={{ marginBottom: 6 }}>
            <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: C.mutL, margin: "0 2px 6px" }}>Así tiene que quedar</div>
            <img src={foto} alt={`Foto de referencia: ${titulo}`} style={{ width: "100%", borderRadius: 12, display: "block", border: `1px solid ${C.brdL}` }} />
          </div>
        ) : <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, textAlign: "center", padding: 10 }}>Cargando la foto de referencia…</div>)}
      </div>
    </div>
  );
}
