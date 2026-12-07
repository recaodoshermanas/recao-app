import { useState, useEffect, useCallback, useMemo } from "react";
import { F, SF, C } from "../../lib/styles.js";
import { IcoLeft, IcoRight } from "../../lib/icons.jsx";
import { sb } from "../../lib/supabase.js";
import { TURNOS, ymd, horasTurno, HORAS_FORMACION_ANTIGUA, horarioFormacion } from "../../lib/turnos.js";
import { BOLSA_ACTIVA } from "../../lib/bolsa.js"; // BOLSA
import { cargarFestivos, PLUS_FESTIVO_8H } from "../../lib/festivos.js"; // FESTIVOS
import { cargarMisRefuerzos, refPorFecha, refHorario, refHoras, hTxtRef, REF_BG, REF_FG } from "../../lib/refuerzos.js"; // #274

const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const DIAS = ["L","M","X","J","V","S","D"];
const navBtn = { border: `1.5px solid ${C.brd}`, background: "#fff", borderRadius: 10, width: 38, height: 38, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" };

// "17:00-23:00" → "17–23" (con minutos solo si no son en punto)
const horaCorta = (h) => (h || "").split("-").map((x) => { const [hh, mm] = x.split(":"); return mm === "00" ? String(Number(hh)) : `${Number(hh)}:${mm}`; }).join("–");

export function MiHorarioView({ user, dia }) {
  // #198: si viene de un aviso de la campana, abre el mes de ese día y lo resalta
  const [cursor, setCursor] = useState(() => { const d = /^\d{4}-\d{2}-\d{2}$/.test(dia || "") ? new Date(dia + "T12:00:00") : new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [mapa, setMapa] = useState({});
  const [horasFor, setHorasFor] = useState({}); // #138
  const [horFor, setHorFor] = useState({}); // #217: fecha → "9:00–15:00"
  const [pend, setPend] = useState({}); // BOLSA: fecha → true si es un descanso compensatorio pendiente
  const [enBolsa, setEnBolsa] = useState({}); // #198: fecha → true si dirección ha sacado su turno a la bolsa sin quitarla
  const [fest, setFest] = useState({}); // FESTIVOS: fecha → { nombre, ambito }
  const [refs, setRefs] = useState({}); // #274: fecha → [refuerzos que tiene ese día]

  const { first, days } = useMemo(() => {
    const first = new Date(cursor.y, cursor.m, 1);
    const last = new Date(cursor.y, cursor.m + 1, 0);
    const days = [];
    for (let d = 1; d <= last.getDate(); d++) days.push(new Date(cursor.y, cursor.m, d));
    return { first, days };
  }, [cursor]);

  const load = useCallback(async () => {
    const desde = ymd(new Date(cursor.y, cursor.m, 1));
    const hasta = ymd(new Date(cursor.y, cursor.m + 1, 0));
    let rows0 = {};
    try {
      const rows = await sb.select("horarios", `select=fecha,turno,horas_formacion,formacion_inicio,formacion_fin&usuario_id=eq.${user.id}&fecha=gte.${desde}&fecha=lte.${hasta}`);
      const m = {}; const hf = {}; const hh = {}; rows.forEach(r => { m[r.fecha] = r.turno; if (r.turno === "Formación") { hf[r.fecha] = Number(r.horas_formacion ?? HORAS_FORMACION_ANTIGUA); if (r.formacion_inicio && r.formacion_fin) hh[r.fecha] = horarioFormacion(r.formacion_inicio, r.formacion_fin); } }); setMapa(m); setHorasFor(hf); setHorFor(hh); rows0 = m;
    } catch (e) { setMapa({}); }
    try { setFest(await cargarFestivos(desde, hasta)); } catch (e) { setFest({}); } // FESTIVOS
    try { setRefs(refPorFecha(await cargarMisRefuerzos(user.id, desde, hasta))); } catch (e) { setRefs({}); } // #274
    if (BOLSA_ACTIVA) { // BOLSA
      try {
        const p = await sb.select("bolsa_turnos", `select=fecha&descanso_de=eq.${user.id}&estado=eq.abierto&sin_quitar=is.false&fecha=gte.${desde}&fecha=lte.${hasta}`);
        const mp = {}; p.forEach(r => { mp[r.fecha] = true; }); setPend(mp);
      } catch (e) { setPend({}); }
      try { // #198
        const q = await sb.select("bolsa_turnos", `select=fecha,turno&descanso_de=eq.${user.id}&estado=eq.abierto&sin_quitar=is.true&fecha=gte.${desde}&fecha=lte.${hasta}`);
        const mq = {}; q.forEach(r => { if (rows0[r.fecha] === r.turno) mq[r.fecha] = true; }); setEnBolsa(mq);
      } catch (e) { setEnBolsa({}); }
    }
  }, [cursor, user.id]);
  useEffect(() => { load(); }, [load]);
  // #274: si dirección cambia o quita un refuerzo, el horario se actualiza solo (cada minuto y al volver a la app)
  useEffect(() => {
    const t = setInterval(load, 60000);
    const v = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", v);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", v); };
  }, [load]);

  const startOffset = (first.getDay() + 6) % 7;
  const hoy = ymd(new Date());
  const usados = [...new Set(Object.values(mapa))];
  const hayPend = Object.keys(pend).length > 0;
  const hayBolsa = Object.keys(enBolsa).length > 0; // #198

  return (
    <div style={{ padding: "16px 14px", maxWidth: 540, margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <button onClick={() => setCursor(c => { const m = c.m - 1; return m < 0 ? { y: c.y - 1, m: 11 } : { y: c.y, m }; })} style={navBtn}><IcoLeft size={18} color={C.char} sw={2.2} /></button>
        <div style={{ fontFamily: SF, fontSize: 19, color: C.char, textTransform: "capitalize" }}>{MESES[cursor.m]} {cursor.y}</div>
        <button onClick={() => setCursor(c => { const m = c.m + 1; return m > 11 ? { y: c.y + 1, m: 0 } : { y: c.y, m }; })} style={navBtn}><IcoRight size={18} color={C.char} sw={2.2} /></button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 5 }}>
        {DIAS.map(d => <div key={d} style={{ textAlign: "center", fontFamily: F, fontSize: 11, fontWeight: 700, color: C.mutL }}>{d}</div>)}
        {Array.from({ length: startOffset }).map((_, i) => <div key={"e" + i} />)}
        {days.map(d => {
          const f = ymd(d);
          const def = mapa[f] ? TURNOS[mapa[f]] : null;
          const esHoy = f === hoy;
          const esPend = !!pend[f];
          const esBolsa = !esPend && !!enBolsa[f]; // #198
          const esFoco = f === dia;
          const esFest = fest[f];
          const rf = refs[f] || []; // #274
          const soloRef = !def && rf.length > 0;
          return (
            <div key={f} title={esPend ? "Descanso pendiente: lo trabajas hasta que alguien coja tu turno" : esBolsa ? "En bolsa · a la espera: sigues apuntada hasta que alguien lo coja" : esFest ? `Festivo: ${esFest.nombre}` : undefined} style={{ position: "relative", aspectRatio: "1", border: esPend ? "2px dashed #E0B94A" : esBolsa ? "2px dashed #2F6FB2" : esHoy ? `2px solid ${C.char}` : `1px solid ${C.brdL}`, borderRadius: 12, boxShadow: esFoco ? `0 0 0 3px ${C.gold}` : undefined, background: def ? def.bg : soloRef ? REF_BG : "#fff", color: def ? def.fg : soloRef ? REF_FG : C.mutL, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 2 }}>
              {esFest && <span aria-label="Festivo" style={{ position: "absolute", top: 4, right: 4, width: 7, height: 7, borderRadius: 999, background: C.red }} />}
              <span style={{ fontFamily: F, fontSize: 12.5, fontWeight: 600, color: esFest && !def ? C.red : undefined }}>{d.getDate()}</span>
              {def && <span style={{ fontFamily: F, fontSize: 8.5, lineHeight: 1, marginTop: 2, textAlign: "center" }}>{def.label}</span>}
              {def && mapa[f] === "Formación" && horFor[f] && <span style={{ fontFamily: F, fontSize: 8.5, fontWeight: 700, lineHeight: 1, marginTop: 2, textAlign: "center" }}>{horFor[f].replace(/:00/g, "")}</span>}
              {def && mapa[f] === "Formación" && <span style={{ fontFamily: F, fontSize: 8.5, fontWeight: 700, lineHeight: 1, marginTop: 2, textAlign: "center" }}>{String(horasFor[f] ?? HORAS_FORMACION_ANTIGUA).replace(".", ",")} h</span>}
              {def && def.horas && <span style={{ fontFamily: F, fontSize: 8.5, fontWeight: 700, lineHeight: 1, marginTop: 2, textAlign: "center" }}>{horaCorta(horasTurno(mapa[f], f))}</span>}
              {soloRef && <span style={{ fontFamily: F, fontSize: 8.5, lineHeight: 1, marginTop: 2, textAlign: "center" }}>Refuerzo</span>}
              {rf.map((r) => <span key={r.id} style={{ fontFamily: F, fontSize: 8, fontWeight: 700, lineHeight: 1.1, marginTop: 2, textAlign: "center", color: REF_FG, background: def ? REF_BG : undefined, borderRadius: 6, padding: def ? "2px 3px" : 0, alignSelf: def ? "stretch" : undefined }}>{def ? "Ref. " : ""}{horaCorta(refHorario(r).replace("–", "-"))}</span>)}
              {esPend && <span style={{ fontFamily: F, fontSize: 7.5, fontWeight: 700, lineHeight: 1, marginTop: 2, color: "#8A6410" }}>desc. pend.</span>}
              {esBolsa && <span style={{ fontFamily: F, fontSize: 7.5, fontWeight: 700, lineHeight: 1, marginTop: 2, color: "#1F4F85", textAlign: "center" }}>en bolsa</span>}
            </div>
          );
        })}
      </div>

      {Object.keys(horasFor).length > 0 && ( // #217: días de formación con su horario
        <div style={{ marginTop: 14, background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "10px 12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, fontFamily: F, fontSize: 12.5, fontWeight: 700, color: C.char }}><span style={{ width: 8, height: 8, borderRadius: 999, background: TURNOS["Formación"].fg }} />Tus días de formación</div>
          {Object.keys(horasFor).sort().map((x) => (
            <div key={x} style={{ fontFamily: F, fontSize: 12.5, color: C.char, marginTop: 5 }}>
              <strong>{Number(x.slice(8))}</strong> · Formación{horFor[x] ? ` · ${horFor[x]}` : ""} · {String(horasFor[x]).replace(".", ",")} h
            </div>
          ))}
        </div>
      )}

      {Object.keys(refs).length > 0 && ( // #274: refuerzos del mes, como un turno más
        <div style={{ marginTop: 14, background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "10px 12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, fontFamily: F, fontSize: 12.5, fontWeight: 700, color: C.char }}><span style={{ width: 8, height: 8, borderRadius: 999, background: REF_BG }} />Tus refuerzos</div>
          {Object.keys(refs).sort().flatMap((x) => refs[x].map((r) => (
            <div key={r.id} style={{ fontFamily: F, fontSize: 12.5, color: C.char, marginTop: 5 }}>
              <strong>{Number(x.slice(8))}</strong> · Refuerzo {refHorario(r)} · {hTxtRef(refHoras(r))} h extra{r.nota ? <span style={{ color: C.mut }}> · {r.nota}</span> : ""}
            </div>
          )))}
          <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 6, lineHeight: 1.4 }}>Son horas de más sobre tu horario. Se te apuntan como horas extra al terminar el refuerzo.</div>
        </div>
      )}

      {Object.keys(fest).length > 0 && ( // FESTIVOS
        <div style={{ marginTop: 14, background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "10px 12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, fontFamily: F, fontSize: 12.5, fontWeight: 700, color: C.char }}><span style={{ width: 8, height: 8, borderRadius: 999, background: C.red }} />Festivos de {MESES[cursor.m]}</div>
          {Object.values(fest).map((x) => (
            <div key={x.fecha} style={{ fontFamily: F, fontSize: 12.5, color: C.char, marginTop: 5 }}>
              <strong>{Number(x.fecha.slice(8))}</strong> · {x.nombre}{mapa[x.fecha] && TURNOS[mapa[x.fecha]]?.tipo !== "libre" ? <span style={{ color: C.mut }}> · trabajas ({mapa[x.fecha]})</span> : ""}
            </div>
          ))}
          <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 6, lineHeight: 1.4 }}>Si trabajas un festivo cobras {PLUS_FESTIVO_8H.toFixed(2).replace(".", ",")} € más por un turno de 8 h, y la parte proporcional si es más corto.</div>
        </div>
      )}

      {hayPend && (
        <div style={{ marginTop: 14, fontFamily: F, fontSize: 12.5, color: "#6A4A08", background: "#FFFBF0", border: "1.5px dashed #E0B94A", borderRadius: 12, padding: "10px 12px", lineHeight: 1.45 }}>
          <strong>Descanso pendiente:</strong> ese día te toca descansar, pero sigues apuntada hasta que una compañera coja tu turno en la bolsa.
        </div>
      )}

      {hayBolsa && ( // #198
        <div style={{ marginTop: 14, fontFamily: F, fontSize: 12.5, color: "#1F4F85", background: "#F2F7FC", border: "1.5px dashed #2F6FB2", borderRadius: 12, padding: "10px 12px", lineHeight: 1.45 }}>
          <strong>En bolsa · a la espera:</strong> {Object.keys(enBolsa).sort().map(x => Number(x.slice(8))).join(", ")} de {MESES[cursor.m]}. Sigues apuntada hasta que alguien coja tu turno; te avisaremos. Si nadie lo coge, lo trabajas tú.
        </div>
      )}

      {usados.length > 0 && (
        <div style={{ marginTop: 18, display: "flex", flexWrap: "wrap", gap: 8 }}>
          {usados.map(t => { const def = TURNOS[t]; if (!def) return null; return (
            <div key={t} style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: F, fontSize: 12, fontWeight: 600, color: C.char, background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 999, padding: "6px 12px" }}>
              <span style={{ width: 14, height: 14, borderRadius: 5, background: def.bg }} />
              {def.label}
            </div>
          ); })}
        </div>
      )}
    </div>
  );
}
