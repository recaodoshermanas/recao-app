// Mis vacaciones · Cambio a un bloque de verano libre (#300).
// Con la ronda publicada, quien tiene bloque puede pedir pasarse a uno libre (que empiece dentro de más de 3 meses).
// No se mueve nada hasta que dirección acepta. Una petición pendiente a la vez y un solo cambio aceptado al año.
import { useEffect, useState } from "react";
import { F, C } from "../lib/styles.js";
import { sb } from "../lib/supabase.js";

const dm = (s) => { if (!s) return ""; const d = new Date(String(s).slice(0, 10) + "T12:00:00"); return d.toLocaleDateString("es-ES", { day: "numeric", month: "short" }); };
const caja = { background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 16, padding: "13px 15px", marginBottom: 12 };
const sub = { fontFamily: F, fontSize: 12.5, color: C.mut, lineHeight: 1.45 };
const errTxt = (e) => { const t = String(e?.message || ""); const m = t.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/); try { return m ? JSON.parse('"' + m[1] + '"') : (t || "No se ha podido pedir el cambio"); } catch (x) { return t; } };

export function VeranoCambioBloque() {
  const [d, setD] = useState(null);
  const [abierto, setAbierto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const cargar = () => sb.rpc("vac_verano_cambio_mio").then((r) => setD(Array.isArray(r) ? r : [])).catch(() => setD([]));
  useEffect(() => { cargar(); }, []);
  const pedir = async (x, b) => {
    if (!window.confirm(`¿Pedir el cambio del bloque ${x.bloque} al bloque ${b.n} (del ${dm(b.ini)} al ${dm(b.fin)})?\n\nTu bloque actual no cambia hasta que dirección acepte. Mientras esté pendiente, ese bloque no se ofrece a nadie más.`)) return;
    setBusy(true); setMsg("");
    try { await sb.rpc("vac_verano_cambio_pedir", { p_ventana: x.ventana_id, p_bloque: b.n }); setAbierto(false); await cargar(); }
    catch (e) { setMsg(errTxt(e)); await cargar(); }
    setBusy(false);
  };
  if (!d || !d.length) return null;
  const vis = d.filter((x) => x.bloque || x.pendiente);
  if (!vis.length) return null;
  return (
    <>
      {vis.map((x) => {
        const ult = x.ultimo;
        const rechazoReciente = ult && ult.estado === "rechazado" && !x.pendiente;
        if (!x.pendiente && !x.puede_pedir && !x.aceptado && !rechazoReciente) return null;
        return (
          <div key={x.ventana_id} style={caja}>
            <div style={{ fontFamily: F, fontSize: 13.5, fontWeight: 700, color: C.char }}>Cambiar tu bloque de verano {x.anio}</div>
            {x.pendiente ? (
              <div style={{ ...sub, marginTop: 4, color: C.char, fontSize: 13.5 }}>
                Has pedido pasar del bloque {x.pendiente.bloque_actual} al <b>bloque {x.pendiente.bloque}</b> ({dm(x.pendiente.ini)} – {dm(x.pendiente.fin)}). <b>Está a la espera de que dirección la acepte.</b> Hasta entonces sigues con tu bloque {x.bloque} y no puedes pedir otro cambio.
              </div>
            ) : x.aceptado ? (
              <div style={{ ...sub, marginTop: 4 }}>Dirección aceptó tu cambio del bloque {x.aceptado.de} al {x.aceptado.a}. Solo se permite un cambio al año.</div>
            ) : (
              <>
                {rechazoReciente && <div style={{ ...sub, marginTop: 4 }}>Dirección no aceptó tu último cambio (al bloque {ult.bloque}){ult.nota ? `: ${ult.nota}` : ""}. Puedes pedir otro.</div>}
                {x.puede_pedir ? (
                  <>
                    <div style={{ ...sub, marginTop: 4 }}>Quedan bloques libres. Puedes pedir pasarte a uno de ellos: lo tiene que aceptar dirección y solo se permite un cambio aceptado al año. No se pueden pedir bloques que empiecen dentro de 3 meses o menos.</div>
                    {!abierto ? (
                      <button onClick={() => { setAbierto(true); setMsg(""); }} style={{ marginTop: 10, background: "#fff", border: `1.5px solid ${C.brd}`, borderRadius: 12, padding: "10px 13px", fontFamily: F, fontSize: 14, fontWeight: 600, color: C.char, cursor: "pointer" }}>Pedir cambio de bloque</button>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                        <div style={{ fontFamily: F, fontSize: 13, fontWeight: 600, color: C.char }}>Bloques libres:</div>
                        {x.elegibles.map((b) => <button key={b.n} disabled={busy} onClick={() => pedir(x, b)} style={{ textAlign: "left", background: "#fff", border: `1.5px solid ${C.brd}`, borderRadius: 12, padding: "11px 13px", fontFamily: F, fontSize: 14, fontWeight: 600, color: C.char, cursor: "pointer", opacity: busy ? 0.5 : 1 }}>Bloque {b.n}: {dm(b.ini)} – {dm(b.fin)}</button>)}
                        <button disabled={busy} onClick={() => setAbierto(false)} style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0, fontFamily: F, fontSize: 13, color: C.mut, textDecoration: "underline", cursor: "pointer" }}>Cancelar</button>
                      </div>
                    )}
                  </>
                ) : rechazoReciente ? <div style={{ ...sub, marginTop: 4 }}>Ahora mismo no queda ningún bloque libre que se pueda pedir.</div> : null}
              </>
            )}
            {msg && <div style={{ fontFamily: F, fontSize: 12.5, color: C.red, marginTop: 8 }}>{msg}</div>}
          </div>
        );
      })}
    </>
  );
}
