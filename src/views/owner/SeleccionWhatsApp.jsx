// #282: WhatsApp de Selección · lista de conversaciones, conversación, ratos para llamar y preguntas del cuestionario
import { useState } from "react";
import { F, SF, C, SHADOW } from "../../lib/styles.js";
import { sb } from "../../lib/supabase.js";

const DIA_MS = 24 * 3600 * 1000;
const DIAS_C = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MESES_C = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const CRIT_CORTO = { c_turnos: "Turnos", c_cercania: "Cerca", c_incorporacion: "Disponible ya", c_experiencia: "Experiencia" };
const hhmm = (t) => (t ? String(t).slice(0, 5) : "");
export function hoyMadrid() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date()); }
function horaMadrid() { return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()); }
export function ratoTexto(r) {
  if (!r) return "";
  const d = new Date(r.dia + "T12:00:00Z");
  const h = r.hora_desde && r.hora_hasta ? ` (${hhmm(r.hora_desde)} a ${hhmm(r.hora_hasta)})` : r.hora_desde ? ` (desde ${hhmm(r.hora_desde)})` : r.hora_hasta ? ` (hasta ${hhmm(r.hora_hasta)})` : "";
  return `${DIAS_C[d.getUTCDay()]} ${d.getUTCDate()} ${MESES_C[d.getUTCMonth()]} por la ${r.parte === "manana" ? "mañana" : "tarde"}${h}`;
}
const fmtDH = (f) => (f ? new Date(f).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
// Mismo criterio que la función del servidor: cupo, días pasados y el rato de hoy que ya terminó
export function ratosLibres(ratos, convs) {
  const hoy = hoyMadrid(), ahora = horaMadrid();
  const n = {};
  convs.forEach((v) => { if (v.estado === "llamada" && v.rato_id) n[v.rato_id] = (n[v.rato_id] || 0) + 1; });
  return ratos.filter((r) => {
    if (!r.activo || r.dia < hoy) return false;
    if ((n[r.id] || 0) >= r.cupo) return false;
    if (r.dia === hoy) { const fin = r.hora_hasta ? hhmm(r.hora_hasta) : r.parte === "manana" ? "15:00" : "21:00"; if (ahora >= fin) return false; }
    return true;
  });
}
const T = {
  gold: { bg: "#FBF0DA", fg: "#8a6a1e" }, red: { bg: "#FBEAE7", fg: "#B23A2C" }, green: { bg: "#E7F3EC", fg: "#1E7A46" }, grey: { bg: "#ECE8E1", fg: "#6B6358" },
};
export function estadoConv(v, total, rato) {
  const e = v?.estado;
  const tot = total || 0;
  if (e === "esperando") return { t: "Esperando respuesta", s: v.enviado_en ? `Enviado ${fmtDH(v.enviado_en)}` : "Plantilla enviada", c: T.gold };
  if (e === "contestando") return { t: `Contestando (${v.paso || 0} de ${tot})`, s: "Está respondiendo las preguntas", c: T.gold };
  if (e === "decidir") return { t: "Te toca decidir", s: "Ha contestado todo. Decide si la llamas", c: T.red };
  if (e === "plantilla_llamada") return { t: "Ratos enviados", s: "Con plantilla: esperando que pulse «Ver horas disponibles»", c: T.green };
  if (e === "ratos") return { t: "Ratos enviados", s: "Esperando que elija cuándo", c: T.green };
  if (e === "llamada") return { t: "Llamada apuntada", s: rato ? ratoTexto(rato) : "", c: T.green };
  if (e === "esperando_hueco") return { t: "Esperando hueco", s: "No quedaban ratos libres: abre uno y vuelve a ofrecérselos", c: T.red };
  if (e === "llamada_hecha") return { t: "Llamada hecha", s: rato ? ratoTexto(rato) : "", c: T.grey };
  if (e === "no_interesa") return { t: "No le interesa", s: "Contestó «No me interesa»", c: T.grey };
  if (e === "descartada") return { t: "Descartada", s: "", c: T.grey };
  return { t: e || "", s: "", c: T.grey };
}
export function TagConv({ est }) {
  return <span style={{ fontFamily: F, fontSize: 10.5, fontWeight: 700, color: est.c.fg, background: est.c.bg, borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap" }}>{est.t}</span>;
}
const lbl = { fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: C.mutL, margin: "14px 0 6px" };
const btnP = (on = true) => ({ background: on ? C.char : "#E5DFD3", color: on ? C.gold : C.mut, border: "none", borderRadius: 11, padding: "11px 14px", fontFamily: F, fontSize: 13.5, fontWeight: 700, cursor: on ? "pointer" : "default" });
const btnS = { background: "#fff", color: C.char, border: `1.5px solid ${C.brd}`, borderRadius: 11, padding: "10px 14px", fontFamily: F, fontSize: 13.5, fontWeight: 700, cursor: "pointer" };
const inp = { boxSizing: "border-box", border: `1.5px solid ${C.brd}`, borderRadius: 10, padding: "8px 10px", fontFamily: F, fontSize: 13.5, color: C.char, outline: "none", background: "#fff" };
// Bloque que se abre y se cierra. Nace cerrado: en la conversación lo que importa de un vistazo
// es lo que ha contestado, no el historial de mensajes.
function Desplegable({ titulo, nota, abiertoAlPrincipio = false, children }) {
  const [ab, setAb] = useState(abiertoAlPrincipio);
  return (
    <div style={{ marginTop: 12, background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, overflow: "hidden" }}>
      <button onClick={() => setAb((x) => !x)} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", background: "none", border: "none", padding: "11px 13px", cursor: "pointer" }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontFamily: F, fontSize: 13.5, fontWeight: 700, color: C.char }}>{titulo}</span>
          {nota && <span style={{ display: "block", fontFamily: F, fontSize: 11.5, color: C.mutL, marginTop: 1 }}>{nota}</span>}
        </span>
        <span style={{ fontFamily: F, fontSize: 12, color: C.mut }}>{ab ? "▲" : "▼"}</span>
      </button>
      {ab && <div style={{ padding: "0 13px 13px", borderTop: `1px solid ${C.brdL}` }}>{children}</div>}
    </div>
  );
}

// ---------- Guion de la llamada, hecho con su perfil delante ----------
// No es un guion genérico: lo que hay que contrastar sale de lo que ella ha contestado por WhatsApp
// y de los criterios que siguen en interrogante. El protocolo completo está en el proyecto
// (claude/seleccion/llamada-guion.md); esto es el recordatorio de diez minutos.
const PUESTO_TXT = {
  apoyo: "apoyo, 28 h, turnos rotativos de 10:00 a 16:00 y de 16:00 a 22:00, siempre con una compañera",
  principal: "turno principal, 40 h, mañana de 7:00 a 15:00 o tarde de 15:00 a 23:00",
};
function queContrastar(c, resp) {
  const out = [];
  const de = (k) => [...(resp || [])].reverse().find((r) => r.criterio === k);
  const t = de("c_turnos"), ce = de("c_cercania"), inc = de("c_incorporacion");

  if (t && /sin problema/i.test(t.respuesta)) out.push({ q: "«Un sábado cierras a las 22:00 y el domingo entras a las 10:00. ¿Eso lo llevas bien?»", por: "Dijo que sí a los turnos: toca el caso concreto, que es lo que no se contesta en automático." });
  else if (t) out.push({ q: `«¿Qué pasaría los turnos que no te encajan?»`, por: `Contestó «${t.respuesta}», y el puesto es rotativo. Esto es lo primero que hay que aclarar.`, ojo: true });
  else if (c.c_turnos !== "Sí") out.push({ q: "«¿Puedes con mañanas y tardes rotativas, y trabajar fines de semana?»", por: "No lo ha contestado y del currículum no se saca." });

  if (ce && /público|traen/i.test(ce.respuesta)) out.push({ q: "«¿Cómo volverías a casa un domingo saliendo a las 22:00?»", por: `Contestó «${ce.respuesta}». Volver de noche desde Entrenúcleos es el motivo real por el que alguna se ha ido antes.`, ojo: true });
  else if (!ce && c.c_cercania !== "Sí") out.push({ q: "«¿Cómo vendrías a la tienda y cómo volverías de noche?»", por: "No consta ni su población ni cómo llegaría." });

  if (inc && /jornada completa/i.test(inc.respuesta)) out.push({ q: "«¿Qué fecha real podrías empezar, contando el preaviso?»", por: "Está trabajando a jornada completa: avisaría con 15 días." });
  else if (inc && /parcial/i.test(inc.respuesta)) out.push({ q: "«¿Cómo lo harías con lo que tienes ahora?»", por: "Trabaja a tiempo parcial: hay que ver si lo deja o lo quiere compaginar." });
  else if (inc) out.push({ q: "«¿Desde qué día podrías empezar?»", por: "Dijo que puede empezar ya: conviene ponerle fecha." });

  const cuarta = (resp || []).find((r) => !r.criterio);
  if (cuarta && /meses|no lo s/i.test(cuarta.respuesta)) out.push({ q: "No se lo preguntes otra vez.", por: `Contestó «${cuarta.respuesta}». Ya te ha dicho la verdad: es dato para decidir, no algo que apretar.` });

  if (c.c_experiencia !== "Sí") out.push({ q: "«¿Has trabajado en tienda o cara al público antes?»", por: "Del currículum no queda claro." });
  return out;
}
function GuionLlamada({ c, conv, resp }) {
  const contrastar = queContrastar(c, resp);
  const cuerpo = { fontFamily: F, fontSize: 13, color: C.char, lineHeight: 1.5 };
  const porque = { fontFamily: F, fontSize: 11.5, color: C.mut, lineHeight: 1.4, marginTop: 2 };
  const h = { fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: C.mutL, margin: "12px 0 5px" };
  return (
    <div>
      <div style={h}>Quién es</div>
      <div style={cuerpo}>
        {c.poblacion ? `${c.poblacion}. ` : ""}{String(c.resumen || "Sin resumen del currículum.").slice(0, 260)}{String(c.resumen || "").length > 260 ? "…" : ""}
      </div>
      <div style={{ ...porque, marginTop: 4 }}>Le ofreciste {PUESTO_TXT[conv.puesto] || "el puesto"}.</div>

      <div style={h}>Que hable ella · 3 o 4 minutos</div>
      <div style={cuerpo}>«¿Cómo acabaste trabajando en tienda?»</div>
      <div style={cuerpo}>«Cuéntame un día normal en tu último trabajo, de la primera hora a la última.»</div>
      <div style={porque}>Y cuando diga algo revelador: «¿y qué hiciste tú esa vez?». Si llevas cinco minutos sin preguntar, estás vendiendo el puesto en vez de evaluarla.</div>

      {contrastar.length > 0 && (
        <>
          <div style={h}>Lo que hay que contrastar</div>
          {contrastar.map((x, i) => (
            <div key={i} style={{ padding: "7px 0", borderTop: i ? `1px solid ${C.brdL}` : "none" }}>
              <div style={{ ...cuerpo, fontWeight: x.ojo ? 700 : 400, color: x.ojo ? "#B23A2C" : C.char }}>{x.q}</div>
              <div style={porque}>{x.por}</div>
            </div>
          ))}
        </>
      )}

      <div style={h}>Contarle el puesto tal cual es</div>
      <div style={cuerpo}>Sin adornar: fines de semana, hasta las 22:00, de pie, reponer, limpiar, caja y atender a la vez. Y entonces:</div>
      <div style={{ ...cuerpo, fontWeight: 700, marginTop: 4 }}>«¿Qué es lo que peor te suena de todo esto?»</div>
      <div style={porque}>Quien dice «nada, todo bien» te está diciendo lo que quieres oír. Quien dice «los domingos me van a costar» te está dando lo más valioso de la llamada.</div>

      <div style={{ marginTop: 12, background: "#FBEAE7", borderLeft: "3px solid #B23A2C", borderRadius: "0 10px 10px 0", padding: "9px 11px", fontFamily: F, fontSize: 12.5, color: "#7A2B21", lineHeight: 1.45 }}>
        <b>Nada de dinero por teléfono.</b> Ni sueldo, ni plus, ni cámaras, ni disciplinario. Si lo saca ella: «es lo del convenio de alimentación de Sevilla, y el detalle te lo cuento cuando nos veamos».
      </div>
      <div style={{ ...cuerpo, marginTop: 10 }}>Al cerrar, dile <b>qué día le contestas</b>. Y contéstale ese día, aunque sea que no.</div>
      <div style={porque}>Decide en los dos minutos siguientes a colgar, antes de llamar a nadie más: entrevista, no, o duda apuntando qué te falta por saber.</div>
    </div>
  );
}

function Hoja({ onClose, children, z = 85 }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(30,26,20,0.5)", zIndex: z, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.cream, width: "100%", maxWidth: 560, maxHeight: "92vh", overflowY: "auto", borderRadius: "20px 20px 0 0", padding: "18px 18px 26px", boxSizing: "border-box" }}>
        <div style={{ width: 40, height: 4, background: C.brd, borderRadius: 999, margin: "0 auto 14px" }} />
        {children}
        <button onClick={onClose} style={{ width: "100%", marginTop: 12, background: "none", border: "none", color: C.mut, fontFamily: F, fontSize: 14, fontWeight: 600, cursor: "pointer" }}>Cerrar</button>
      </div>
    </div>
  );
}

// ---------- Pestaña WhatsApp: una línea por conversación ----------
export function PestanaWhatsApp({ rows, convs, ratos, preguntas, Foto, onAbrir, onRatos, onPreguntas }) {
  const total = preguntas.filter((p) => p.activa).length;
  const porId = Object.fromEntries(rows.map((r) => [r.id, r]));
  const ratoPor = Object.fromEntries(ratos.map((r) => [r.id, r]));
  const ord = (v) => (v.estado === "decidir" ? 0 : v.estado === "esperando_hueco" ? 1 : ["esperando", "contestando", "plantilla_llamada", "ratos", "llamada"].includes(v.estado) ? 2 : 3);
  const lista = convs.filter((v) => porId[v.candidato_id]).sort((a, b) => ord(a) - ord(b) || (ord(a) === 0 ? String(a.decidir_desde).localeCompare(String(b.decidir_desde)) : String(b.actualizado_en).localeCompare(String(a.actualizado_en))));
  const libres = ratosLibres(ratos, convs).length;
  return (
    <div>
      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <button onClick={onRatos} style={{ ...btnS, flex: 1 }}>Ratos para llamar <span style={{ color: libres ? "#1E7A46" : "#B23A2C", marginLeft: 4 }}>{libres} libre{libres === 1 ? "" : "s"}</span></button>
        <button onClick={onPreguntas} style={{ ...btnS, flex: 1 }}>Preguntas ({total})</button>
      </div>
      {!lista.length ? (
        <div style={{ fontFamily: SF, fontSize: 15, color: C.mut, textAlign: "center", padding: 30, background: "#fff", borderRadius: 16, border: `1px solid ${C.brdL}` }}>Todavía no has escrito a nadie. Ve a «Interesan» y pulsa «WhatsApp» en una tarjeta.</div>
      ) : lista.map((v) => {
        const c = porId[v.candidato_id];
        const est = estadoConv(v, total, ratoPor[v.rato_id]);
        const dias = v.estado === "decidir" && v.decidir_desde ? Math.floor((Date.now() - new Date(v.decidir_desde).getTime()) / DIA_MS) : 0;
        return (
          <button key={v.candidato_id} onClick={() => onAbrir(c.id)} style={{ display: "flex", width: "100%", gap: 12, alignItems: "center", textAlign: "left", background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 14, padding: "11px 13px", marginBottom: 8, cursor: "pointer", boxShadow: SHADOW.card }}>
            <Foto c={c} size={40} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontFamily: SF, fontSize: 15.5, color: C.char }}>{c.nombre}</span>
              <span style={{ display: "block", fontFamily: F, fontSize: 12, color: C.mut, marginTop: 1 }}>{est.s}</span>
              {dias >= 1 && <span style={{ display: "block", fontFamily: F, fontSize: 11.5, fontWeight: 700, color: "#B23A2C", marginTop: 2 }}>Lleva {dias === 1 ? "más de un día" : `${dias} días`} esperando tu decisión · hará falta la plantilla para escribirle</span>}
            </span>
            <TagConv est={est} />
          </button>
        );
      })}
    </div>
  );
}

