import { useState, useEffect, useRef } from "react";
import { F, SF, C, SHADOW } from "../../lib/styles.js";
import { IcoCheck, IcoRight, IcoLeft, IcoCalendar, IcoSun, IcoReceipt, IcoSwap, IcoBars, IcoUsers } from "../../lib/icons.jsx";
import { sb } from "../../lib/supabase.js"; // BOLSA
import { BOLSA_ACTIVA } from "../../lib/bolsa.js"; // BOLSA
import { TURNOS, horasTurno, ymd } from "../../lib/turnos.js";
import { CerrarTurnoView } from "./CerrarTurnoView.jsx";
import { MiHorarioView } from "./MiHorarioView.jsx";
import { MisVacacionesView } from "./MisVacacionesView.jsx";
import { MiCuentaView } from "./MiCuentaView.jsx";
import { CambioTurnoView } from "./CambioTurnoView.jsx";
import { RevisarTurnoView } from "./RevisarTurnoView.jsx";
import { MiSeguimientoView } from "./MiSeguimientoView.jsx";
import { MisAvisosView } from "./MisAvisosView.jsx";
import { CubrirTurnosView } from "./CubrirTurnosView.jsx"; // BOLSA
import { RecepcionView, AnadirProductoView, SinCodigo } from "./RecepcionView.jsx"; // RECEPCION
import { EscanearProductoView, ComprobarMarcadoView, CorregirMarcadosView } from "./ProductoTiendaView.jsx"; // #35 · #72
import { CajaView } from "./CajaView.jsx"; // CAJA (caída de Epos)
import { MisFichajesView } from "./MisFichajesView.jsx"; // FICHAJES
import { MisDocumentosView } from "./MisDocumentosView.jsx"; // DOCUMENTOS
import { HacerPedidoView } from "./HacerPedidoView.jsx"; // #143
import { TareasApoyoView, pendienteApoyo } from "./TareasApoyoView.jsx"; // #199
import { HorasExtraView } from "../horasextra/HorasExtraView.jsx"; // #39
import { WorkerView } from "../WorkerView.jsx";
import { IR_CORREO } from "../../lib/enlaceAviso.js";
import { NovedadesEquipo } from "../../components/Novedades.jsx"; // NOVEDADES
import { TarjetaFormacion, FormacionView } from "../eventual/Formacion.jsx"; // #101 formación en vídeo
import { resumenFormacion } from "../../lib/formacion.js"; // #101
import { AcogidaHoy } from "../../components/AcogidaHoy.jsx"; // #242
import { ReportarProductoPantalla } from "../../components/CaducidadesReporte.jsx"; // #273
import { RosconesTienda, ROSCONES_HASTA } from "../roscones/RosconesTienda.jsx"; // ROSCONES

// Inicio de la plantilla (solicitud #10): «Mi turno», «Pendiente», novedades, «En la tienda» (diario) y «Lo tuyo» (de vez en cuando).
// Iconos en un solo tono tostado; el rojo solo para los números de «Pendiente» y la etiqueta «Nuevo».
const TOSTADO = "#8A7A54";
const Ico = ({ children, size = 20, color = TOSTADO }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, display: "block" }}>{children}</svg>;
const IcoCaja = (p) => <Ico {...p}><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3" /><path d="M12 12l8-4.5" /><path d="M12 12v9" /><path d="M12 12L4 7.5" /></Ico>;
const IcoFactura = (p) => <Ico {...p}><path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-3-2-2 2-2-2-2 2-2-2-3 2" /><path d="M9 8h6" /><path d="M9 12h6" /></Ico>;
const IcoLista = (p) => <Ico {...p}><path d="M9 6h11" /><path d="M9 12h11" /><path d="M9 18h11" /><path d="M4 6l1 1 2-2" /><path d="M4 12l1 1 2-2" /><path d="M4 18l1 1 2-2" /></Ico>;
const IcoEscaner = (p) => <Ico {...p}><path d="M4 7V5a1 1 0 0 1 1-1h2" /><path d="M17 4h2a1 1 0 0 1 1 1v2" /><path d="M20 17v2a1 1 0 0 1-1 1h-2" /><path d="M7 20H5a1 1 0 0 1-1-1v-2" /><path d="M8 8v8" /><path d="M11 8v8" /><path d="M14 8v8" /><path d="M17 8v8" /></Ico>;
const IcoSinCodigo = (p) => <Ico {...p}><path d="M5 6v12" /><path d="M8 6v7" /><path d="M11 6v4" /><path d="M14 6v2" /><path d="M19 6v5" /><path d="M14 15l5 5" /><path d="M19 15l-5 5" /></Ico>;
const IcoEtiqueta = (p) => <Ico {...p}><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9" /><circle cx="7.5" cy="7.5" r="1.5" /></Ico>;
const IcoDoc = (p) => <Ico {...p}><path d="M14 3v4a1 1 0 0 0 1 1h4" /><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2" /><path d="M9 13h6" /><path d="M9 17h6" /></Ico>;

