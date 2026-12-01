import { useEffect, useRef, useState } from "react";
import { F, SF, C, btnGhost } from "../lib/styles.js";
import { sb } from "../lib/supabase.js";

// #250 · «¿Tienes una duda?» en «Recepcionar pedido» (prueba): chat que explica cómo hacerlo con la guía de recepción.
// Solo explica: no cambia nada del pedido. Lo que es cosa de dirección lo manda a preguntar a Javi por WhatsApp.
// contexto(): foto del pedido en pantalla (proveedor, líneas y lo que pregunta cada una); lineas: [{k, texto, etiqueta}] para elegir sobre cuál es la duda.
export function ChatAyudaRecepcion({ contexto, lineas = [] }) {
  const [abierto, setAbierto] = useState(false);
  const [chatId, setChatId] = useState(null);
  const [mensajes, setMensajes] = useState([]);
  const [texto, setTexto] = useState("");
  const [linea, setLinea] = useState("");
  const [busy, setBusy] = useState(false);
  const fin = useRef(null);
  useEffect(() => { if (abierto) fin.current?.scrollIntoView({ block: "end" }); }, [mensajes, abierto, busy]);
  useEffect(() => {
    if (!abierto) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [abierto]);

  const enviar = async () => {
    const t = texto.trim();
    if (!t || busy) return;
    setTexto(""); setBusy(true);
    setMensajes((m) => [...m, { rol: "yo", texto: t }]);
    try {
      const cx = { ...(contexto ? contexto() : {}) };
      const sel = lineas.find((l) => l.k === linea);
      if (sel) cx.linea = sel.texto;
      const r = await sb.fn("recepcion-ayuda", { accion: "enviar", chat_id: chatId, texto: t, contexto: cx });
      setChatId(r.chat_id);
      setMensajes((m) => [...m, { rol: "ayuda", texto: r.respuesta, tipo: r.tipo }]);
    } catch (e) {
      setMensajes((m) => [...m, { rol: "ayuda", tipo: "error", texto: "No he podido responder ahora. Si no lo tienes claro, no confirmes: deja el pedido sin terminar y pregúntale a Javi por WhatsApp." }]);
    }
    setBusy(false);
  };
  const nueva = () => { setChatId(null); setMensajes([]); setTexto(""); setLinea(""); };

  return (
    <>
      <button type="button" onClick={() => setAbierto(true)}
        style={{ ...btnGhost, width: "100%", minHeight: 46, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, borderColor: "#C9A24A", background: "#FFFBF1", color: "#6B4A0C" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z" /><path d="M9.5 9.5a2.5 2.5 0 0 1 4.8 1c0 1.7-2.3 2-2.3 3.5M12 17h.01" /></svg>
        ¿Tienes una duda?
      </button>
      {abierto && (
        <div role="dialog" aria-modal="true" aria-label="Chat de ayuda" style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(30,25,15,.45)", display: "flex", alignItems: "flex-end", justifyContent: "center" }} onClick={(e) => { if (e.target === e.currentTarget) setAbierto(false); }}>
          <div style={{ background: C.cream, width: "100%", maxWidth: 560, height: "88vh", borderRadius: "20px 20px 0 0", display: "flex", flexDirection: "column", boxShadow: "0 -6px 30px rgba(0,0,0,.18)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "14px 16px 10px", borderBottom: `1px solid ${C.brdL}` }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: SF, fontSize: 20, color: C.char }}>Chat de ayuda</div>
                <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut }}>Te explica cómo hacerlo. No cambia nada del pedido.</div>
              </div>
              {mensajes.length > 0 && <button type="button" onClick={nueva} style={{ ...btnGhost, padding: "8px 10px", fontSize: 12.5 }}>Otra duda</button>}
              <button type="button" onClick={() => setAbierto(false)} style={{ ...btnGhost, padding: "8px 12px", fontSize: 13 }}>Cerrar</button>
            </div>
            <div style={{ flex: 1, overflowY: "auto", padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
              {!mensajes.length && (
                <div style={{ fontFamily: F, fontSize: 13.5, color: C.mut, lineHeight: 1.45 }}>
                  Cuéntame qué te pasa con este pedido: qué te sale en pantalla, qué pone el papel o qué no sabes qué hacer. Si me falta algo te lo pregunto.
                  <div style={{ marginTop: 6 }}>Si es cosa de dirección te diré que lo dejes sin terminar y le preguntes a Javi.</div>
                </div>
              )}
              {mensajes.map((m, i) => {
                const yo = m.rol === "yo", javi = m.tipo === "pasar_a_javi" || m.tipo === "tope" || m.tipo === "error";
                return (
                  <div key={i} style={{ alignSelf: yo ? "flex-end" : "flex-start", maxWidth: "88%", background: yo ? C.char : javi ? "#FBF0DA" : "#fff", color: yo ? "#fff" : C.char, border: yo ? "none" : `1px solid ${javi ? "#E0B94A" : C.brdL}`, borderRadius: yo ? "16px 16px 4px 16px" : "16px 16px 16px 4px", padding: "9px 12px", fontFamily: F, fontSize: 14, lineHeight: 1.45, whiteSpace: "pre-wrap" }}>
                    {javi && <div style={{ fontSize: 11.5, fontWeight: 700, color: "#6B4A0C", marginBottom: 3 }}>Pregúntale a Javi por WhatsApp</div>}
                    {m.texto}
                  </div>
                );
              })}
              {busy && <div style={{ alignSelf: "flex-start", fontFamily: F, fontSize: 13, color: C.mut }}>Pensando…</div>}
              <div ref={fin} />
            </div>
            <div style={{ borderTop: `1px solid ${C.brdL}`, padding: "10px 16px calc(12px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 8, background: "#fff" }}>
              {lineas.length > 0 && (
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontFamily: F, fontSize: 12, color: C.mut }}>
                  ¿Es sobre un producto del pedido? (si no, déjalo así)
                  <select value={linea} onChange={(e) => setLinea(e.target.value)} style={{ height: 40, border: `1px solid ${C.brd}`, borderRadius: 10, fontFamily: F, fontSize: 14, color: C.char, background: "#fff", padding: "0 8px" }}>
                    <option value="">Sobre el pedido en general</option>
                    {lineas.map((l) => <option key={l.k} value={l.k}>{l.etiqueta}</option>)}
                  </select>
                </label>
              )}
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} maxLength={1500} placeholder="Escribe tu duda…" aria-label="Escribe tu duda"
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } }}
                  style={{ flex: 1, resize: "none", border: `1.5px solid ${C.brd}`, borderRadius: 12, padding: "10px 12px", fontFamily: F, fontSize: 15, color: C.char, boxSizing: "border-box" }} />
                <button type="button" onClick={enviar} disabled={busy || !texto.trim()} style={{ height: 48, padding: "0 16px", borderRadius: 12, border: "none", background: C.char, color: C.gold, fontFamily: F, fontSize: 14.5, fontWeight: 700, cursor: busy || !texto.trim() ? "default" : "pointer", opacity: busy || !texto.trim() ? 0.5 : 1 }}>Enviar</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