// ---------- Una conversación ----------
export function ConversacionWa({ c, conv, msgs, preguntas, ratos, huecos, adminsPor, convs, Crit, onClose, onCambio, flash, onReenviar, puedeReenviar }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [anotando, setAnotando] = useState(false);
  const [obs, setObs] = useState("");
  const total = preguntas.filter((p) => p.activa).length;
  const rato = ratos.find((r) => r.id === conv.rato_id);
  const hueco = huecos?.find((h) => h.id === conv.entrevista_id);
  const quienEntrevista = hueco?.creado_por ? adminsPor?.[hueco.creado_por] : null;
  const huecoTexto = (h) => {
    const d = new Date(h.dia + "T12:00:00Z").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
    return `${d} a las ${String(h.hora_desde).slice(0, 5)}`;
  };
  const est = estadoConv(conv, total, rato);
  const resp = Array.isArray(conv.respuestas) ? conv.respuestas : [];
  const activas = preguntas.filter((p) => p.activa).sort((a, b) => a.orden - b.orden);
  const fin = conv.ultima_entrada ? new Date(new Date(conv.ultima_entrada).getTime() + DIA_MS) : null;
  const abierta = fin && fin.getTime() > Date.now();
  const libres = ratosLibres(ratos, convs).length;
  const ofrecer = async () => {
    setBusy(true); setErr("");
    try { const r = await sb.fn("whatsapp-candidatas", { action: "ofrecer_ratos", candidato_id: c.id }); flash(r?.via === "plantilla" ? "Plantilla enviada: los ratos le llegan cuando pulse el botón" : "Ratos enviados"); await onCambio(); }
    catch (e) { setErr(e.message || "No se ha podido enviar"); }
    setBusy(false);
  };
  const marcar = async (accion, pregunta, observacion) => {
    if (pregunta && !window.confirm(pregunta)) return;
    setBusy(true); setErr("");
    try {
      await sb.rpc("seleccion_conversacion_marcar", { p_candidato: c.id, p_accion: accion, p_observacion: observacion ?? null });
      flash(accion === "descartar" ? "Descartada" : accion === "observacion" ? "Observación guardada" : "Llamada marcada como hecha");
      setAnotando(false); await onCambio();
    }
    catch (e) { setErr(e.message || "Error"); }
    setBusy(false);
  };
  const puedeDecidir = ["decidir", "esperando_hueco", "ratos", "plantilla_llamada"].includes(conv.estado);
  const yaMandados = ["ratos", "plantilla_llamada"].includes(conv.estado);
  // Se puede marcar la llamada desde cualquier punto en que ya tenga sentido haberla llamado:
  // con rato apuntado, o sin él, que es lo normal desde que no se abren ratos.
  const puedeMarcarLlamada = ["llamada", "decidir", "esperando_hueco", "ratos", "plantilla_llamada"].includes(conv.estado);
  return (
    <Hoja onClose={onClose}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
        <div>
          <div style={{ fontFamily: SF, fontSize: 20, color: C.char }}>{c.nombre}</div>
          <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 2 }}>Plantilla de {conv.puesto === "apoyo" ? "apoyo" : conv.puesto === "principal" ? "principal" : "contacto"}{conv.enviado_en ? ` · enviada ${fmtDH(conv.enviado_en)}` : ""}</div>
          {c.telefono && <a href={`tel:${c.telefono.replace(/\s/g, "")}`} style={{ display: "inline-block", marginTop: 4, fontFamily: F, fontSize: 13, color: C.blu, textDecoration: "none" }}>📞 {c.telefono}</a>}
        </div>
        <TagConv est={est} />
      </div>
      <Crit c={c} resp={resp} />

      <div style={lbl}>Lo que ha contestado · {resp.length} de {total}</div>
      <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "4px 13px" }}>
        {activas.map((p, i) => {
          const r = resp.find((x) => x.pregunta_id === p.id);
          return (
            <div key={p.id} style={{ padding: "9px 0", borderTop: i ? `1px solid ${C.brdL}` : "none" }}>
              <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, lineHeight: 1.4 }}>{p.texto}</div>
              <div style={{ fontFamily: F, fontSize: 14, fontWeight: 700, color: r ? C.char : C.mutL, marginTop: 3 }}>{r ? r.respuesta : "Sin contestar"}</div>
            </div>
          );
        })}
        {/* Respuestas a preguntas que ya no están activas */}
        {resp.filter((r) => !activas.some((p) => p.id === r.pregunta_id)).map((r) => (
          <div key={r.pregunta_id} style={{ padding: "9px 0", borderTop: `1px solid ${C.brdL}` }}>
            <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>{r.pregunta}</div>
            <div style={{ fontFamily: F, fontSize: 14, fontWeight: 700, color: C.char, marginTop: 3 }}>{r.respuesta}</div>
          </div>
        ))}
      </div>

      <div style={{ marginTop: 12, fontFamily: F, fontSize: 12.5, lineHeight: 1.5, borderRadius: 12, padding: "10px 12px", background: abierta ? "#E7F3EC" : "#F5F0E6", color: abierta ? "#1E5B36" : C.char }}>
        {!conv.ultima_entrada ? "Aún no ha contestado nada. Mientras no conteste, solo se le puede escribir con plantilla."
          : abierta ? <>La conversación está abierta hasta el <b>{fmtDH(fin)}</b>. Hasta entonces, lo que se le mande es mensaje normal, sin plantilla.</>
            : <>Han pasado más de 24 horas desde su última respuesta ({fmtDH(conv.ultima_entrada)}). Para ofrecerle ratos se le manda antes la plantilla «recao_llamada» (mensaje de pago) y los ratos le llegan cuando pulse «Ver horas disponibles».</>}
      </div>

      {conv.estado === "llamada" && rato && <div style={{ marginTop: 12, fontFamily: F, fontSize: 13.5, color: "#1E5B36", background: "#E7F3EC", borderRadius: 12, padding: "10px 12px" }}>Llamada apuntada: <b>{ratoTexto(rato)}</b></div>}
      {conv.estado === "entrevista" && hueco && <div style={{ marginTop: 12, fontFamily: F, fontSize: 13.5, color: "#8a6a1e", background: "#FBF3DF", borderRadius: 12, padding: "10px 12px" }}>Entrevista apuntada: <b>{huecoTexto(hueco)}</b>{quienEntrevista ? <> · la hace <b>{quienEntrevista}</b></> : null}</div>}
      {["plantilla_entrevista", "esperando_entrevista", "huecos"].includes(conv.estado) && <div style={{ marginTop: 12, fontFamily: F, fontSize: 13.5, color: C.mut, background: C.cream, borderRadius: 12, padding: "10px 12px" }}>Se le han mandado los huecos de entrevista. Todavía no ha elegido ninguno.</div>}
      {err && <div style={{ fontFamily: F, fontSize: 13, color: "#B23A2C", marginTop: 10 }}>{err}</div>}

      {/* Lo que se apuntó al colgar. Es lo que se quiere tener delante el día de la entrevista. */}
      {conv.llamada_observacion && !anotando && (
        <div style={{ marginTop: 12, background: "#FFFDF7", border: `1px solid ${C.gold}`, borderRadius: 12, padding: "10px 12px" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <span style={{ fontFamily: F, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "#8a6a1e" }}>De la llamada</span>
            {conv.llamada_en && <span style={{ fontFamily: F, fontSize: 11.5, color: C.mutL }}>{fmtDH(conv.llamada_en)}</span>}
            <button onClick={() => { setObs(conv.llamada_observacion || ""); setAnotando(true); }} style={{ marginLeft: "auto", background: "none", border: "none", color: C.blu, fontFamily: F, fontSize: 12, fontWeight: 700, cursor: "pointer", padding: 0 }}>Editar</button>
          </div>
          <div style={{ fontFamily: F, fontSize: 13.5, color: C.char, lineHeight: 1.5, whiteSpace: "pre-wrap", marginTop: 4 }}>{conv.llamada_observacion}</div>
        </div>
      )}

      {anotando && (
        <div style={{ marginTop: 14, background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: 12 }}>
          <div style={{ fontFamily: F, fontSize: 13.5, fontWeight: 700, color: C.char }}>¿Qué te ha dado la llamada?</div>
          <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 2, lineHeight: 1.45 }}>Lo que quieras tener delante en la entrevista: cómo la has visto, algo que haya dicho, lo que te falta por saber.</div>
          <textarea value={obs} onChange={(e) => setObs(e.target.value)} rows={4} autoFocus
            placeholder="Muy predispuesta. Dice que puede empezar cuando sea. Preguntar por qué dejó el último sitio."
            style={{ ...inp, width: "100%", marginTop: 8, resize: "vertical", lineHeight: 1.45 }} />
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button onClick={() => marcar(conv.estado === "llamada_hecha" ? "observacion" : "llamada_hecha", null, obs)} disabled={busy} style={{ ...btnP(!busy), flex: 2 }}>
              {busy ? "Guardando…" : conv.estado === "llamada_hecha" ? "Guardar observación" : "Guardar y marcar llamada hecha"}
            </button>
            <button onClick={() => { setAnotando(false); setErr(""); }} disabled={busy} style={{ ...btnS, flex: 1 }}>Cancelar</button>
          </div>
          <div style={{ fontFamily: F, fontSize: 11.5, color: C.mutL, marginTop: 7 }}>Puedes guardar sin escribir nada, y volver a editarlo luego.</div>
        </div>
      )}

      {yaMandados && !anotando && <div style={{ marginTop: 12, fontFamily: F, fontSize: 13, color: C.mut, background: C.cream, borderRadius: 12, padding: "10px 12px" }}>{conv.estado === "ratos" ? "Ya se le mandaron ratos y no ha elegido ninguno. Si los de entonces ya pasaron, abre nuevos y reenvíaselos." : "Se le mandó la plantilla de la llamada y todavía no ha pulsado el botón."}</div>}
      {puedeDecidir && !anotando && (
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button onClick={ofrecer} disabled={busy || !libres} style={{ ...btnP(!busy && !!libres), flex: 2 }}>{!libres ? "No tienes ningún rato libre" : busy ? "Enviando…" : yaMandados ? (abierta ? "Reenviarle los ratos" : "Reenviarle los ratos (con plantilla)") : abierta ? "Ofrecerle ratos para llamar" : "Ofrecerle ratos (con plantilla)"}</button>
          <button onClick={() => marcar("descartar", `¿Descartar a ${c.nombre}? Pasa a «Descartadas». No se le envía nada.`)} disabled={busy} style={{ ...btnS, flex: 1, color: "#B23A2C" }}>Descartar</button>
        </div>
      )}
      {puedeMarcarLlamada && !anotando && (
        <button onClick={() => { setObs(conv.llamada_observacion || ""); setAnotando(true); }} disabled={busy}
          style={{ ...(conv.estado === "llamada" ? btnP(!busy) : btnS), width: "100%", marginTop: puedeDecidir ? 8 : 14 }}>
          {conv.estado === "llamada" ? "Marcar llamada hecha (libera el rato)" : "Ya la he llamado · apuntar observación"}
        </button>
      )}
      {conv.estado === "llamada" && !anotando && (
        <button onClick={() => marcar("descartar", `¿Descartar a ${c.nombre}? Pasa a «Descartadas» y se libera su rato. No se le envía nada.`)} disabled={busy} style={{ ...btnS, width: "100%", marginTop: 8, color: "#B23A2C" }}>Descartar</button>
      )}
      {conv.estado === "llamada_hecha" && !conv.llamada_observacion && !anotando && (
        <button onClick={() => { setObs(""); setAnotando(true); }} disabled={busy} style={{ ...btnS, width: "100%", marginTop: 14 }}>Apuntar lo que te dio la llamada</button>
      )}

      {c.estado === "interesa" && ["esperando", "no_interesa", "llamada_hecha"].includes(conv.estado) && onReenviar && (
        <button onClick={() => onReenviar(c)} disabled={!puedeReenviar} style={{ ...btnS, width: "100%", marginTop: 12, color: puedeReenviar ? C.char : C.mut }}>Volver a enviar la plantilla de contacto</button>
      )}
      {msgs?.length > 0 && (
        <Desplegable titulo="La conversación" nota={`${msgs.length} mensaje${msgs.length === 1 ? "" : "s"}${msgs[0]?.creado_en ? ` · el último ${fmtDH(msgs[msgs.length - 1].creado_en)}` : ""}`}>
          <div style={{ paddingTop: 10 }}>
            {msgs.map((m) => (
              <div key={m.id} style={{ display: "flex", justifyContent: m.sentido === "entrada" ? "flex-start" : "flex-end", marginBottom: 6 }}>
                <div style={{ maxWidth: "85%", background: m.sentido === "entrada" ? C.cream : "#E7F3EC", border: `1px solid ${C.brdL}`, borderRadius: 10, padding: "7px 10px" }}>
                  <div style={{ fontFamily: F, fontSize: 10.5, color: C.mutL }}>{m.sentido === "entrada" ? "Ella" : "Recao"} · {fmtDH(m.creado_en)}{m.estado === "fallido" ? " · no entregado" : m.estado === "leido" ? " · leído" : ""}</div>
                  <div style={{ fontFamily: F, fontSize: 13, color: m.estado === "fallido" ? "#B23A2C" : C.char, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                    {m.tipo === "archivo" ? <i>Ha enviado un archivo</i> : m.tipo === "error" ? (m.error || "No se ha podido enviar") : m.sentido === "salida" && m.tipo === "plantilla" ? String(m.texto || "") : m.tipo === "boton" ? <>Ha pulsado «{m.texto}»</> : m.texto}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Desplegable>
      )}

      {/* El guion va el último, debajo de la conversación, y con su perfil por delante */}
      <Desplegable titulo="Guion de la llamada" nota="Diez minutos, con su perfil delante">
        <GuionLlamada c={c} conv={conv} resp={resp} />
      </Desplegable>
    </Hoja>
  );
}

// ---------- Ratos para llamar ----------
export function RatosWa({ ratos, convs, rows, usuarioId, onClose, onCambio, flash }) {
  const [f, setF] = useState({ dia: "", parte: "manana", desde: "", hasta: "", cupo: 1 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const hoy = hoyMadrid();
  const porNombre = Object.fromEntries(rows.map((r) => [r.id, r.nombre]));
  const proximos = ratos.filter((r) => r.activo && r.dia >= hoy).sort((a, b) => (a.dia + a.parte + (a.hora_desde || "")).localeCompare(b.dia + b.parte + (b.hora_desde || "")));
  const libres = new Set(ratosLibres(ratos, convs).map((r) => r.id));
  const anadir = async () => {
    setErr("");
    if (!f.dia || f.dia < hoy) { setErr("Elige un día de hoy en adelante"); return; }
    if (f.desde && f.hasta && f.hasta <= f.desde) { setErr("La hora de fin tiene que ser después de la de inicio"); return; }
    setBusy(true);
    try {
      await sb.insert("seleccion_ratos", { dia: f.dia, parte: f.parte, hora_desde: f.desde || null, hora_hasta: f.hasta || null, cupo: Math.max(1, Number(f.cupo) || 1), creado_por: usuarioId || null });
      setF((x) => ({ ...x, desde: "", hasta: "", cupo: 1 })); flash("Rato abierto"); await onCambio();
    } catch (e) { setErr(e.message || "Error"); }
    setBusy(false);
  };
  const quitar = async (r, ocupados) => {
    if (!window.confirm(ocupados ? `Este rato tiene ${ocupados} llamada${ocupados === 1 ? "" : "s"} apuntada${ocupados === 1 ? "" : "s"}. Si lo quitas, deja de ofrecerse, pero esas llamadas siguen apuntadas. ¿Quitarlo?` : "¿Quitar este rato? Deja de ofrecerse.")) return;
    setBusy(true);
    try { await sb.update("seleccion_ratos", `id=eq.${r.id}`, { activo: false }); flash("Rato quitado"); await onCambio(); } catch (e) { setErr(e.message || "Error"); }
    setBusy(false);
  };
  return (
    <Hoja onClose={onClose} z={88}>
      <div style={{ fontFamily: SF, fontSize: 20, color: C.char }}>Ratos para llamar</div>
      <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 2, lineHeight: 1.45 }}>Solo se ofrecen cuando pulsas «Ofrecerle ratos» en una conversación. Cuando un rato llega a su cupo, o su día ya ha pasado, deja de ofrecerse.</div>

      <div style={lbl}>Abrir un rato</div>
      <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input type="date" min={hoy} value={f.dia} onChange={(e) => setF({ ...f, dia: e.target.value })} style={{ ...inp, flex: "1 1 150px" }} />
          <div style={{ display: "flex", background: "#EFE9DD", borderRadius: 10, padding: 3, flex: "1 1 150px" }}>
            {[["manana", "Mañana"], ["tarde", "Tarde"]].map(([k, l]) => <button key={k} onClick={() => setF({ ...f, parte: k })} style={{ flex: 1, padding: "7px 10px", borderRadius: 8, border: "none", background: f.parte === k ? "#fff" : "transparent", color: f.parte === k ? C.char : C.mut, fontFamily: F, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>{l}</button>)}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontFamily: F, fontSize: 12.5, color: C.mut }}>
          <span>Horas (si quieres acotarlas):</span>
          <input type="time" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} style={{ ...inp, width: 110 }} />
          <span>a</span>
          <input type="time" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} style={{ ...inp, width: 110 }} />
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", fontFamily: F, fontSize: 12.5, color: C.mut }}>
          <span>Llamadas en este rato:</span>
          <input type="number" min={1} max={20} value={f.cupo} onChange={(e) => setF({ ...f, cupo: e.target.value })} style={{ ...inp, width: 70 }} />
          <button onClick={anadir} disabled={busy} style={{ ...btnP(!busy), marginLeft: "auto" }}>Abrir rato</button>
        </div>
        {err && <div style={{ fontFamily: F, fontSize: 12.5, color: "#B23A2C" }}>{err}</div>}
      </div>

      <div style={lbl}>Próximos ratos</div>
      {!proximos.length ? <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>No hay ningún rato abierto.</div> : proximos.map((r) => {
        const quien = convs.filter((v) => v.rato_id === r.id && v.estado === "llamada");
        return (
          <div key={r.id} style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "9px 12px", marginBottom: 6, display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: F, fontSize: 13.5, fontWeight: 700, color: C.char }}>{ratoTexto(r)}</div>
              <div style={{ fontFamily: F, fontSize: 12, color: libres.has(r.id) ? "#1E7A46" : C.mut }}>{quien.length} de {r.cupo} llamada{r.cupo === 1 ? "" : "s"}{libres.has(r.id) ? " · se ofrece" : " · ya no se ofrece"}{quien.length ? ` · ${quien.map((v) => porNombre[v.candidato_id] || "").join(", ")}` : ""}</div>
            </div>
            <button onClick={() => quitar(r, quien.length)} disabled={busy} style={{ background: "none", border: "none", color: "#B23A2C", fontFamily: F, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>Quitar</button>
          </div>
        );
      })}
    </Hoja>
  );
}

// ---------- Huecos de entrevista ----------
// Van en su propia tabla, aparte de los ratos de llamada: así no pueden ofrecerse por error
// como rato para llamar. Cada uno abre los suyos y se ve de quién es cada hueco; a la candidata
// solo se le dice el día y la hora (decisión de dirección del 17-12-2026).
export function EntrevistasWa({ huecos, convs, rows, usuarioId, adminsPor, onClose, onCambio, flash }) {
  const [f, setF] = useState({ dia: "", desde: "10:00", hasta: "12:00", minutos: 30 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const hoy = hoyMadrid();
  const porNombre = Object.fromEntries(rows.map((r) => [r.id, r.nombre]));
  const proximos = (huecos || []).filter((h) => h.activo && h.dia >= hoy)
    .sort((a, b) => (a.dia + a.hora_desde).localeCompare(b.dia + b.hora_desde));
  const cogidoPor = {};
  for (const v of convs) if (v.entrevista_id && v.estado === "entrevista") cogidoPor[v.entrevista_id] = v.candidato_id;

  const cuantas = (() => {
    if (!f.desde || !f.hasta || f.hasta <= f.desde) return 0;
    const m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    return Math.floor((m(f.hasta) - m(f.desde)) / Math.max(5, Number(f.minutos) || 30));
  })();

  const abrir = async () => {
    setErr("");
    if (!f.dia || f.dia < hoy) { setErr("Elige un día de hoy en adelante"); return; }
    if (!cuantas) { setErr("En ese rato no cabe ninguna cita entera"); return; }
    setBusy(true);
    try {
      const r = await sb.rpc("seleccion_abrir_entrevistas", { p_dia: f.dia, p_desde: f.desde, p_hasta: f.hasta, p_minutos: Math.max(5, Number(f.minutos) || 30) });
      flash(`${r?.creados || cuantas} hueco${(r?.creados || cuantas) === 1 ? "" : "s"} abierto${(r?.creados || cuantas) === 1 ? "" : "s"}`);
      await onCambio();
    } catch (e) { setErr(e.message || "Error"); }
    setBusy(false);
  };
  const asignar = async (h, usuario) => {
    if (!usuario || usuario === h.creado_por) return;
    setBusy(true); setErr("");
    try { await sb.rpc("seleccion_hueco_asignar", { p_id: h.id, p_usuario: usuario }); flash(`Entrevista de las ${String(h.hora_desde).slice(0, 5)} para ${adminsPor?.[usuario] || "otra persona"}`); await onCambio(); }
    catch (e) { setErr(e.message || "Error"); }
    setBusy(false);
  };
  const quitar = async (h) => {
    if (!window.confirm("¿Quitar este hueco? Deja de ofrecerse.")) return;
    setBusy(true); setErr("");
    try { await sb.rpc("seleccion_cerrar_entrevista", { p_id: h.id }); flash("Hueco quitado"); await onCambio(); }
    catch (e) { setErr(e.message || "Error"); }
    setBusy(false);
  };

  const dia = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
  let diaAnterior = "";

  return (
    <Hoja onClose={onClose} z={88}>
      <div style={{ fontFamily: SF, fontSize: 20, color: C.char }}>Huecos de entrevista</div>
      <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 2, lineHeight: 1.45 }}>
        Cada uno abre los suyos y aquí se ven todos juntos. A la candidata solo se le dice el día y la hora, no con quién. Un hueco cogido deja de ofrecerse.
      </div>

      <div style={lbl}>Abrir mis huecos</div>
      <div style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
        <input type="date" min={hoy} value={f.dia} onChange={(e) => setF({ ...f, dia: e.target.value })} style={{ ...inp, width: "100%" }} />
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontFamily: F, fontSize: 12.5, color: C.mut }}>
          <span>De</span>
          <input type="time" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} style={{ ...inp, width: 110 }} />
          <span>a</span>
          <input type="time" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} style={{ ...inp, width: 110 }} />
          <span>, citas de</span>
          <input type="number" min={5} max={120} step={5} value={f.minutos} onChange={(e) => setF({ ...f, minutos: e.target.value })} style={{ ...inp, width: 70 }} />
          <span>min</span>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontFamily: F, fontSize: 12.5, color: cuantas ? "#1E7A46" : C.mutL }}>
            {cuantas ? `Salen ${cuantas} hueco${cuantas === 1 ? "" : "s"}` : "Ahí no cabe ninguna cita entera"}
          </span>
          <button onClick={abrir} disabled={busy || !cuantas} style={{ ...btnP(!busy && !!cuantas), marginLeft: "auto" }}>Abrir huecos</button>
        </div>
        {err && <div style={{ fontFamily: F, fontSize: 12.5, color: "#B23A2C" }}>{err}</div>}
      </div>

      <div style={lbl}>Próximas citas</div>
      {!proximos.length ? (
        <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>No hay ningún hueco abierto.</div>
      ) : proximos.map((h) => {
        const nuevoDia = h.dia !== diaAnterior;
        diaAnterior = h.dia;
        const quien = cogidoPor[h.id];
        const mio = h.creado_por && usuarioId && h.creado_por === usuarioId;
        const deQuien = mio ? "tuyo" : (adminsPor?.[h.creado_por] || "de otra persona");
        return (
          <div key={h.id}>
            {nuevoDia && <div style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: C.mutL, textTransform: "capitalize", margin: "10px 0 5px" }}>{dia(h.dia)}</div>}
            <div style={{ background: "#fff", border: `1px solid ${quien ? C.gold : C.brdL}`, borderRadius: 12, padding: "9px 12px", marginBottom: 6, display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: F, fontSize: 13.5, fontWeight: 700, color: C.char }}>
                  {String(h.hora_desde).slice(0, 5)} a {String(h.hora_hasta).slice(0, 5)}
                </div>
                <div style={{ fontFamily: F, fontSize: 12, color: quien ? "#8a6a1e" : "#1E7A46" }}>
                  {quien ? `Cogido por ${porNombre[quien] || "una candidata"}` : "Libre"}{mio ? " · tuyo" : ""}
                </div>
              </div>
              <select value={h.creado_por || ""} onChange={(e) => asignar(h, e.target.value)} disabled={busy}
                title="Quién hace esta entrevista"
                style={{ border: `1px solid ${C.brdL}`, borderRadius: 8, padding: "5px 7px", fontFamily: F, fontSize: 12, color: C.char, background: "#fff", maxWidth: 130 }}>
                {!h.creado_por && <option value="">Sin asignar</option>}
                {Object.entries(adminsPor || {}).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
              </select>
              {!quien && <button onClick={() => quitar(h)} disabled={busy} style={{ background: "none", border: "none", color: "#B23A2C", fontFamily: F, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>Quitar</button>}
            </div>
          </div>
        );
      })}
    </Hoja>
  );
}

