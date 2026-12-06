// #271 · Refuerzos de la bolsa: unas horas de más un día concreto (se pagan como horas extra).
// Sale a quien ese día no trabaja a esas horas y tiene 12 h de descanso. Se lo queda la primera que acepta.
// #271 (cambios): ya no es un apartado aparte. useRefuerzosBolsa() da las tarjetas y cada pantalla las mete
// en su lista de turnos, ordenadas por fecha con los demás, con la etiqueta «Refuerzo».
import { useState, useEffect, useCallback } from "react";
import { F, SF, C } from "../../lib/styles.js";
import { sb } from "../../lib/supabase.js";
import { fechaLarga, plazo, motivo, DIAS_SOLTAR, TELEFONO_DIRECCION } from "../../lib/bolsa.js";
import { card, seccion, btnNo, btnSi, btnTexto, DateBlock, PlazoChip, Toast } from "./BolsaUI.jsx";

const MOT = {
  solapa: { titulo: "Ese día ya trabajas a esas horas", texto: "El refuerzo coincide con tu turno o con otro refuerzo." },
  vacaciones: { titulo: "Ese día estás de vacaciones", texto: "No se ofrecen refuerzos en vacaciones." },
  caducado: { titulo: "Ya no se puede coger", texto: "Se puede coger hasta 2 horas antes de que empiece." },
  cogido: { titulo: "Se te han adelantado", texto: "Otra compañera lo ha cogido hace un momento." },
};
const motivoDe = (m) => MOT[m] || motivo(m);
const horasTxt = (h) => String(Number(h)).replace(".", ",");
const chipRef = { alignSelf: "flex-start", fontFamily: F, fontSize: 12, fontWeight: 700, padding: "4px 11px", borderRadius: 999, background: "#D9EFEF", color: "#0a5757" };

