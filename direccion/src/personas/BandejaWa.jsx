// #287: WhatsApp de Recao en Selección · salud de la conexión (wa_salud) y bandeja «Mensajes» (wa_mensajes)
// de quien no es candidata (trabajadoras o números desconocidos). Solo se lee: las filas las escriben
// la función de WhatsApp y la tarea wa_revisar_salud. Solo dirección (RLS es_admin()).
import { useState, useEffect, useCallback } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { ir } from "../ui.jsx";

const INDICADORES = [
  ["recepcion", "Recepción", "Mide si los mensajes que nos escriben llegan al panel."],
  ["conexion", "Conexión", "Mide si el número de Recao está conectado con Meta."],
  ["plantillas", "Plantillas", "Mide si los mensajes de primer contacto están aprobados por Meta."],
  ["calidad", "Calidad del número", "Mide si Meta nos ha limitado por quejas o bloqueos."],
];
const COL = {
  ok: { bg: "rgba(30,122,70,.10)", fg: "#1E7A46", punto: "#2E9B5B", txt: "Bien" },
  aviso: { bg: "rgba(201,140,20,.13)", fg: "#8a6a1e", punto: "#D9A21E", txt: "Atención" },
  error: { bg: "rgba(178,58,44,.11)", fg: "#B23A2C", punto: "#C8442F", txt: "Falla" },
};
// Cuando la fila aún no se ha comprobado, la fila solo dice «Sin comprobar»: se explica en llano
const llano = (s) => {
  const d = String(s?.detalle || "").trim();
  if (!d || /^sin comprobar$/i.test(d)) return "Todavía no se ha comprobado. Se revisa sola; si mañana sigue igual, avisa a Adri.";
  return d;
};
const hora = (f) => (f ? new Date(f).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const ultimas3 = (t) => { const d = String(t || "").replace(/\D/g, ""); return d ? `···${d.slice(-3)}` : ""; };

// Apartado para acabar de conectar: pegar la clave secreta de la app de Meta. Nunca se lee de vuelta;
// solo se sabe si está puesta o no. La edge function whatsapp-conectar la guarda y da de alta la URL.
function Conectar({ onHecho }) {
  const [est, setEst] = useState(null);
  const [clave, setClave] = useState("");
  const [yendo, setYendo] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => { sb.fn("whatsapp-conectar", { accion: "estado" }).then(setEst).catch(() => setEst({ error: true })); }, []);
  if (!est || est.error) return null;
  if (est.app_secret) return null; // ya está conectado: no se enseña nada

  const enviar = async () => {
    setYendo(true); setMsg(null);
    try {
      const r = await sb.fn("whatsapp-conectar", { app_secret: clave.trim() });
      setClave("");
      setMsg({ mal: false, txt: r.confirmado ? "Conectado. En cuanto escriba alguien, los mensajes aparecerán aquí." : "Alta aceptada. Meta tarda un momento en confirmarla; vuelve a entrar en un rato." });
      setEst((e) => ({ ...e, app_secret: true }));
      onHecho?.();
    } catch (e) { setMsg({ mal: true, txt: e.message }); }
    setYendo(false);
  };

  return (
    <div style={{ marginTop: 10, borderTop: "1px solid var(--line, #E5DFD3)", paddingTop: 10 }}>
      <b style={{ fontSize: 13.5 }}>Falta un paso para recibir mensajes</b>
      <p style={{ fontSize: 13, margin: "4px 0 8px", color: "var(--muted, #8a8073)" }}>
        Hace falta la clave secreta de la app de Meta. Está en developers.facebook.com → tu app «Recao» →
        Configuración de la app → Básica → Clave secreta de la app (hay que pulsar «Mostrar»). Pégala aquí y
        el resto se hace solo: no hay que tocar nada más en Meta.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input type="password" value={clave} onChange={(e) => setClave(e.target.value)} placeholder="32 letras y números"
          autoComplete="off" spellCheck={false}
          style={{ flex: "1 1 220px", minWidth: 0, padding: "9px 10px", border: "1px solid var(--line, #E5DFD3)", borderRadius: 9, fontSize: 14, fontFamily: "ui-monospace, monospace" }} />
        <button onClick={enviar} disabled={yendo || clave.trim().length < 32}
          style={{ padding: "9px 16px", borderRadius: 9, border: "none", fontWeight: 700, fontSize: 14, cursor: yendo || clave.trim().length < 32 ? "default" : "pointer", background: clave.trim().length < 32 ? "rgba(0,0,0,.08)" : "#2b2620", color: clave.trim().length < 32 ? "var(--muted, #8a8073)" : "#fff" }}>
          {yendo ? "Conectando…" : "Conectar"}
        </button>
      </div>
      {msg && <div style={{ marginTop: 8, fontSize: 13, color: msg.mal ? "#B23A2C" : "#1E7A46", fontWeight: 600 }}>{msg.txt}</div>}
    </div>
  );
}

