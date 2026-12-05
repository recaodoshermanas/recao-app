// #268: «A medias» con la ficha. Al dejar una tarea a medias se marca en su ficha lo que SÍ se ha hecho;
// lo que no se marca queda pendiente. Lo comprueba y lo guarda el servidor (cerrar_turno_v5 / cerrar_tareas_apoyo_v3).
import { useEffect, useState } from "react";
import { F, C } from "../lib/styles.js";
import { sb } from "../lib/supabase.js";

const AMBAR = "#C27C0E";
const sinAcentos = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const limpio = (s) => String(s || "").replace(/\.\s*$/, "");

// Mismo criterio que la base de datos (cierre_medias_usa_ficha): caducidades, chacina, subir facturas y
// «Picar paquetería» siguen como antes; hace falta una ficha con al menos 2 comprobaciones.
export function usaFichaMedias(texto, ficha, tienePaq) {
  if (tienePaq || !ficha || (ficha.comprobaciones || []).length < 2) return false;
  const t = sinAcentos(texto);
  return !(t.startsWith("revision de caducidad") || t.startsWith("revisar la chacina") || t.startsWith("subir facturas"));
}

// Error de lo marcado (o null si se puede guardar)
export function errorMedias(texto, ficha, mp) {
  const n = ((mp && mp.hechas) || []).length, m = (ficha.comprobaciones || []).length;
  if (n === 0) return `En «${texto}» no has marcado nada: si no has hecho nada, es «No hecha»`;
  if (n >= m) return `En «${texto}» lo has marcado todo: si está todo, es «Hecha»`;
  return null;
}

export function resumenMedias(ficha, mp) {
  const h = (mp && mp.hechas) || [], l = ficha.comprobaciones || [];
  const falta = l.filter((_, i) => !h.includes(i)).map(limpio);
  return `Hecho ${h.length} de ${l.length} · Falta: ${falta.join(" · ")}`;
}

// Lo que se envía al servidor
export const paraEnviar = (ficha, mp) => ({ ficha_id: ficha.id, hechas: [...((mp && mp.hechas) || [])].sort((a, b) => a - b), comentario: ((mp && mp.com) || "").replace(/\s+/g, " ").trim() || null });

// Casillas de la ficha + resumen + comentario opcional
export function MediasPartesEditor({ ficha, valor, onChange, nota }) {
  const h = (valor && valor.hechas) || [], com = (valor && valor.com) || "";
  const l = ficha.comprobaciones || [];
  const toggle = (i) => onChange({ hechas: h.includes(i) ? h.filter((x) => x !== i) : [...h, i], com });
  const falta = l.filter((_, i) => !h.includes(i));
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: AMBAR, marginBottom: 8 }}>Marca lo que SÍ has dejado hecho</div>
      <div style={{ background: "#FDF6E8", border: "1px solid #EBCB8F", borderRadius: 10, padding: "2px 10px" }}>
        {l.map((c, i) => { const on = h.includes(i); return (
          <button key={i} type="button" onClick={() => toggle(i)} style={{ display: "flex", width: "100%", gap: 10, alignItems: "flex-start", textAlign: "left", background: "none", border: "none", borderTop: i ? "1px solid #F1DDB5" : "none", padding: "9px 0", cursor: "pointer" }}>
            <span style={{ width: 20, height: 20, borderRadius: 6, flexShrink: 0, marginTop: 0, border: `2px solid ${on ? C.grn : C.brd}`, background: on ? C.grn : "#fff", color: "#fff", fontSize: 13, fontWeight: 800, lineHeight: "16px", textAlign: "center" }}>{on ? "✓" : ""}</span>
            <span style={{ fontFamily: F, fontSize: 13.5, color: C.char, lineHeight: 1.4 }}>{c}</span>
          </button>); })}
      </div>
      {h.length > 0 && (
        <div style={{ fontFamily: F, fontSize: 12.5, color: "#7A4E06", marginTop: 8, lineHeight: 1.45 }}>
          <b>Hecho: {h.length} de {l.length}</b>{falta.length > 0 && h.length < l.length ? <> · Falta: {falta.map(limpio).join(" · ")}</> : null}
        </div>
      )}
      {h.length === 0 && <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 6, lineHeight: 1.4 }}>Si no has hecho nada, es «No hecha».</div>}
      {l.length > 0 && h.length === l.length && <div style={{ fontFamily: F, fontSize: 11.5, color: C.red, marginTop: 6, lineHeight: 1.4 }}>Lo has marcado todo: si está todo, es «Hecha».</div>}
      <input value={com} onChange={(e) => onChange({ hechas: h, com: e.target.value.slice(0, 300) })} maxLength={300} placeholder="Comentario (opcional)" style={{ marginTop: 8, width: "100%", boxSizing: "border-box", padding: "9px 12px", background: "#fff", border: "1px solid #EBCB8F", borderRadius: 10, fontFamily: F, fontSize: 12.5, color: C.char, outline: "none" }} />
      {nota && <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 6, lineHeight: 1.4 }}>{nota}</div>}
    </div>
  );
}

// Lista ✓ / ✗ de lo que quedó hecho y lo que falta (para verlo después)
export function MediasPartesVer({ partes, compacto }) {
  if (!partes) return null;
  const l = partes.comprobaciones || [], h = partes.hechas || [];
  const n = h.filter(Boolean).length;
  return (
    <div style={{ marginTop: 5 }}>
      <div style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: AMBAR }}>A medias · {n}/{l.length}</div>
      {l.map((c, i) => (
        <div key={i} style={{ display: "flex", gap: 6, fontFamily: F, fontSize: compacto ? 11.5 : 12, lineHeight: 1.4, color: h[i] ? "#1E7A46" : "#B23A2C", marginTop: 2 }}>
          <span style={{ fontWeight: 800, width: 12, flexShrink: 0 }}>{h[i] ? "✓" : "✗"}</span><span style={{ color: h[i] ? C.mut : C.char }}>{c}</span>
        </div>
      ))}
      {partes.comentario && <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 3, fontStyle: "italic" }}>“{partes.comentario}”</div>}
    </div>
  );
}

// Lo marcado de varias tareas a medias del cierre: { [cierre_item_id]: partes }
export function useMediasPartes(ids) {
  const [m, setM] = useState({});
  const clave = (ids || []).filter(Boolean).map(Number).sort((a, b) => a - b).join(",");
  useEffect(() => {
    let vivo = true;
    if (!clave) { setM({}); return; }
    sb.select("cierre_medias_partes", `select=cierre_item_id,comprobaciones,hechas,comentario&cierre_item_id=in.(${clave})`)
      .then((d) => { if (!vivo) return; const r = {}; (d || []).forEach((x) => { r[x.cierre_item_id] = x; }); setM(r); })
      .catch(() => { if (vivo) setM({}); });
    return () => { vivo = false; };
  }, [clave]);
  return m;
}
