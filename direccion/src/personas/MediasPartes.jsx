// #268: «A medias» marcada con la ficha (Seguimiento → Turnos y Decisiones)
// #268: «A medias» marcada con la ficha: lo hecho (✓) y lo que faltó (✗), con el comentario
export const mediasDe = (x) => { const m = x && x.medias; const r = Array.isArray(m) ? m[0] : m; return r && Array.isArray(r.comprobaciones) ? r : null; };
export function MediasPartes({ p, sinTitulo }) {
  if (!p) return null;
  const h = p.hechas || [], n = h.filter(Boolean).length;
  return (
    <small className="medias-partes">
      {!sinTitulo && <b style={{ color: "#C27C0E" }}>A medias · {n}/{p.comprobaciones.length}</b>}
      {p.comprobaciones.map((c, k) => <span key={k} style={{ display: "block", color: h[k] ? "var(--muted)" : "inherit" }}><b style={{ color: h[k] ? "#1E7A46" : "#B23A2C", display: "inline-block", width: 14 }}>{h[k] ? "✓" : "✗"}</b>{c}</span>)}
      {p.comentario && <span style={{ display: "block", fontStyle: "italic" }}>“{p.comentario}”</span>}
    </small>
  );
}
