import { useState, useEffect, useCallback } from "react";
import { F, SF, C, btnDark, chipStyle, CHIP } from "../../lib/styles.js";
import { sb } from "../../lib/supabase.js";
import { resumenCalendario, agruparRangos, totalDefecto } from "../../lib/vacaciones.js";
import { VacacionesPicker } from "../../components/VacacionesPicker.jsx";
import { VacacionesNormas } from "../../components/VacacionesNormas.jsx";
import { VacacionesVentana } from "../../components/VacacionesVentana.jsx";
import { VeranoSorteo } from "../../components/VeranoSorteo.jsx"; // #184
import { VeranoCambioBloque } from "../../components/VeranoCambioBloque.jsx"; // #300
import { AsuntosPropios } from "../../components/AsuntosPropios.jsx"; // #276

function fmtF(s) { if (!s) return ""; const p = s.split("-"); return `${p[2]}/${p[1]}`; }
function ymd(d) { const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), day = String(d.getDate()).padStart(2, "0"); return `${y}-${m}-${day}`; }
const pill = { background: "rgba(255,255,255,.55)", borderRadius: "999px", padding: "4px 10px", fontFamily: F, fontSize: 11, fontWeight: 600, color: "#073B3B" };
const secLbl = { fontFamily: F, fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: C.mutL, margin: "20px 2px 10px" };