// ---------- Preguntas del cuestionario ----------
export function PreguntasWa({ preguntas, usuarioId, onClose, onCambio, flash }) {
  const [ed, setEd] = useState(() => preguntas.slice().sort((a, b) => a.orden - b.orden).map((p) => ({ ...p, opciones: (p.opciones || []).map((o) => ({ ...o })) })));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (i, cambio) => setEd((l) => l.map((p, k) => (k === i ? { ...p, ...cambio } : p)));
  const setOp = (i, j, cambio) => setEd((l) => l.map((p, k) => (k === i ? { ...p, opciones: p.opciones.map((o, m) => (m === j ? { ...o, ...cambio } : o)) } : p)));
  const aviso = (p) => {
    const ops = p.opciones || [];
    const largo = ops.some((o) => (o.boton || o.texto || "").length > 20);
    if (ops.length <= 3 && !largo) return "Se manda con botones: un toque.";
    return `Se manda como lista (WhatsApp solo admite botones con hasta 3 respuestas de 20 letras): pulsa «Elegir respuesta» y elige. Etiquetas de hasta 24 letras.`;
  };
  const guardar = async () => {
    setErr("");
    for (const p of ed) {
      if (!String(p.texto || "").trim()) { setErr("Hay una pregunta sin texto"); return; }
      const ops = (p.opciones || []).filter((o) => String(o.texto || "").trim());
      if (ops.length < 2) { setErr(`«${p.texto.slice(0, 40)}…» necesita al menos dos respuestas`); return; }
      if (ops.length > 10) { setErr("Máximo 10 respuestas por pregunta"); return; }
      if (ops.some((o) => (o.boton || o.texto).trim().length > 24)) { setErr("Alguna etiqueta del botón pasa de 24 letras: acórtala"); return; }
      if (new Set(ops.map((o) => (o.boton || o.texto).trim())).size !== ops.length) { setErr("Dos respuestas de la misma pregunta tienen la misma etiqueta"); return; }
    }
    setBusy(true);
    try {
      for (let i = 0; i < ed.length; i++) {
        const p = ed[i];
        const datos = { orden: i + 1, texto: p.texto.trim(), criterio: p.criterio || null, activa: p.activa !== false, opciones: p.opciones.filter((o) => String(o.texto || "").trim()).map((o) => ({ texto: o.texto.trim(), boton: (o.boton || o.texto).trim(), ...(o.detalle?.trim() ? { detalle: o.detalle.trim() } : {}) })), actualizado_en: new Date().toISOString(), actualizado_por: usuarioId || null };
        if (p.id) await sb.update("seleccion_preguntas", `id=eq.${p.id}`, datos);
        else await sb.insert("seleccion_preguntas", datos);
      }
      flash("Preguntas guardadas"); await onCambio(); onClose();
    } catch (e) { setErr(e.message || "Error"); }
    setBusy(false);
  };
  const mover = (i, d) => setEd((l) => { const n = l.slice(); const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });
  return (
    <Hoja onClose={onClose} z={88}>
      <div style={{ fontFamily: SF, fontSize: 20, color: C.char }}>Preguntas por WhatsApp</div>
      <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 2, lineHeight: 1.45 }}>Se mandan una detrás de otra cuando la candidata pulsa «Me interesa». No necesitan aprobación de Meta. Los cambios valen para las siguientes preguntas que se manden; a quien esté a medias le llega la versión nueva de las que le faltan. Ninguna respuesta descarta ni mueve a nadie.</div>
      {ed.map((p, i) => (
        <div key={p.id || `n${i}`} style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: 12, marginTop: 10, opacity: p.activa === false ? 0.6 : 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: C.mut, flex: 1 }}>Pregunta {i + 1}</span>
            <button onClick={() => mover(i, -1)} style={{ ...btnS, padding: "3px 8px", fontSize: 12 }}>↑</button>
            <button onClick={() => mover(i, 1)} style={{ ...btnS, padding: "3px 8px", fontSize: 12 }}>↓</button>
            <label style={{ fontFamily: F, fontSize: 12, color: C.mut, display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={p.activa !== false} onChange={(e) => set(i, { activa: e.target.checked })} />Se pregunta</label>
          </div>
          <textarea value={p.texto} onChange={(e) => set(i, { texto: e.target.value })} rows={2} style={{ ...inp, width: "100%", marginTop: 6, resize: "vertical" }} />
          <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6, fontFamily: F, fontSize: 12, color: C.mut }}>
            <span>Rellena el criterio:</span>
            <select value={p.criterio || ""} onChange={(e) => set(i, { criterio: e.target.value || null })} style={{ ...inp, padding: "5px 8px", fontSize: 12.5 }}>
              <option value="">Ninguno</option>
              {Object.entries(CRIT_CORTO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <div style={{ fontFamily: F, fontSize: 11.5, color: C.mutL, margin: "8px 0 4px" }}>Respuestas · texto que se guarda / lo que pone el botón</div>
          {p.opciones.map((o, j) => (
            <div key={j} style={{ display: "flex", gap: 6, marginBottom: 5 }}>
              <input value={o.texto} onChange={(e) => setOp(i, j, { texto: e.target.value })} placeholder="Respuesta" style={{ ...inp, flex: 2, minWidth: 0, fontSize: 12.5 }} />
              <input value={o.boton || ""} onChange={(e) => setOp(i, j, { boton: e.target.value })} placeholder="Botón" maxLength={24} style={{ ...inp, flex: 1, minWidth: 0, fontSize: 12.5, borderColor: (o.boton || o.texto || "").length > 20 ? "#E0B94A" : C.brd }} />
              <button onClick={() => set(i, { opciones: p.opciones.filter((_, m) => m !== j) })} style={{ background: "none", border: "none", color: "#B23A2C", cursor: "pointer", fontSize: 15 }} title="Quitar respuesta">×</button>
            </div>
          ))}
          {p.opciones.length < 10 && <button onClick={() => set(i, { opciones: [...p.opciones, { texto: "", boton: "" }] })} style={{ background: "none", border: "none", color: C.blu, fontFamily: F, fontSize: 12.5, fontWeight: 700, cursor: "pointer", padding: 0 }}>+ Añadir respuesta</button>}
          <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 6 }}>{aviso(p)}</div>
        </div>
      ))}
      <button onClick={() => setEd((l) => [...l, { texto: "", criterio: null, activa: true, opciones: [{ texto: "", boton: "" }, { texto: "", boton: "" }] }])} style={{ ...btnS, width: "100%", marginTop: 10 }}>+ Añadir pregunta</button>
      {err && <div style={{ fontFamily: F, fontSize: 13, color: "#B23A2C", marginTop: 10 }}>{err}</div>}
      <button onClick={guardar} disabled={busy} style={{ ...btnP(!busy), width: "100%", marginTop: 10 }}>{busy ? "Guardando…" : "Guardar preguntas"}</button>
    </Hoja>
  );
}