export function useRefuerzosBolsa(onCambio) {
  const [ofertas, setOfertas] = useState([]);
  const [mios, setMios] = useState([]);
  const [sel, setSel] = useState(null);
  const [fase, setFase] = useState(null); // confirmar | ok | motivo | soltar
  const [mot, setMot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const avisar = (t) => { setToast(t); setTimeout(() => setToast(""), 2600); };

  const load = useCallback(async () => {
    try {
      const [o, m] = await Promise.all([sb.rpc("refuerzo_disponibles", {}), sb.rpc("refuerzo_mios", {})]);
      setOfertas(Array.isArray(o) ? o : []); setMios(Array.isArray(m) ? m : []);
    } catch (e) { setOfertas([]); setMios([]); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const cerrar = () => { setSel(null); setFase(null); setMot(null); };

  const aceptar = async () => {
    setBusy(true);
    try {
      const r = await sb.rpc("refuerzo_aceptar", { p_id: sel.id });
      if (r && r.ok) { setFase("ok"); load(); onCambio && onCambio(); } else { setMot(r && r.motivo); setFase("motivo"); load(); }
    } catch (e) { avisar("No se ha podido. Inténtalo otra vez."); }
    setBusy(false);
  };
  const noPuedo = async (o, v) => {
    try { await sb.rpc("refuerzo_no_puedo", { p_id: o.id, p_no_puedo: v }); load(); avisar(v ? "Hecho. No te volveremos a avisar de este refuerzo." : "Vuelve a estar en tu lista."); }
    catch (e) { avisar("No se ha podido guardar."); }
  };
  const soltar = async () => {
    setBusy(true);
    try {
      const r = await sb.rpc("refuerzo_soltar", { p_id: sel.id });
      if (r && r.ok) { cerrar(); avisar("Refuerzo devuelto a la bolsa. Dirección ya lo sabe."); load(); onCambio && onCambio(); } else { setMot(r && r.motivo); setFase("motivo"); }
    } catch (e) { avisar("No se ha podido. Inténtalo otra vez."); }
    setBusy(false);
  };

  const pend = ofertas.filter((o) => !o.rechazado), desc = ofertas.filter((o) => o.rechazado);

  // Tarjeta de un refuerzo en la lista de la bolsa
  const tarjeta = (o) => (
    <div key={`ref-${o.id}`} style={{ ...card, flexDirection: "column", alignItems: "stretch", gap: 12, border: plazo(o.fecha).urgente ? "1.5px solid #E9B9B0" : card.border }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <DateBlock f={o.fecha} />
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={chipRef}>Refuerzo</span>
          <span style={{ fontFamily: F, fontSize: 16.5, fontWeight: 700, color: C.char }}>{o.ini} – {o.fin}</span>
          <span style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>{horasTxt(o.horas)} h extra{o.nota ? ` · ${o.nota}` : ""}</span>
        </div>
        <PlazoChip f={o.fecha} />
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button style={btnNo} onClick={() => noPuedo(o, true)}>No puedo</button>
        <button style={btnSi} onClick={() => { setSel(o); setFase("confirmar"); }}>Lo cubro</button>
      </div>
    </div>
  );
  // Refuerzo al que ha dicho que no
  const descartado = (o) => (
    <div key={`ref-${o.id}`} style={{ ...card, padding: "12px 14px", gap: 10 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: F, fontSize: 14, fontWeight: 700, color: C.char }}>{fechaLarga(o.fecha)}</div>
        <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 3 }}>Refuerzo · {o.ini}–{o.fin}</div>
      </div>
      <button style={{ ...btnTexto, fontSize: 13, color: C.blu }} onClick={() => noPuedo(o, false)}>Al final sí puedo</button>
    </div>
  );
  // Refuerzo que ya ha cogido
  const mio = (o) => (
    <div key={`ref-${o.id}`} style={{ ...card }}>
      <DateBlock f={o.fecha} />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
        <span style={chipRef}>Refuerzo</span>
        <span style={{ fontFamily: SF, fontSize: 16, color: C.char }}>{o.ini} – {o.fin}</span>
        <span style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>{horasTxt(o.horas)} h extra{o.nota ? ` · ${o.nota}` : ""}</span>
      </div>
      {o.puede_soltar && <button style={{ ...btnTexto, fontSize: 13, color: C.mut }} onClick={() => { setSel(o); setFase("soltar"); }}>Soltar</button>}
    </div>
  );

  const hoja = (
    <>
      {sel && fase && (
        <div onClick={cerrar} style={{ position: "fixed", inset: 0, background: "rgba(30,26,20,0.5)", zIndex: 80, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.cream, width: "100%", maxWidth: 540, borderRadius: "20px 20px 0 0", padding: "18px 18px 24px", display: "flex", flexDirection: "column", gap: 12 }}>
            {fase === "confirmar" && <>
              <div style={{ fontFamily: SF, fontSize: 20, color: C.char }}>¿Cubres este refuerzo?</div>
              <div style={{ fontFamily: F, fontSize: 14, color: C.char, lineHeight: 1.5 }}>{fechaLarga(sel.fecha)}, de <b>{sel.ini}</b> a <b>{sel.fin}</b>{sel.nota ? ` (${sel.nota})` : ""}. Se te apuntan <b>{horasTxt(sel.horas)} h extra</b> cuando termine. Es un turno de más: no cambia tu horario de ese día. Haces las tareas que haga falta con las compañeras, menos el cierre de caja.</div>
              <div style={{ display: "flex", gap: 8 }}><button style={btnNo} onClick={cerrar}>Cancelar</button><button style={{ ...btnSi, opacity: busy ? 0.5 : 1 }} disabled={busy} onClick={aceptar}>{busy ? "Guardando…" : "Sí, lo cubro"}</button></div>
            </>}
            {fase === "ok" && <>
              <div style={{ fontFamily: SF, fontSize: 20, color: C.char }}>¡Es tuyo!</div>
              <div style={{ fontFamily: F, fontSize: 14, color: C.char, lineHeight: 1.5 }}>Refuerzo del {fechaLarga(sel.fecha)}, de {sel.ini} a {sel.fin}. Dirección ya lo sabe. Ficha al entrar y al salir, como siempre.</div>
              <button style={btnSi} onClick={cerrar}>Entendido</button>
            </>}
            {fase === "soltar" && <>
              <div style={{ fontFamily: SF, fontSize: 20, color: C.char }}>¿Sueltas este refuerzo?</div>
              <div style={{ fontFamily: F, fontSize: 14, color: C.char, lineHeight: 1.5 }}>Vuelve a la bolsa y se avisa a dirección. Desde la app se puede soltar hasta {DIAS_SOLTAR} días antes; después, llama a dirección ({TELEFONO_DIRECCION}).</div>
              <div style={{ display: "flex", gap: 8 }}><button style={btnNo} onClick={cerrar}>No</button><button style={{ ...btnSi, opacity: busy ? 0.5 : 1 }} disabled={busy} onClick={soltar}>{busy ? "Soltando…" : "Sí, soltarlo"}</button></div>
            </>}
            {fase === "motivo" && <>
              <div style={{ fontFamily: SF, fontSize: 20, color: C.char }}>{motivoDe(mot).titulo}</div>
              <div style={{ fontFamily: F, fontSize: 14, color: C.char, lineHeight: 1.5 }}>{motivoDe(mot).texto}</div>
              <button style={btnSi} onClick={cerrar}>Entendido</button>
            </>}
          </div>
        </div>
      )}
      <Toast texto={toast} />
    </>
  );
  return { pend, desc, mios, tarjeta, descartado, mio, hoja, recargar: load };
}

// Para ordenar por fecha refuerzos y turnos juntos
export const porFecha = (a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.ini || "").localeCompare(String(b.ini || ""));