export function SaludWa() {
  const [filas, setFilas] = useState(null);
  const [abierta, setAbierta] = useState(false);
  const recargar = useCallback(() => { sb.select("wa_salud", "select=clave,estado,detalle,actualizado_en").then(setFilas).catch(() => setFilas([])); }, []);
  useEffect(() => { recargar(); }, [recargar]);
  if (!filas || !filas.length) return null;
  const por = Object.fromEntries(filas.map((f) => [f.clave, f]));
  const mal = INDICADORES.filter(([k]) => por[k] && por[k].estado !== "ok").length;
  return (
    <section style={{ background: "var(--card, #fff)", border: "1px solid var(--line, #E5DFD3)", borderRadius: 14, padding: "12px 14px", marginBottom: 12 }}>
      <button onClick={() => setAbierta((a) => !a)} style={{ all: "unset", cursor: "pointer", display: "flex", alignItems: "center", gap: 10, width: "100%", flexWrap: "wrap" }}>
        <b style={{ fontSize: 14 }}>WhatsApp de Recao</b>
        <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {INDICADORES.map(([k, l]) => {
            const c = COL[por[k]?.estado] || COL.aviso;
            return <span key={k} title={`${l}: ${llano(por[k])}`} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: c.bg, color: c.fg }}>
              <i style={{ width: 8, height: 8, borderRadius: 99, background: c.punto, display: "inline-block" }} />{l}
            </span>;
          })}
        </span>
        <span style={{ marginLeft: "auto", fontSize: 12.5, color: "var(--muted, #8a8073)" }}>{mal ? `${mal} por revisar` : "Todo bien"} {abierta ? "▲" : "▼"}</span>
      </button>
      {abierta && (
        <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "grid", gap: 8 }}>
          {INDICADORES.map(([k, l, que]) => {
            const f = por[k];
            const c = COL[f?.estado] || COL.aviso;
            return (
              <li key={k} style={{ borderLeft: `4px solid ${c.punto}`, background: c.bg, borderRadius: 8, padding: "8px 10px" }}>
                <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                  <b style={{ fontSize: 13.5 }}>{l}</b><span style={{ fontSize: 12, fontWeight: 700, color: c.fg }}>{c.txt}</span>
                  {f?.actualizado_en && <span style={{ fontSize: 11.5, color: "var(--muted, #8a8073)", marginLeft: "auto" }}>Revisado {hora(f.actualizado_en)}</span>}
                </div>
                <div style={{ fontSize: 13, marginTop: 3, overflowWrap: "anywhere" }}>{f ? llano(f) : "Sin datos todavía."}</div>
                <div style={{ fontSize: 11.5, color: "var(--muted, #8a8073)", marginTop: 2 }}>{que}</div>
              </li>
            );
          })}
        </ul>
      )}
      <Conectar onHecho={recargar} />
    </section>
  );
}