export function MisVacacionesView({ user }) {
  const [sols, setSols] = useState([]);
  const [conf, setConf] = useState({});
  const hoy0 = ymd(new Date());
  const [anio, setAnio] = useState(Number(hoy0.slice(0, 4))); // #183 selector de año
  const [anioFijado, setAnioFijado] = useState(false); // si ella lo cambia a mano, ya no se mueve solo
  const ANIO = anio;
  const [total, setTotal] = useState(totalDefecto(anio));
  const [vacDias, setVacDias] = useState([]);
  const [descansos, setDescansos] = useState([]);
  const [abierto, setAbierto] = useState(false);
  const [verNormas, setVerNormas] = useState(false);
  const [errs, setErrs] = useState([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [ventanas, setVentanas] = useState(null);

  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 3200); };
  const load = useCallback(async () => {
    try {
      setSols(await sb.select("vacaciones_solicitudes", `select=*&usuario_id=eq.${user.id}&order=fecha_inicio.desc`));
      const sal = await sb.select("vacaciones_saldo", `select=dias_totales&usuario_id=eq.${user.id}&anio=eq.${ANIO}`);
      setTotal(sal[0] ? sal[0].dias_totales : totalDefecto(ANIO));
      const h = await sb.select("horarios", `select=fecha,turno&usuario_id=eq.${user.id}&turno=in.(Vacaciones,Descanso)&fecha=gte.${ANIO}-01-01&fecha=lte.${ANIO}-12-31`);
      setVacDias(h.filter(x => x.turno === "Vacaciones").map(x => x.fecha));
      setDescansos(h.filter(x => x.turno === "Descanso").map(x => x.fecha));
      try { const rc = await sb.fn("vacaciones", { action: "conflictos" }); setConf(rc.conflictos || {}); } catch (e) { setConf({}); }
      try { setVentanas(await sb.rpc("vac_mis_ventanas")); } catch (e) { setVentanas(null); }
    } catch (e) { /* noop */ }
  }, [user.id, ANIO]);
  useEffect(() => { load(); }, [load]);
  // #183: por defecto se abre en el año al que corresponde la ventana abierta (en diciembre, 2027)
  useEffect(() => {
    if (anioFijado || !ventanas || !Array.isArray(ventanas.ventanas)) return;
    const ab = ventanas.ventanas.find((v) => v.estado === "abierta");
    if (ab && Number(ab.anio) !== anio) setAnio(Number(ab.anio));
  }, [ventanas, anioFijado, anio]);

  const hoy = ymd(new Date());
  const solsAnio = sols.filter((s) => Number(String(s.fecha_inicio).slice(0, 4)) === ANIO);
  const r = resumenCalendario(total, vacDias, solsAnio, hoy);
  const anioHoy = Number(hoy.slice(0, 4));
  const anios = [...new Set([anioHoy, ...(anioHoy >= 2026 ? [anioHoy + 1] : []), ...sols.map((s) => Number(String(s.fecha_inicio).slice(0, 4))).filter((a) => a >= anioHoy)])].sort();
  const bloques = agruparRangos(vacDias, descansos);
  // #246: 3 días sueltos por año natural (desde 2027). Cuentan pendientes y aprobados; los del año siguiente se abren cada 1 de diciembre.
  const SUELTOS = 3;
  const esV2 = ANIO >= 2027;
  const sueltosUsados = solsAnio.filter((s) => s.clase === "suelto" && s.estado !== "rechazado").reduce((a, s) => a + (s.dias || 0), 0);
  const sueltosQuedan = Math.max(0, SUELTOS - sueltosUsados);
  const aunNoAbre = ANIO > anioHoy && hoy < `${anioHoy}-12-01`;

  const solicitar = async (fechas) => {
    if (!fechas.length) return;
    setErrs([]);
    try {
      const res = await sb.fn("vacaciones", { action: "solicitar", fechas });
      setAbierto(false);
      flash(res.avisos && res.avisos.length ? "Solicitud enviada. " + res.avisos[0] : "Solicitud enviada");
      await load();
    } catch (e) {
      setErrs(String(e.message || "No se pudo enviar la solicitud").split("  ·  "));
    }
  };
  const cancelar = async (s) => { try { await sb.delete("vacaciones_solicitudes", `id=eq.${s.id}`); await load(); } catch (e) { flash(e.message); } };
  const sinAcuerdo = async (s) => {
    if (busy) return; setBusy(true);
    try { await sb.fn("vacaciones", { action: "sin_acuerdo", id: s.id }); flash("Dirección avisada de que no hay acuerdo"); await load(); }
    catch (e) { flash(e.message || "No se pudo avisar"); }
    setBusy(false);
  };

  return (
    <div style={{ padding: "16px", maxWidth: 540, margin: "0 auto" }}>
      <VacacionesVentana datos={ventanas} onHecho={async (m) => { flash(m); await load(); }} />
      <VeranoSorteo />
      <VeranoCambioBloque />
      {hoy >= "2026-12-01" && hoy <= "2026-12-31" && (
        <div role="note" style={{ background: "#FBF3E2", border: "1px solid #F0DEB0", borderRadius: 14, padding: "12px 14px", marginBottom: 10, fontFamily: F, fontSize: 13, color: "#7A5A12", lineHeight: 1.45 }}>
          Desde el 1 de enero de 2027 las vacaciones se cuentan en días naturales: 31 al año, en semanas completas de lunes a domingo (2 en verano, 1 en primavera, 1 en otoño) y 3 días sueltos. Tus días de 2026 no cambian.
        </div>
      )}
      {anios.length > 1 && (
        <div role="tablist" aria-label="Año" style={{ display: "flex", gap: 6, justifyContent: "center", marginBottom: 10 }}>
          {anios.map((a) => (
            <button key={a} role="tab" aria-selected={a === ANIO} onClick={() => { setAnioFijado(true); setAnio(a); }}
              style={{ border: `1.5px solid ${a === ANIO ? C.char : C.brd}`, background: a === ANIO ? C.char : "#fff", color: a === ANIO ? "#fff" : C.char, borderRadius: 999, padding: "6px 16px", fontFamily: F, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>{a}</button>
          ))}
        </div>
      )}
      <div style={{ background: "linear-gradient(135deg, #6ddadb, #48c7c9)", borderRadius: 20, padding: 22, textAlign: "center", boxShadow: "0 12px 28px -14px rgba(30,160,160,.7)" }}>
        <div style={{ fontFamily: SF, fontSize: 60, color: "#073B3B", lineHeight: 0.9 }}>{r.restantes}</div>
        <div style={{ fontFamily: F, fontSize: 13, fontWeight: 600, color: "#0A3B3B", marginTop: 6 }}>días disponibles de {r.total} en {ANIO}{ANIO >= 2027 ? " (días naturales)" : ""}</div>
        <div style={{ display: "flex", justifyContent: "center", gap: 6, marginTop: 14, flexWrap: "wrap" }}>
          <span style={pill}>{r.disfrutados} disfrutados</span>
          <span style={pill}>{r.planificados} planificados</span>
          <span style={pill}>{r.pendientes} por confirmar</span>
        </div>
      </div>

      <button onClick={() => setVerNormas(true)} style={{ width: "100%", boxSizing: "border-box", marginTop: 10, background: "#fff", border: `1.5px solid ${C.brd}`, borderRadius: 12, padding: "10px", fontFamily: F, fontSize: 13, fontWeight: 600, color: C.char, cursor: "pointer" }}>Ver normas de vacaciones</button>

      {msg && <div style={{ fontFamily: F, fontSize: 13, color: C.char, background: C.gold, padding: "8px 12px", borderRadius: 10, marginTop: 12, textAlign: "center" }}>{msg}</div>}

      {esV2 && (
        <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "10px 13px", marginTop: 10, fontFamily: F, fontSize: 13, color: C.char, lineHeight: 1.45 }}>
          <b>Días sueltos {ANIO}:</b> {sueltosQuedan === 0 ? `ya has gastado los ${SUELTOS}` : `te ${sueltosQuedan === 1 ? "queda" : "quedan"} ${sueltosQuedan} de ${SUELTOS}`}
          <div style={{ fontSize: 11.5, color: C.mut, marginTop: 2 }}>Cuentan también los pendientes de aprobar. No se pueden coger en verano ni en periodo cerrado, y tienen que caer en un día que trabajes.</div>
        </div>
      )}
      {aunNoAbre ? (
        <div role="note" style={{ background: "#FBF3E2", border: "1px solid #F0DEB0", borderRadius: 12, padding: "11px 13px", marginTop: 12, fontFamily: F, fontSize: 13, color: "#7A5A12", lineHeight: 1.45, textAlign: "center" }}>
          Los días sueltos de {ANIO} se pueden pedir a partir del 1 de diciembre de {anioHoy}.
        </div>
      ) : esV2 && sueltosQuedan === 0 && !abierto ? (
        <div style={{ background: "#F3F3F4", borderRadius: 12, padding: "12px 13px", marginTop: 12, fontFamily: F, fontSize: 13, color: C.mut, textAlign: "center" }}>
          Ya has gastado tus {SUELTOS} días sueltos de {ANIO}.
        </div>
      ) : !abierto ? (
        <button onClick={() => { setErrs([]); setAbierto(true); }} style={{ ...btnDark, fontSize: 15, padding: 14, marginTop: 12 }}>{esV2 ? "+ Pedir días sueltos" : "+ Solicitar vacaciones"}</button>
      ) : (
        <div style={{ marginTop: 12 }}>
          {errs.length > 0 && (
            <div style={{ background: "#FBEDE9", border: "1px solid #EDC9C3", borderRadius: 12, padding: "11px 13px", marginBottom: 10 }}>
              <div style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: C.red, marginBottom: 5 }}>No se puede enviar todavía:</div>
              {errs.map((x, i) => <div key={i} style={{ fontFamily: F, fontSize: 12.5, color: C.red, lineHeight: 1.4, marginTop: i ? 4 : 0 }}>• {x}</div>)}
            </div>
          )}
          <VacacionesPicker usuarioId={user.id} anio={ANIO} maxDias={Math.max(0, esV2 ? Math.min(r.restantes, sueltosQuedan) : r.restantes)} submitLabel="Enviar" onSubmit={solicitar} onCancel={() => { setAbierto(false); setErrs([]); }} />
        </div>
      )}

      <AsuntosPropios anio={ANIO} />{/* #276: solo plantilla, desde 2027 */}

      <div style={secLbl}>Mis solicitudes {ANIO}</div>
      {solsAnio.length === 0 ? <div style={{ fontFamily: F, fontSize: 13, color: C.mut, textAlign: "center", padding: 16 }}>Aún no has solicitado vacaciones</div>
        : <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          {solsAnio.map(s => {
            const c = conf[s.id];
            const nombres = c ? [...new Set(c.con.map(x => x.nombre))].join(", ") : "";
            return (
              <div key={s.id} style={{ background: "#fff", border: c ? "1.5px solid #E0A93C" : `1px solid ${C.brdL}`, borderRadius: 13, padding: "13px 14px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div>
                    <div style={{ fontFamily: F, fontSize: 14, fontWeight: 600, color: C.char }}>{fmtF(s.fecha_inicio)} – {fmtF(s.fecha_fin)}</div>
                    <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 2 }}>{s.dias} {s.dias === 1 ? "día" : "días"}</div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={chipStyle(s.estado)}>{CHIP[s.estado].label}</span>
                    {s.estado === "pendiente" && <button onClick={() => cancelar(s)} style={{ border: "none", background: "none", color: "#ccc", fontSize: 18, cursor: "pointer" }}>×</button>}
                  </div>
                </div>
                {c && (
                  <div style={{ marginTop: 11, background: "#FBF3E2", border: "1px solid #F0DEB0", borderRadius: 11, padding: "10px 12px" }}>
                    <div style={{ fontFamily: F, fontSize: 12.5, color: "#7A5A12", lineHeight: 1.45 }}>
                      Se solapa con <b>{nombres}</b>{s.fecha_fin < "2027-01-01" ? " (tu mismo rol)" : ""}. Poneos de acuerdo entre vosotras: dirección no podrá aprobar ninguna hasta resolverlo.
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 9, flexWrap: "wrap" }}>
                      {c.sin_acuerdo
                        ? <span style={{ fontFamily: F, fontSize: 12, fontWeight: 600, color: "#8a6a1e" }}>✓ Dirección avisada</span>
                        : <button onClick={() => sinAcuerdo(s)} disabled={busy} style={{ background: "#fff", border: "1.5px solid #E0A93C", color: "#7A5A12", borderRadius: 9, padding: "7px 13px", fontFamily: F, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>No hay acuerdo · avisar a dirección</button>}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>}

      <div style={secLbl}>Histórico {ANIO}</div>
      {bloques.length === 0 ? <div style={{ fontFamily: F, fontSize: 13, color: C.mut, textAlign: "center", padding: 16 }}>Todavía no tienes vacaciones en el calendario de este año</div>
        : <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {bloques.slice().reverse().map((b, i) => {
            const pasado = b.fin <= hoy;
            return (
              <div key={i} style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 13, padding: "12px 14px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div>
                  <div style={{ fontFamily: F, fontSize: 14, fontWeight: 600, color: C.char }}>{fmtF(b.ini)}{b.ini !== b.fin ? ` – ${fmtF(b.fin)}` : ""}</div>
                  <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 2 }}>{b.dias} {b.dias === 1 ? "día" : "días"}</div>
                </div>
                <span style={{ fontFamily: F, fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", padding: "5px 11px", borderRadius: 999, background: pasado ? "#E7F3EC" : "#E4F5F5", color: pasado ? "#1E7A46" : "#0d6d6d" }}>{pasado ? "Disfrutado" : "Planificado"}</span>
              </div>
            );
          })}
        </div>}

      {verNormas && <VacacionesNormas onClose={() => setVerNormas(false)} />}
    </div>
  );
}
