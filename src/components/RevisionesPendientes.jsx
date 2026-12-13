import { useEffect, useState } from "react";
import { F, SF, C, SHADOW, inp, btnDark, btnGhost } from "../lib/styles.js";
import { sb } from "../lib/supabase.js";

// #284 · «Revisiones pendientes» en «Recepcionar pedido»: preguntas del agente de revisión sobre pedidos que ella ya ha confirmado.
// Solo las ve quien confirmó el pedido. Al contestar, el agente vuelve a revisarlo y se lo pasa a Javi. No cambia nada del pedido.
const card = { background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 18, padding: 16, boxShadow: SHADOW.card, display: "flex", flexDirection: "column", gap: 10 };
const fecha = (d) => (d ? new Date(d).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" }) : "");

function Revision({ r, onHecha }) {
  const [resp, setResp] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const pregs = (r.preguntas || []).filter((p) => !p.respuesta);
  const listo = pregs.every((p) => String(resp[p.id] || "").trim());
  const enviar = async () => {
    if (!listo || busy) return;
    setBusy(true); setMsg("");
    try {
      await sb.rpc("recepcion_revision_responder", { p_id: r.id, p_respuestas: pregs.map((p) => ({ id: p.id, respuesta: String(resp[p.id]).trim() })) });
      onHecha();
    } catch (e) { setMsg((e.message || "No se ha podido enviar").replace(/^RPC \S+: \d+ /, "").replace(/^.*"message":"([^"]+)".*$/, "$1")); }
    setBusy(false);
  };
  return (
    <div style={card}>
      <div>
        <div style={{ fontFamily: SF, fontSize: 19 }}>{r.proveedor}</div>
        <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>{[r.doc_numero, r.confirmado_en ? `recepcionado el ${fecha(r.confirmado_en)}` : null].filter(Boolean).join(" · ")}</div>
      </div>
      {pregs.map((p, i) => (
        <div key={p.id} style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: i ? 10 : 0, borderTop: i ? `1px solid ${C.brdL}` : "none" }}>
          {p.linea && <div style={{ fontFamily: F, fontSize: 12, color: C.mut }}>En la factura: «{p.linea}»</div>}
          <div style={{ fontFamily: F, fontSize: 15, fontWeight: 600, color: C.char }}>{p.texto}</div>
          {p.opciones?.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {p.opciones.map((o) => {
                const sel = resp[p.id] === o;
                return <button key={o} type="button" aria-pressed={sel} onClick={() => setResp((x) => ({ ...x, [p.id]: o }))}
                  style={{ ...btnGhost, padding: "10px 14px", minHeight: 44, fontSize: 14, background: sel ? C.char : "#fff", color: sel ? "#fff" : C.char, borderColor: sel ? C.char : C.brd }}>{o}</button>;
              })}
            </div>
          )}
          <label style={{ position: "absolute", left: -9999 }} htmlFor={`rv-${r.id}-${p.id}`}>Tu respuesta</label>
          <input id={`rv-${r.id}-${p.id}`} type="text" value={p.opciones?.includes(resp[p.id]) ? "" : resp[p.id] || ""} onChange={(e) => setResp((x) => ({ ...x, [p.id]: e.target.value }))}
            placeholder={p.opciones?.length ? "U otra respuesta…" : "Tu respuesta…"} style={inp} />
        </div>
      ))}
      {msg && <div role="alert" style={{ fontFamily: F, fontSize: 13, color: "#A3362B" }}>{msg}</div>}
      <button type="button" disabled={!listo || busy} onClick={enviar} style={{ ...btnDark, opacity: !listo || busy ? 0.55 : 1 }}>{busy ? "Enviando…" : "Enviar respuesta"}</button>
    </div>
  );
}

export function RevisionesPendientes({ onVolver, onCambio }) {
  const [lista, setLista] = useState(null);
  const [gracias, setGracias] = useState(false);
  const cargar = () => sb.rpc("recepcion_revision_mias").then((r) => { const l = Array.isArray(r) ? r : []; setLista(l); onCambio && onCambio(l.length); }).catch(() => setLista([]));
  useEffect(() => { cargar(); }, []);
  return (
    <div style={{ padding: "18px 16px 28px", display: "flex", flexDirection: "column", gap: 12, maxWidth: 540, margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ fontFamily: SF, fontSize: 21 }}>Revisiones pendientes</div>
        <button type="button" onClick={onVolver} style={{ ...btnGhost, padding: "0 14px", height: 40 }}>Volver</button>
      </div>
      <p style={{ margin: 0, fontFamily: F, fontSize: 13, color: C.mut }}>Al revisar los pedidos que has recepcionado ha salido alguna duda. Contesta con lo que viste al recibirlo; no cambia nada del pedido (lo revisa Javi).</p>
      {gracias && <div role="status" style={{ fontFamily: F, fontSize: 13.5, background: "#EAF4EE", color: "#1E6B3C", borderRadius: 12, padding: "10px 12px" }}>Gracias, respuesta enviada.</div>}
      {lista === null ? <div style={{ fontFamily: F, fontSize: 14, color: C.mut }}>Cargando…</div>
        : lista.length === 0 ? <div style={{ ...card, alignItems: "center", textAlign: "center" }}><div style={{ fontFamily: F, fontSize: 14, color: C.mut }}>No tienes preguntas pendientes.</div></div>
        : lista.map((r) => <Revision key={r.id} r={r} onHecha={() => { setGracias(true); cargar(); }} />)}
    </div>
  );
}
