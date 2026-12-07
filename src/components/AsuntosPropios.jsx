// #276 · Días de asuntos propios (convenio art. 25.c · Protocolo de asuntos propios v1.0), en «Mis vacaciones».
// Solo plantilla y desde 2027. Las reglas viven en la base de datos (ap_comprobar): aquí solo se enseñan.
import { useState, useEffect, useCallback } from "react";
import { F, C, btnDark } from "../lib/styles.js";
import { sb } from "../lib/supabase.js";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const ESTADO = {
  pendiente: { bg: "#FBF0DA", fg: "#8A6410", t: "Pendiente" },
  aprobado: { bg: "#E7F3EC", fg: "#1E7A46", t: "Aprobado" },
  rechazado: { bg: "#FBEAE7", fg: "#B23A2C", t: "Rechazado" },
  cancelado: { bg: "#F0F0F0", fg: "#777", t: "Anulado" },
};
const fechaLarga = (f) => new Date(`${f}T12:00:00`).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
const hoyYmd = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });

export function AsuntosPropios({ anio }) {
  const [datos, setDatos] = useState(null);
  const [abierto, setAbierto] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const cargar = useCallback(() => sb.rpc("ap_mis_datos", { p_anio: anio }).then(setDatos).catch(() => setDatos(null)), [anio]);
  useEffect(() => { setDatos(null); setAbierto(false); cargar(); }, [cargar]);
  if (anio < 2027 || !datos || !datos.plantilla) return null;
  const r = datos.resumen || {};
  const hoy = hoyYmd();
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 4000); };
  const cancelar = async (s) => {
    if (!window.confirm(`¿Anular tu día de asuntos propios del ${fechaLarga(s.fecha)}? Te vuelve a contar como disponible.`)) return;
    setBusy(true);
    try { const x = await sb.rpc("ap_cancelar", { p_id: s.id }); if (x && x.ok) { flash("Anulado"); await cargar(); } else flash((x && x.motivo) || "No se ha podido anular"); }
    catch (e) { flash(e.message || "No se ha podido anular"); }
    setBusy(false);
  };

  return (
    <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 14, padding: "13px 14px", marginTop: 12 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
        <div style={{ fontFamily: F, fontSize: 14, color: C.char }}><b>Asuntos propios {anio}:</b> {r.quedan === 0 ? `ya has usado ${r.tiene === 1 ? "tu día" : `tus ${r.tiene} días`}` : `te ${r.quedan === 1 ? "queda" : "quedan"} ${r.quedan} de ${r.tiene}`}</div>
      </div>
      <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 3, lineHeight: 1.45 }}>Días de permiso pagados (por nómina). Se piden con 10 días de antelación como mínimo y los aprueba dirección. Caducan el 31 de diciembre.</div>
      {msg && <div style={{ fontFamily: F, fontSize: 13, color: C.char, background: C.gold, padding: "8px 12px", borderRadius: 10, marginTop: 10, textAlign: "center" }}>{msg}</div>}

      {!abierto && r.quedan > 0 && <button onClick={() => setAbierto(true)} style={{ ...btnDark, fontSize: 15, padding: 12, marginTop: 10 }}>+ Pedir día de asuntos propios</button>}
      {abierto && <Pedir anio={anio} onCancel={() => setAbierto(false)} onHecho={async (m) => { setAbierto(false); flash(m); await cargar(); }} />}

      {(datos.solicitudes || []).length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
          {datos.solicitudes.map((s) => {
            const e = ESTADO[s.estado] || ESTADO.pendiente;
            const anulable = (s.estado === "pendiente" || s.estado === "aprobado") && s.fecha > hoy;
            return (
              <div key={s.id} style={{ border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "10px 12px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <div>
                    <div style={{ fontFamily: F, fontSize: 13.5, fontWeight: 600, color: C.char, textTransform: "capitalize" }}>{fechaLarga(s.fecha)}</div>
                    <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 1 }}>
                      <span style={{ background: "#EDE7F6", color: "#4A3A7A", borderRadius: 999, padding: "1px 7px", fontWeight: 700, marginRight: 6 }}>Asuntos propios</span>
                      {s.turno}{s.urgencia ? " · urgencia" : ""}
                    </div>
                  </div>
                  <span style={{ fontFamily: F, fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", padding: "5px 11px", borderRadius: 999, background: e.bg, color: e.fg, flexShrink: 0 }}>{e.t}</span>
                </div>
                {s.estado === "rechazado" && s.motivo_rechazo && <div style={{ fontFamily: F, fontSize: 12.5, color: "#B23A2C", marginTop: 6 }}>Motivo: {s.motivo_rechazo}</div>}
                {s.estado === "pendiente" && s.urgencia && <div style={{ fontFamily: F, fontSize: 12, color: "#7A5A12", marginTop: 6 }}>Es una urgencia: solo se aprueba si dirección consigue cubrir tu turno.</div>}
                {anulable && <button disabled={busy} onClick={() => cancelar(s)} style={{ marginTop: 8, border: `1.5px solid ${C.brd}`, background: "#fff", borderRadius: 9, padding: "6px 12px", fontFamily: F, fontSize: 12.5, fontWeight: 600, color: C.char, cursor: "pointer" }}>Anular</button>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Pedir({ anio, onCancel, onHecho }) {
  const [dias, setDias] = useState(null);
  const [mes, setMes] = useState(null);
  const [sel, setSel] = useState(null);
  const [info, setInfo] = useState("");
  const [urg, setUrg] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    sb.rpc("ap_calendario", { p_anio: anio }).then((l) => {
      const m = {}; (l || []).forEach((d) => { m[d.fecha] = d; }); setDias(m);
      const primero = (l || []).find((d) => d.ok) || (l || [])[0];
      setMes(primero ? Number(primero.fecha.slice(5, 7)) - 1 : 0);
    }).catch(() => setDias({}));
  }, [anio]);
  if (!dias || mes == null) return <div style={{ fontFamily: F, fontSize: 13, color: C.mut, textAlign: "center", padding: 16 }}>Cargando calendario…</div>;

  const primeroDia = new Date(anio, mes, 1);
  const hueco = (primeroDia.getDay() + 6) % 7;
  const nDias = new Date(anio, mes + 1, 0).getDate();
  const celdas = [...Array(hueco).fill(null), ...Array.from({ length: nDias }, (_, i) => `${anio}-${String(mes + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`)];
  const elegir = (f) => {
    const d = dias[f]; setErr("");
    if (!d) { setSel(null); setInfo("Ese día ya ha pasado"); return; }
    if (!d.ok) { setSel(null); setInfo(d.motivo || "No se puede"); return; }
    setInfo(""); setSel(d); setUrg(false);
  };
  const enviar = async () => {
    if (!sel) return;
    setBusy(true); setErr("");
    try {
      const r = await sb.rpc("ap_pedir", { p_fecha: sel.fecha, p_urgencia: !!sel.urgente && urg });
      if (r && r.ok) onHecho(sel.urgente ? "Urgencia enviada: dirección te dirá si consigue cubrir el turno" : "Petición enviada: dirección tiene 48 horas para contestarte");
      else setErr((r && r.motivo) || "No se ha podido enviar");
    } catch (e) { setErr(e.message || "No se ha podido enviar"); }
    setBusy(false);
  };
  const nav = { border: `1.5px solid ${C.brd}`, background: "#fff", borderRadius: 9, width: 34, height: 32, cursor: "pointer", fontSize: 16 };

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <button style={nav} disabled={mes === 0} onClick={() => { setMes(mes - 1); setSel(null); setInfo(""); }} aria-label="Mes anterior">‹</button>
        <b style={{ fontFamily: F, fontSize: 14, color: C.char }}>{MESES[mes]} {anio}</b>
        <button style={nav} disabled={mes === 11} onClick={() => { setMes(mes + 1); setSel(null); setInfo(""); }} aria-label="Mes siguiente">›</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
        {["L", "M", "X", "J", "V", "S", "D"].map((d) => <div key={d} style={{ fontFamily: F, fontSize: 10.5, fontWeight: 700, color: C.mutL, textAlign: "center" }}>{d}</div>)}
        {celdas.map((f, i) => {
          if (!f) return <div key={`v${i}`} />;
          const d = dias[f]; const ok = d && d.ok; const urgente = ok && d.urgente; const elegido = sel && sel.fecha === f;
          return (
            <button key={f} type="button" onClick={() => elegir(f)} title={d ? (d.ok ? (d.turno || "") : d.motivo) : "Ya ha pasado"}
              style={{ height: 38, borderRadius: 9, cursor: "pointer", fontFamily: F, fontSize: 13, fontWeight: ok ? 700 : 500,
                border: elegido ? `2px solid ${C.char}` : `1px solid ${ok ? (urgente ? "#E0A93C" : "#9FD3B4") : C.brdL}`,
                background: elegido ? C.char : ok ? (urgente ? "#FBF3E2" : "#EAF6EF") : "#F3F3F4",
                color: elegido ? C.gold : ok ? C.char : "#B5B5B5", textDecoration: ok ? "none" : "line-through" }}>
              {Number(f.slice(8))}
            </button>
          );
        })}
      </div>
      <div style={{ fontFamily: F, fontSize: 11, color: C.mut, marginTop: 6 }}>En verde, los días que puedes pedir{Object.values(dias).some((d) => d.ok && d.urgente) ? "; en amarillo, solo como urgencia" : ""}. Toca un día tachado para ver por qué no se puede.</div>
      {info && <div style={{ fontFamily: F, fontSize: 13, color: "#7A5A12", background: "#FBF3E2", border: "1px solid #F0DEB0", borderRadius: 10, padding: "8px 11px", marginTop: 8 }}>{info}</div>}
      {sel && (
        <div style={{ border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "10px 12px", marginTop: 10 }}>
          <div style={{ fontFamily: F, fontSize: 13.5, color: C.char }}>Pedir el <b>{fechaLarga(sel.fecha)}</b> ({sel.turno})</div>
          {sel.urgente && (
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 8, fontFamily: F, fontSize: 12.5, color: "#7A5A12", lineHeight: 1.4 }}>
              <input type="checkbox" checked={urg} onChange={(e) => setUrg(e.target.checked)} style={{ marginTop: 2 }} />
              Faltan menos de 10 días. Lo envío como urgencia: sé que solo se aceptará si dirección consigue cubrir mi turno.
            </label>
          )}
        </div>
      )}
      {err && <div style={{ fontFamily: F, fontSize: 12.5, color: C.red, marginTop: 8 }}>{err}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button onClick={onCancel} style={{ flex: 1, border: `1.5px solid ${C.brd}`, background: "#fff", borderRadius: 12, padding: 11, fontFamily: F, fontSize: 14, fontWeight: 600, cursor: "pointer" }}>Cancelar</button>
        <button onClick={enviar} disabled={!sel || busy || (sel.urgente && !urg)} style={{ ...btnDark, flex: 2, width: "auto", padding: 11, fontSize: 15, opacity: !sel || busy || (sel.urgente && !urg) ? 0.5 : 1 }}>{busy ? "Enviando…" : "Enviar"}</button>
      </div>
    </div>
  );
}