export function useMensajesWa() {
  const [msgs, setMsgs] = useState(null);
  const [nombres, setNombres] = useState({});
  const cargar = useCallback(async () => {
    try {
      const m = await sb.select("wa_mensajes", "select=id,tipo_remitente,usuario_id,nombre,tipo,texto,creado_en,leido_en,telefono&order=creado_en.desc&limit=200");
      setMsgs(m || []);
      const ids = [...new Set((m || []).map((x) => x.usuario_id).filter(Boolean))];
      if (ids.length) {
        const u = await sb.select("usuarios", `select=id,nombre&id=in.(${ids.join(",")})`).catch(() => []);
        setNombres(Object.fromEntries((u || []).map((x) => [x.id, x.nombre])));
      }
    } catch (e) { setMsgs([]); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  return { msgs, nombres, cargar, setMsgs, sinLeer: (msgs || []).filter((x) => !x.leido_en).length };
}

export function BandejaWa({ user, bandeja }) {
  const { msgs, nombres, setMsgs } = bandeja;
  const [abierto, setAbierto] = useState(null);
  if (!msgs) return <div className="state">Cargando…</div>;
  const quien = (m) => (m.usuario_id || m.tipo_remitente === "trabajadora")
    ? (nombres[m.usuario_id] || m.nombre || "Trabajadora")
    : `Número desconocido ${ultimas3(m.telefono)}`;
  const abrir = async (m) => {
    setAbierto(m.id);
    if (m.leido_en) return;
    const ahora = new Date().toISOString();
    setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, leido_en: ahora } : x)));
    try { await sb.update("wa_mensajes", `id=eq.${m.id}&leido_en=is.null`, { leido_en: ahora, leido_por: user?.id || null }); }
    catch (e) {
      try { await sb.update("wa_mensajes", `id=eq.${m.id}&leido_en=is.null`, { leido_en: ahora }); }
      catch (e2) { setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, leido_en: null } : x))); }
    }
  };
  if (!msgs.length) return <p className="empty" style={{ padding: "18px 4px", color: "var(--muted, #8a8073)", fontSize: 13.5 }}>Nadie que no sea candidata ha escrito al WhatsApp de Recao. Los mensajes de las candidatas están en su conversación (pestaña WhatsApp de Candidatas).</p>;
  return (
    <div>
      <p style={{ fontSize: 12.5, color: "var(--muted, #8a8073)", margin: "0 0 10px" }}>Mensajes de trabajadoras o números que no son candidatas. Para contestar, hazlo desde el móvil.</p>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
        {msgs.map((m) => {
          const ab = abierto === m.id;
          const nuevo = !m.leido_en;
          const esTrab = !!m.usuario_id;
          return (
            <li key={m.id} onClick={() => abrir(m)} style={{ cursor: "pointer", background: "var(--card, #fff)", border: `1px solid ${nuevo ? "#D9A21E" : "var(--line, #E5DFD3)"}`, borderRadius: 12, padding: "10px 12px" }}>
              <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                {nuevo && <i title="Sin leer" style={{ width: 8, height: 8, borderRadius: 99, background: "#C8442F", display: "inline-block" }} />}
                <b style={{ fontSize: 14 }}>{quien(m)}</b>
                <span style={{ fontSize: 11.5, fontWeight: 700, padding: "1px 7px", borderRadius: 999, background: esTrab ? "rgba(30,122,70,.10)" : "rgba(0,0,0,.06)", color: esTrab ? "#1E7A46" : "var(--muted, #8a8073)" }}>{esTrab ? "Trabajadora" : "Desconocido"}</span>
                <span style={{ fontSize: 12, color: "var(--muted, #8a8073)", marginLeft: "auto" }}>{hora(m.creado_en)}</span>
              </div>
              <div style={{ fontSize: 13.5, marginTop: 4, overflowWrap: "anywhere", whiteSpace: ab ? "pre-wrap" : "nowrap", overflow: ab ? "visible" : "hidden", textOverflow: "ellipsis" }}>
                {m.tipo === "archivo" ? "📎 Ha mandado un archivo (ábrelo en el móvil)" : (m.texto || "(sin texto)")}
              </div>
              {ab && esTrab && (
                <button className="btn-txt" onClick={(e) => { e.stopPropagation(); ir(`personas/equipo/ficha:${m.usuario_id}`); }} style={{ marginTop: 6, background: "none", border: "none", padding: 0, color: "var(--text, #2b2620)", fontWeight: 700, fontSize: 13, textDecoration: "underline", cursor: "pointer" }}>
                  Ver ficha de {nombres[m.usuario_id] || m.nombre || "la trabajadora"} →
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