const IcoPedido = (p) => <Ico {...p}><path d="M6 4h12l1 4H5l1-4" /><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8" /><path d="M10 12h4" /></Ico>; // #143
const PEDIDO = { id: "pedido", label: "Hacer pedido", Ico: IcoPedido }; // #143 (solo con permiso)

const IcoCarrito = (p) => <Ico {...p}><circle cx="9" cy="20" r="1.4" /><circle cx="17" cy="20" r="1.4" /><path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2" /></Ico>; // #220
const IcoFormacion = (p) => <Ico {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M10 9.5v5l4.5-2.5-4.5-2.5" /></Ico>;

// #35: bloque «Producto» con su circulito de pendientes (como el de las notificaciones de una app)
const PRODUCTO = [
  { id: "recepcion", label: "Recepcionar pedido", Ico: IcoCaja },
  { id: "escanear", label: "Escanear producto", Ico: IcoEscaner },
  { id: "sincodigo", label: "Productos sin código", Ico: IcoSinCodigo },
  { id: "marcado", label: "Comprobar precio marcado", Ico: IcoEtiqueta }, // #72
];
const IcoRoscon = (p) => <Ico {...p}><ellipse cx="12" cy="12" rx="9" ry="6" /><ellipse cx="12" cy="12" rx="3.2" ry="1.8" /><path d="M7 9.5l1 .8M11 7.4l.4 1M16 8.6l-.8.9M17.6 13l-1-.3M8 14.8l.9-.6" /></Ico>; // ROSCONES
const IcoCaducado = (p) => <Ico {...p}><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5" /><path d="M9 2h6" /></Ico>; // #273
const EN_TIENDA = [
  ...(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" }) <= ROSCONES_HASTA ? [{ id: "roscones", label: "Roscones de Reyes", Ico: IcoRoscon }] : []), // ROSCONES: solo en la campaña
  { id: "facturas", label: "Facturas", Ico: IcoFactura },
  { id: "revisar", label: "Turno anterior", Ico: IcoLista },
  { id: "reportar", label: "Reportar caducidad", Ico: IcoCaducado }, // #273: revisión de caducidades del día + reportar (antes tarjeta en el inicio)
];
const LO_TUYO = [
  { id: "horarios", label: "Horarios y fichajes", Ico: (p) => <IcoCalendar size={20} color={TOSTADO} sw={1.9} {...p} /> },
  { id: "vacaciones", label: "Vacaciones", Ico: (p) => <IcoSun size={20} color={TOSTADO} sw={1.9} {...p} /> },
  { id: "cambio", label: "Cambiar turno", Ico: (p) => <IcoSwap size={20} color={TOSTADO} sw={1.9} {...p} /> },
  { id: "horasextra", label: "Horas extra", sub: "Apuntar las que te han pedido", Ico: (p) => <IcoCalendar size={20} color={TOSTADO} sw={1.9} {...p} /> }, // #39
  ...(BOLSA_ACTIVA ? [{ id: "cubrir", label: "Turnos para cubrir", Ico: (p) => <IcoUsers size={20} color={TOSTADO} sw={1.9} {...p} /> }] : []), // BOLSA
  { id: "documentos", label: "Mis documentos", Ico: IcoDoc },
  { id: "seguimiento", label: "Mi seguimiento", sub: "Avisos, plus y faltas", Ico: (p) => <IcoBars size={20} color={TOSTADO} sw={1.9} {...p} /> },
  { id: "formacion", label: "Formación", Ico: IcoFormacion }, // #101 (el subtítulo depende de los vídeos que le faltan)
  { id: "caja", label: "Caja", sub: "Cobrar mientras Epos no funciona", Ico: IcoCarrito, gris: true }, // #220: al final y en gris (solo se usa si cae Epos o internet)
];
const GRIS_CAJA = "#757575"; // #220: fondo gris medio con texto blanco
const TITULOS = { roscones: "Roscones de Reyes", pedido: "Hacer pedido", caja: "Caja", anadir: "Añadir producto", escanear: "Escanear producto", sincodigo: "Productos sin código", marcado: "Comprobar precio marcado", corregir: "Corregir productos marcados", documentos: "Mis documentos", horarios: "Horarios y fichajes", recepcion: "Recepcionar pedido", cerrar: "Mi turno", cubrir: "Turnos para cubrir", revisar: "Turno anterior", reportar: "Reportar caducidad", seguimiento: "Mi seguimiento", formacion: "Formación", cambio: "Cambiar turno", horasextra: "Horas extra", apoyo: "Tareas que te han dejado", vacaciones: "Mis vacaciones", facturas: "Facturas", cuenta: "Mi cuenta" };

// A dónde lleva cada destino de la campana o del correo (?ir=…) en la organización nueva: [pantalla, pestaña]
const DESTINOS = {
  avisos: ["seguimiento", "avisos"], seguimiento: ["seguimiento", null], turno: ["cerrar"], // #273: aviso «Producto a punto de caducar» → Mi turno
  fichajes: ["horarios", "fichajes"], horario: ["horarios", "horarios"],
  roscones: ["roscones"], vacaciones: ["vacaciones"], cambio: ["cambio"], horasextra: ["horasextra"], recepcion: ["recepcion"], tareas_apoyo: ["apoyo"], documentos: ["documentos"], cuenta: ["cuenta"], formacion: ["formacion"],
  ...(BOLSA_ACTIVA ? { cubrir: ["cubrir"] } : {}),
};
// Enlace de un correo de aviso (?ir=vacaciones): abre esa pantalla. Se guarda hasta que la trabajadora sale de ella,
// por si la app se monta dos veces mientras carga.
let irInicial = DESTINOS[IR_CORREO] ? IR_CORREO : null;

const horasQuedan = (iso) => Math.max(1, Math.ceil((new Date(iso).getTime() - Date.now()) / 3600000));

export function WorkerApp({ user, facturas, proveedores, onReload }) {
  const [screen, setScreen] = useState(() => (irInicial ? DESTINOS[irInicial][0] : "home"));
  const [pestana, setPestana] = useState(() => (irInicial ? DESTINOS[irInicial][1] : null)); // pestaña de «Horarios y fichajes» o «Mi seguimiento»
  useEffect(() => { if (irInicial && screen !== DESTINOS[irInicial][0]) irInicial = null; }, [screen]);
  // #258: si la verificación del turno anterior está a medias y sin enviar, se pregunta antes de salir
  const salidaRef = useRef(null);
  const conAviso = (fn) => { if (salidaRef.current && salidaRef.current(fn)) return; fn(); };
  const ir = (destino, ref) => conAviso(() => irSin(destino, ref));
  const irSin = (destino, ref) => { const d = DESTINOS[destino]; if (!d) return; setPestana(d[1] || null); setVideoAbrir(destino === "formacion" ? ref || null : null); setDiaHorario(destino === "horario" && ref ? { fecha: ref, t: Date.now() } : null); setScreen(d[0]); };
  const abrir = (id) => conAviso(() => { setPestana(null); setScreen(id); });

  const [porCubrir, setPorCubrir] = useState(0); // BOLSA
  const [porRecepcionar, setPorRecepcionar] = useState({ n: 0, listos: 0 }); // RECEPCION
  const [puedePedir, setPuedePedir] = useState(false); // #143
  const [sinCodigoN, setSinCodigoN] = useState(0); // #35: altas sin código por escanear
  const [revisionesN, setRevisionesN] = useState(0); // #284: preguntas del agente sobre pedidos ya recepcionados
  const [marcadoN, setMarcadoN] = useState(0); // #72: productos que dirección manda comprobar
  const [codigoNuevo, setCodigoNuevo] = useState(""); // #35: código escaneado que no existe → «Añadir producto»
  const [avisos, setAvisos] = useState([]); // avisos de incidencia por responder (sin alegación y con plazo abierto)
  const [dudosos, setDudosos] = useState([]); // FICHAJES: fichajes dudosos de los últimos 14 días
  const [turnoHoy, setTurnoHoy] = useState(null);
  const [videos, setVideos] = useState(null); // #101 formacion_mis_videos()
  const [docsNuevos, setDocsNuevos] = useState(0); // #185 documentos sin abrir en «Mis documentos»
  const [videoAbrir, setVideoAbrir] = useState(null);
  const [diaHorario, setDiaHorario] = useState(null); // #198: día que abre «Mi horario» desde la campana
  const [tareasApoyo, setTareasApoyo] = useState([]); // #199: tareas que le ha dejado la principal
  const cargarVideos = () => { sb.rpc("formacion_mis_videos").then(setVideos).catch(() => {}); };
  const [mesFichajes, setMesFichajes] = useState(null); // FICHAJES: mes que abre «Fichajes» desde «Pendiente»
  useEffect(() => { if (screen === "home") setMesFichajes(null); }, [screen]);

  useEffect(() => {
    const h = (e) => ir(e.detail && e.detail.destino, e.detail && e.detail.ref);
    window.addEventListener("recao-nav", h);
    return () => window.removeEventListener("recao-nav", h);
  }, []);

  // Lo pendiente del inicio: se recarga cada vez que vuelve al inicio
  useEffect(() => {
    if (screen !== "home") return;
    if (BOLSA_ACTIVA) sb.rpc("bolsa_disponibles").then(r => setPorCubrir((r || []).filter(x => x.destino === "plantilla" && !x.rechazado).length)).catch(() => {}); // BOLSA
    sb.fn("recepcion", { accion: "inicio" }).then(r => { const p = r.pendientes || []; setPorRecepcionar({ n: p.length, listos: p.filter(x => x.estado === "por_revisar" && x.via === "email").length }); }).catch(() => {}); // RECEPCION
    sb.rpc("puede_pedir").then(r => setPuedePedir(r === true)).catch(() => {}); // #143
    sb.fn("recepcion", { accion: "sin_codigo" }).then(r => setSinCodigoN((r.productos || []).length)).catch(() => {}); // #35
    sb.rpc("recepcion_revision_contar").then(n => setRevisionesN(Number(n) || 0)).catch(() => {}); // #284
    sb.fn("producto-tienda", { accion: "marcado_lista" }).then(r => setMarcadoN((r.productos || []).length)).catch(() => {}); // #72
    sb.fn("disciplina", { action: "mis_avisos" }).then(r => setAvisos((r.avisos || []).filter(a => a.estado === "emitido" && !a.alegacion_en && a.plazo_alegacion && new Date(a.plazo_alegacion) > new Date()))).catch(() => {});
    cargarVideos(); // #101
    sb.rpc("mis_documentos_sin_abrir").then(r => setDocsNuevos(Number(r) || 0)).catch(() => {}); // #185
    sb.rpc("mis_tareas_apoyo").then(r => setTareasApoyo(Array.isArray(r) ? r : [])).catch(() => {}); // #199
    sb.rpc("mis_fichajes_dudosos").then(r => setDudosos(Array.isArray(r) ? r : [])).catch(() => {}); // FICHAJES
    sb.select("horarios", `select=turno&usuario_id=eq.${user.id}&fecha=eq.${ymd(new Date())}`).then(r => setTurnoHoy((r && r[0] && r[0].turno) || null)).catch(() => {});
  }, [screen, user.id]);

  if (screen === "home") {
    const hoy = new Date().toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
    const def = turnoHoy && TURNOS[turnoHoy];
    const horas = def && def.tipo !== "libre" ? horasTurno(turnoHoy, ymd(new Date())) : "";
    const subturno = horas ? `${turnoHoy} · ${horas.replace("-", " – ")}` : "Tus tareas de hoy y cerrar el turno";
    const plazo = avisos.length ? avisos.map(a => a.plazo_alegacion).sort()[0] : null;
    const pApoyo = pendienteApoyo(tareasApoyo); // #199
    const pendiente = [
      pApoyo && { id: "apoyo", n: pApoyo.n, texto: pApoyo.texto, sub: pApoyo.sub, urgente: true, onClick: () => abrir("apoyo") },
      avisos.length && { id: "avisos", n: avisos.length, texto: avisos.length > 1 ? "Avisos por responder" : "Aviso por responder", sub: `Quedan ${horasQuedan(plazo)} h`, urgente: true, onClick: () => ir("avisos") },
      porRecepcionar.n && { id: "recepcion", n: porRecepcionar.n, texto: `${porRecepcionar.n > 1 ? "Pedidos" : "Pedido"} por recepcionar${porRecepcionar.listos ? ` · ${porRecepcionar.listos} ya ${porRecepcionar.listos > 1 ? "tienen" : "tiene"} su factura` : ""}`, onClick: () => abrir("recepcion") }, // RECEPCION
      revisionesN > 0 && { id: "recepcion-revisiones", n: revisionesN, texto: `${revisionesN > 1 ? "Preguntas" : "Una pregunta"} sobre ${revisionesN > 1 ? "pedidos" : "un pedido"} que recepcionaste`, onClick: () => abrir("recepcion") }, // #284
      BOLSA_ACTIVA && porCubrir && { id: "cubrir", n: porCubrir, texto: `${porCubrir > 1 ? "Turnos" : "Turno"} por cubrir en tus días libres`, onClick: () => abrir("cubrir") }, // BOLSA
      dudosos.length && { id: "fichajes", n: dudosos.length, texto: `${dudosos.length > 1 ? "Fichajes" : "Fichaje"} que revisar`, onClick: () => { setMesFichajes(dudosos[0].fecha.slice(0, 7)); ir("fichajes"); } }, // FICHAJES (#4)
    ].filter(Boolean);
    const seccion = { fontFamily: F, fontSize: 11, color: C.mutL, textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 600, margin: "18px 2px 8px" };
    const caja = { background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 16, overflow: "hidden" };
    return (
      <div style={{ padding: "18px 16px 28px", maxWidth: 540, margin: "0 auto" }}>
        <div style={{ fontFamily: F, fontSize: 11, color: C.mutL, textTransform: "uppercase", letterSpacing: "0.1em", fontWeight: 600, marginBottom: 14 }}>{hoy}</div>

        <button onClick={() => abrir("cerrar")} style={{ width: "100%", boxSizing: "border-box", cursor: "pointer", background: C.gold, border: "none", borderRadius: 20, padding: 18, display: "flex", alignItems: "center", gap: 15, boxShadow: SHADOW.hero, textAlign: "left" }}>
          <span style={{ width: 46, height: 46, borderRadius: 14, background: C.goldDark, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><IcoCheck size={24} color={C.gold} sw={2.2} /></span>
          <span style={{ flex: 1 }}>
            <span style={{ display: "block", fontFamily: SF, fontSize: 21, color: C.goldDark }}>Mi turno</span>
            <span style={{ display: "block", fontFamily: F, fontSize: 12.5, color: C.goldSub, marginTop: 2 }}>{subturno}</span>
          </span>
          <IcoRight size={20} color={C.goldSub} sw={2.4} />
        </button>

        <AcogidaHoy />{/* #242: solo si hoy lleva a una trabajadora nueva en formación */}

        {pendiente.length > 0 && (
          <div style={{ ...caja, marginTop: 12 }}>
            <div style={{ fontFamily: F, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700, color: C.red, padding: "11px 16px 4px" }}>Pendiente</div>
            {pendiente.map((p, i) => (
              <button key={p.id} type="button" onClick={p.onClick} style={{ width: "100%", boxSizing: "border-box", display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", border: "none", borderTop: i ? `1px solid ${C.brdL}` : "none", background: p.urgente ? "#FBEDE9" : "#fff", cursor: "pointer", textAlign: "left" }}>
                <span style={{ minWidth: 24, height: 24, padding: "0 7px", boxSizing: "border-box", borderRadius: 999, background: C.red, color: "#fff", fontFamily: F, fontSize: 12.5, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{p.n}</span>
                <span style={{ flex: 1, fontFamily: F, fontSize: 14, color: C.char, lineHeight: 1.35 }}>{p.texto}{p.sub && <span style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: "#A3362B" }}>{p.sub}</span>}</span>
                <IcoRight size={17} color={p.urgente ? "#A3362B" : C.mutL} sw={2.4} />
              </button>
            ))}
          </div>
        )}

        <NovedadesEquipo compacta estilo={{ marginTop: 12 }} />

        {/* #101: tarjeta negra solo si le faltan vídeos por ver; si está al día, Formación queda solo en «Lo tuyo» */}
        {videos && resumenFormacion(videos).pendientes > 0 && <TarjetaFormacion videos={videos} onAbrir={() => abrir("formacion")} />}

        <div style={seccion}>Producto</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {(puedePedir ? [...PRODUCTO, PEDIDO] : PRODUCTO).map(t => {
            const n = t.id === "recepcion" ? porRecepcionar.n + revisionesN : t.id === "sincodigo" ? sinCodigoN : t.id === "marcado" ? marcadoN : 0;
            return (
              <button key={t.id} type="button" onClick={() => abrir(t.id)} aria-label={n ? `${t.label}: ${n} pendiente${n > 1 ? "s" : ""}` : t.label} style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 7, minHeight: 92, padding: "12px 6px", background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 15, cursor: "pointer", textAlign: "center", boxShadow: SHADOW.card }}>
                <span style={{ position: "relative", display: "inline-flex" }}>
                  <t.Ico size={26} />
                  {n > 0 && <span aria-hidden="true" style={{ position: "absolute", top: -8, right: -12, minWidth: 20, height: 20, padding: "0 5px", boxSizing: "border-box", borderRadius: 999, background: C.red, color: "#fff", border: "2px solid #fff", fontFamily: F, fontSize: 11, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{n > 99 ? "99+" : n}</span>}
                </span>
                <span style={{ fontFamily: F, fontSize: 13, fontWeight: 600, color: C.char, lineHeight: 1.2 }}>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div style={seccion}>En la tienda</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {EN_TIENDA.map(t => (
            <button key={t.id} type="button" onClick={() => abrir(t.id)} style={{ display: "flex", alignItems: "center", gap: 11, minHeight: 58, padding: "12px 14px", background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 15, cursor: "pointer", textAlign: "left", boxShadow: SHADOW.card }}>
              <t.Ico />
              <span style={{ fontFamily: F, fontSize: 14, fontWeight: 600, color: C.char, lineHeight: 1.25 }}>{t.label}</span>
            </button>
          ))}
        </div>

        <div style={seccion}>Lo tuyo</div>
        <div style={caja}>
          {LO_TUYO.map((t, i) => (
            <button key={t.id} type="button" onClick={() => abrir(t.id)} style={{ width: "100%", boxSizing: "border-box", display: "flex", alignItems: "center", gap: 12, minHeight: 50, padding: "11px 16px", border: "none", borderTop: i ? `1px solid ${t.gris ? GRIS_CAJA : C.brdL}` : "none", background: t.gris ? GRIS_CAJA : "#fff", cursor: "pointer", textAlign: "left" }}>
              {t.gris ? <t.Ico color="#fff" /> : <t.Ico />}
              <span style={{ flex: 1, fontFamily: F, fontSize: 14.5, color: t.gris ? "#fff" : C.char }}>{t.label}{t.sub && <span style={{ display: "block", fontSize: 11.5, color: t.gris ? "#EDEDED" : C.mutL, marginTop: 1 }}>{t.sub}</span>}
                {t.id === "formacion" && videos && (() => { const r = resumenFormacion(videos); return r.pendientes > 0
                  ? <span style={{ display: "block", fontSize: 11.5, fontWeight: 700, color: C.red, marginTop: 1 }}>{r.pendientes === 1 ? "1 vídeo nuevo" : `${r.pendientes} vídeos nuevos`}</span>
                  : <span style={{ display: "block", fontSize: 11.5, color: C.mutL, marginTop: 1 }}>{r.total ? `Al día · ${r.completos} de ${r.total}` : "Todavía no hay vídeos"}</span>; })()}
                {t.id === "documentos" && docsNuevos > 0 && <span style={{ display: "block", fontSize: 11.5, fontWeight: 700, color: C.red, marginTop: 1 }}>{docsNuevos === 1 ? "1 documento nuevo" : `${docsNuevos} documentos nuevos`}</span>}
              </span>
              {t.id === "formacion" && videos && resumenFormacion(videos).pendientes > 0 && <span style={{ minWidth: 22, height: 22, padding: "0 6px", boxSizing: "border-box", borderRadius: 999, background: C.red, color: "#fff", fontFamily: F, fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{resumenFormacion(videos).pendientes}</span>}
              {t.id === "documentos" && docsNuevos > 0 && <span style={{ minWidth: 22, height: 22, padding: "0 6px", boxSizing: "border-box", borderRadius: 999, background: C.red, color: "#fff", fontFamily: F, fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{docsNuevos > 99 ? "99+" : docsNuevos}</span>}
              <IcoRight size={17} color={t.gris ? "#fff" : C.mutL} sw={2.4} />
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 16px", borderBottom: `1px solid ${C.brdL}`, position: "sticky", top: 52, background: C.cream, zIndex: 8 }}>
        <button onClick={() => conAviso(() => setScreen("home"))} aria-label="Volver al inicio" style={{ border: `1.5px solid ${C.brd}`, background: "#fff", borderRadius: 10, width: 36, height: 36, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}><IcoLeft size={18} color={C.char} sw={2.4} /></button>
        <div style={{ fontFamily: SF, fontSize: 18, color: C.char }}>{TITULOS[screen]}</div>
      </div>
      {screen === "roscones" && <RosconesTienda />}
      {screen === "caja" && <CajaView />}
      {screen === "pedido" && <HacerPedidoView />}
      {screen === "recepcion" && <RecepcionView />}
      {screen === "anadir" && <AnadirProductoView codigoInicial={codigoNuevo} onFin={() => { setCodigoNuevo(""); setScreen("home"); }} />}
      {screen === "escanear" && <EscanearProductoView onAnadir={(c) => { setCodigoNuevo(c || ""); setScreen("anadir"); }} onFin={() => setScreen("home")} />}
      {screen === "sincodigo" && <SinCodigo onTerminar={() => setScreen("home")} onCorregir={() => setScreen("corregir")} />}
      {screen === "corregir" && <CorregirMarcadosView onTerminar={() => setScreen("sincodigo")} />}
      {screen === "marcado" && <ComprobarMarcadoView onTerminar={() => setScreen("home")} />}
      {screen === "horarios" && <HorariosYFichajes key={diaHorario ? diaHorario.t : "h"} user={user} pestana={pestana} mesFichajes={mesFichajes} dia={diaHorario && diaHorario.fecha} />}
      {screen === "documentos" && <MisDocumentosView />}
      {screen === "cerrar" && <CerrarTurnoView user={user} />}
      {screen === "apoyo" && <TareasApoyoView onTerminar={() => setScreen("home")} />}
      {screen === "cubrir" && <CubrirTurnosView user={user} />}
      {screen === "reportar" && <ReportarProductoPantalla onAbrirTurno={() => abrir("cerrar")} />}
      {screen === "revisar" && <RevisarTurnoView user={user} salidaRef={salidaRef} />}
      {screen === "seguimiento" && <Seguimiento user={user} pestana={pestana} />}
      {screen === "cambio" && <CambioTurnoView user={user} />}
      {screen === "horasextra" && <HorasExtraView user={user} />}
      {screen === "vacaciones" && <MisVacacionesView user={user} />}
      {screen === "facturas" && <WorkerView facturas={facturas} proveedores={proveedores} onReload={onReload} user={user} />}
      {screen === "cuenta" && <MiCuentaView />}
      {screen === "formacion" && <FormacionView bloques videos={videos} abrirId={videoAbrir} onCambio={cargarVideos} onVolver={() => { setVideoAbrir(null); setScreen("home"); }} />}
    </div>
  );
}

// Pestañas oscuras como las de la bolsa
function Pestanas({ valor, onChange, opciones }) {
  return (
    <div style={{ padding: "14px 16px 0", maxWidth: 540, margin: "0 auto" }}>
      <div role="tablist" style={{ display: "flex", gap: 4, background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 14, padding: 4 }}>
        {opciones.map(o => { const on = valor === o.id; return (
          <button key={o.id} role="tab" aria-selected={on} type="button" onClick={() => onChange(o.id)} style={{ flex: 1, minHeight: 42, border: "none", borderRadius: 11, cursor: "pointer", background: on ? C.char : "transparent", color: on ? C.gold : C.mut, fontFamily: F, fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
            {o.label}{o.n > 0 && <span style={{ background: C.red, color: "#fff", borderRadius: 999, padding: "0 7px", fontSize: 11.5, lineHeight: "18px" }}>{o.n}</span>}
          </button>
        ); })}
      </div>
    </div>
  );
}

function HorariosYFichajes({ user, pestana, mesFichajes, dia }) {
  const [tab, setTab] = useState(pestana || "horarios");
  return (
    <>
      <Pestanas valor={tab} onChange={setTab} opciones={[{ id: "horarios", label: "Horarios" }, { id: "fichajes", label: "Fichajes" }]} />
      {tab === "horarios" ? <MiHorarioView user={user} dia={dia} /> : <MisFichajesView mesInicial={mesFichajes} />}
    </>
  );
}

// «Mi seguimiento»: Avisos (incidencias, prueba, alegación y resolución) y Plus y faltas. Con un aviso abierto se abre en Avisos.
function Seguimiento({ user, pestana }) {
  const [abiertos, setAbiertos] = useState(null);
  const [tab, setTab] = useState(pestana);
  useEffect(() => {
    sb.fn("disciplina", { action: "mis_avisos" })
      .then(r => { const n = (r.avisos || []).filter(a => a.estado === "emitido" && !a.alegacion_en && a.plazo_alegacion && new Date(a.plazo_alegacion) > new Date()).length; setAbiertos(n); setTab(t => t || (n ? "avisos" : "plus")); })
      .catch(() => { setAbiertos(0); setTab(t => t || "plus"); });
  }, []);
  if (!tab) return <div style={{ fontFamily: F, fontSize: 13, color: C.mut, textAlign: "center", padding: 30 }}>Cargando…</div>;
  return (
    <>
      <Pestanas valor={tab} onChange={setTab} opciones={[{ id: "avisos", label: "Avisos", n: abiertos }, { id: "plus", label: "Plus y faltas" }]} />
      {tab === "avisos" ? <MisAvisosView user={user} /> : <MiSeguimientoView user={user} />}
    </>
  );
}
