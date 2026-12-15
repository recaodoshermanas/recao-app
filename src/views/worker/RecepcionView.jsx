import { useState, useEffect, useCallback, useRef } from "react";
import { F, SF, C, SHADOW, inp, btnDark, btnGhost, lbl } from "../../lib/styles.js";
import { IcoRight, IcoCheck } from "../../lib/icons.jsx";
import { sb } from "../../lib/supabase.js";
import { crearLector, abrirCamara, mensajeErrorCamara, MSG_SIN_LECTOR } from "../../lib/lectorCamara.js";
import { Instrucciones } from "../../components/Instrucciones.jsx";
import { ChatAyudaRecepcion } from "../../components/ChatAyudaRecepcion.jsx"; // #250
import { RevisionesPendientes } from "../../components/RevisionesPendientes.jsx"; // #284

// Recepción de pedidos: la trabajadora confirma lo que ha llegado. El stock sube con lo que ella confirma.
const fn = (accion, datos = {}) => sb.fn("recepcion", { accion, ...datos });
// #297: dulces «variados / surtidos / varios» sin sabor (La Canela): no se dan de alta; van al producto de stock (STOCK) de su familia.
// Si la familia no tiene maestro, la línea se confirma sin sumar stock y a Javi le llega un aviso (lo manda la base de datos al guardar la línea).
const TXT_SIN_MAESTRO = "Variados sin producto de stock";
const cambioVariados = (l, v) => v.product_id
  ? { variados: v, producto: { id: Number(v.product_id), nombre: v.nombre, pvp: 0 }, product_id: Number(v.product_id), emparejado: "ok", tipo: "venta", nuevo: null, no_producto_motivo: null, no_producto_texto: null, aviso_codigo: undefined, codigo_asoc: null }
  : { variados: v, producto: null, product_id: null, emparejado: l.emparejado === "nuevo" ? "sin_asociar" : l.emparejado, tipo: "uso_interno", nuevo: null, no_producto_motivo: "otro", no_producto_texto: `${TXT_SIN_MAESTRO} (${v.familia || "familia sin identificar"}): avisado a Javi`, aviso_codigo: undefined, codigo_asoc: null };
// La regla no pisa lo que la trabajadora haya marcado como «No es un producto» por otro motivo (portes, expositor…)
const aplicaVariados = (l) => l.tipo === "venta" || (l.no_producto_motivo === "otro" && String(l.no_producto_texto || "").startsWith(TXT_SIN_MAESTRO));
const eur = (x) => (x == null || isNaN(x) ? "" : Number(x).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €");
const numero = (v) => { const n = Number(String(v ?? "").replace(",", ".")); return isFinite(n) ? n : 0; };
const dinero = (x) => (x == null || isNaN(x) ? "" : Number(x).toFixed(2).replace(".", ","));
// #47: los costes se guardan y se muestran con 2 decimales, siempre redondeando hacia arriba (4,542 → 4,55)
const subeCent = (x) => (x == null || isNaN(x) ? x : Math.ceil(Number(x) * 100 - 1e-6) / 100);
const dineroSube = (x) => dinero(subeCent(x));
const fmt = (x) => (x == null ? "" : Number.isInteger(Number(x)) ? String(Number(x)) : String(Math.round(Number(x) * 100) / 100).replace(".", ","));
// Productos al peso (#19): kilos, €/kg sin IVA editable e importe; sin bultos ni unidades
const alPeso = (l) => !!l.producto?.al_peso && l.emparejado !== "nuevo";
// #188: Epos no acepta decimales en el stock de un producto por unidades (solo los «al peso», que van en gramos)
const decimalSinPeso = (l) => { const n = numero(l.q); return l.tipo === "venta" && Number.isFinite(n) && Math.abs(n - Math.round(n)) > 1e-9 && (l.emparejado === "nuevo" ? !l.product_id : l.producto?.al_peso === false); };
// #236: si las unidades con decimales están a un pelo de un número entero (6,66 docenas × 12 = 79,92), se propone ese número
const redondeoCerca = (l) => { const n = numero(l.q), r = Math.round(n); return r > 0 && Math.abs(n - r) <= 0.1 ? r : null; };
const precioKg = (l) => (l.coste_txt != null && l.coste_txt !== "" ? numero(l.coste_txt) : l.base_unit != null ? Number(l.base_unit) : null);
const kgFactura = (l) => (l.cant_doc != null ? Number(l.cant_doc) : numero(l.q));
const importeLinea = (l) => { const p = precioKg(l); return p == null ? null : Math.round(kgFactura(l) * p * 100) / 100; };
const importeNoCuadra = (l) => { const i = importeLinea(l); return l.importe_doc != null && i != null && Math.abs(i - Number(l.importe_doc)) > 0.02; };
// #31: cómo se vende cada línea de la factura. unidades_por: N = cada una trae N sueltas; 1 = el pack se vende como 1; 1/N = se venden en packs de N piezas
const udsDoc = (cant, u) => { const v = Math.round(Number(cant) * Number(u || 1) * 10000) / 10000; return Math.abs(v - Math.round(v)) < 0.002 ? Math.round(v) : v; };
const packDe = (u) => Math.round(1 / Number(u));
const regaloDe = (l) => (l?.nuevo && l.nuevo.regalo_de != null ? Number(l.nuevo.regalo_de) : null);
// Cambio de una línea al decir cómo se vende: cantidades y coste por unidad de venta
function cambioUds(l, u) {
  const ant = Number(l.unidades_por || 1);
  const c = { unidades_por: u, uds_doc: udsDoc(l.cant_doc, u), q: fmt(udsDoc(l.cant_doc, u)), preg_no: null };
  if (l.base_unit != null) c.base_unit = Math.round(Number(l.base_unit) * ant / u * 10000) / 10000;
  return c;
}
// #237: caja leída en la descripción («10UD», «E-150P»): hay que decir si se venden sueltas o el paquete entero es 1
const cajaPorContestar = (l) => l.tipo === "venta" && l.uds_de_descripcion != null && !l.caja_ok && l.cant_doc != null && !alPeso(l) && Math.abs(Number(l.unidades_por || 1) - Number(l.uds_de_descripcion)) < 1e-9;
// #139: aviso de coste que cambia mucho (o bulto que parece venir como 1 unidad) antes de confirmar
const UMBRAL_COSTE = 2;
const PARECE_BULTO = /\b(EXP|EXPOSITOR|CAJA|PACK|BOLSA)\b|\d+\s*(UD|UDS|UNID)\b/i;
function avisoCoste(l, costes) {
  if (l.tipo !== "venta" || alPeso(l) || regaloDe(l) != null || l.cant_doc == null) return null;
  const nuevo = l.base_unit != null ? Number(l.base_unit) : null;
  const q = numero(l.q);
  if (!(nuevo > 0) || !(q > 0)) return null; // líneas a 0 € (regalos) no se marcan
  const u = Number(l.unidades_por || 1);
  const clave = `${nuevo}|${u}|${q}`;
  if (l.coste_ok === clave) return null;
  const actual = l.product_id != null && l.emparejado !== "nuevo" ? costes[l.product_id] : null;
  if (actual > 0) {
    const f = nuevo / actual;
    if (f > UMBRAL_COSTE || f < 1 / UMBRAL_COSTE) return { tipo: "cambio", actual, nuevo, f, clave };
    return null;
  }
  if (Math.abs(u - 1) < 1e-9 && numero(l.cant_doc) === 1 && q === 1 && PARECE_BULTO.test(l.descripcion || "")) return { tipo: "bulto", nuevo, clave };
  return null;
}
// #233: la línea trae precio marcado o gramaje distinto del producto asociado (p. ej. «LAY CAM 050 - 1E» asociada a un producto de 0,50 €)
// Precio marcado en el texto: «- 1E», «0,50E», «1.50E», «1€» (no «3x1€», que es una oferta)
const precioEnTexto = (t) => { const m = /(?:^|[\s\-(.])(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:E|€|EUR)(?=$|[^A-Za-z0-9])/i.exec(t || ""); return m ? Number(m[1].replace(",", ".")) : null; };
// Gramaje: «25G», «150 gr», «220 gramos» o el formato de Matutano «LAY CAM 050 - 1E» (3 cifras antes del precio)
const gramosEnTexto = (t) => {
  const s = t || "";
  const g = /(?:^|[^\d+.,])(\d+(?:[.,]\d+)?)\s*(?:G|GR|GRS|GRAMOS)(?=$|[^A-Za-z])/i.exec(s);
  if (g) return Number(g[1].replace(",", "."));
  const m = /(?:^|\s)(\d{3})\s*-\s*\d/.exec(s);
  return m ? Number(m[1]) : null;
};
function avisoAsociacion(l, fichas) {
  if (l.tipo !== "venta" || l.product_id == null || alPeso(l) || regaloDe(l) != null) return null;
  if (Math.abs(Number(l.unidades_por || 1) - 1) > 1e-9) return null; // cajas y packs: el precio del papel no es el de la unidad
  if (l.asoc_ok === String(l.product_id)) return null;
  const f = fichas[l.product_id];
  if (!f) return null;
  const txt = l.descripcion || "";
  if (f.ok?.has(claveProv(txt))) return null; // ya se dijo «es el mismo» con este texto de factura
  // solo el precio escrito en el texto de la línea: el «precio marcado» leído de algunas facturas (Ayala) es el PVP recomendado
  const marcado = precioEnTexto(txt);
  const pvp = f.pvp != null ? Number(f.pvp) : null;
  const motivos = [];
  if (marcado > 0 && pvp > 0 && Math.abs(marcado - pvp) > 0.005) motivos.push(`La factura dice ${eur(marcado)} y «${f.nombre}» se vende a ${eur(pvp)}`);
  const gL = gramosEnTexto(txt), gP = gramosEnTexto(f.nombre);
  if (gL > 0 && gP > 0 && Math.abs(gL - gP) > 0.5) motivos.push(`La factura dice ${fmt(gL)} g y «${f.nombre}» es de ${fmt(gP)} g`);
  return motivos.length ? { motivos, nombre: f.nombre } : null;
}
function AvisoAsociacion({ l, aviso, marcar, onCambio, onAsociar }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, background: "#FBEAE7", border: marcar ? `2px solid ${C.red}` : "1.5px solid #E7B8B1", borderRadius: 12, padding: "10px 12px", fontFamily: F, fontSize: 12.5, color: "#7A2A20" }}>
      {aviso.motivos.map((m) => <div key={m} style={{ fontWeight: 700 }}>{m}. ¿Es el mismo producto?</div>)}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" onClick={() => { onCambio({ asoc_ok: String(l.product_id) }); if (l.descripcion) sb.rpc("recepcion_asoc_confirmar", { p_product_id: l.product_id, p_descripcion: l.descripcion }).catch(() => {}); }} style={{ ...btnPeq, height: 40, padding: "0 12px" }}>Sí, es el mismo</button>
        <button type="button" onClick={() => onAsociar("buscar")} style={{ ...btnPeq, height: 40, padding: "0 12px" }}>No, elegir otro</button>
      </div>
      <div style={{ color: C.mut }}>Si se asocia mal, el coste cambia en un producto y el stock va a otro. Si dices que es el mismo, no se vuelve a preguntar.</div>
    </div>
  );
}
const card = { background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 18, padding: 16, boxShadow: SHADOW.card, display: "flex", flexDirection: "column", gap: 10 };
const chip = (bg, fg) => ({ fontFamily: F, fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: bg, color: fg });
const CHIPS = { email: ["#EAF0F8", "#2F5C8F", "EMAIL"], foto: ["#FBF0DA", "#7A5410", "FOTO"], manual: ["#F0ECE2", "#5E5444", "MANUAL"] };
// #24: desde el sábado 24, al confirmar se apunta sola la factura en «Facturas»
const FACTURAS_DESDE = "2026-10-24";
// fecha del documento leída (doc_fecha, "AAAA-MM-DD") → "20/10"
const fechaDoc = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : "sin fecha");
const tipoDoc = (t) => (t === "albaran" ? "Albarán" : t === "factura" ? "Factura" : null);
const hoyMadrid = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
// #46: solo «Banco» (antes también «Tarjeta / transferencia»)
const PAGOS_REC = [["banco", "Banco"], ["efectivo", "Efectivo (caja)"], ["caja_fuerte", "Caja fuerte"]];
const ETQ_PAGO = Object.fromEntries(PAGOS_REC);
const claveProv = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const importeNum = (v) => { let t = String(v ?? "").trim().replace(/\s|€/g, "").replace(/[−–]/g, "-"); if (t.includes(",")) t = t.replace(/\./g, "").replace(",", "."); const n = Number(t); return t !== "" && Number.isFinite(n) ? n : NaN; };
const btnPeq = { ...btnGhost, padding: "0 14px", height: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 };

// Foto → JPEG reducido en base64 (las fotos del móvil pesan mucho)
export function prepararFoto(file) {
  return new Promise((ok, mal) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 2200; let { width: w, height: h } = img; const k = Math.min(1, max / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h; cv.getContext("2d").drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url); ok({ mime: "image/jpeg", base64: cv.toDataURL("image/jpeg", 0.82).split(",")[1] });
    };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error("No puedo abrir esa foto")); };
    img.src = url;
  });
}

function Aviso({ msg, tipo = "mal" }) {
  if (!msg) return null;
  return <div role="alert" style={{ fontFamily: F, fontSize: 13, borderRadius: 12, padding: "10px 12px", background: tipo === "mal" ? "#FBEAE7" : "#EAF4EE", color: tipo === "mal" ? "#A3362B" : "#1E6B3C" }}>{msg}</div>;
}
function Cargando({ texto }) {
  return <div style={{ padding: "40px 10px", textAlign: "center", fontFamily: F, color: C.mut, fontSize: 14 }}>{texto || "Cargando…"}</div>;
}
function Cantidad({ valor, onCambio, etiqueta, neg = false }) {
  const v = numero(valor);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
      <button type="button" aria-label={`Quitar uno de ${etiqueta}`} onClick={() => onCambio(neg ? v - 1 : Math.max(0, v - 1))} style={{ width: 44, height: 44, borderRadius: 12, border: `1px solid ${C.brd}`, background: C.cream, fontSize: 20, fontFamily: F, color: C.char, cursor: "pointer" }}>−</button>
      <input aria-label={`Unidades de ${etiqueta}`} inputMode="decimal" value={valor} onChange={(e) => onCambio(e.target.value)} onFocus={(e) => e.target.select()}
        style={{ width: 54, height: 44, boxSizing: "border-box", textAlign: "center", border: `1px solid ${C.brdL}`, borderRadius: 10, fontFamily: F, fontSize: 17, fontWeight: 700, color: C.char }} />
      <button type="button" aria-label={`Añadir uno de ${etiqueta}`} onClick={() => onCambio(neg ? Math.min(0, v + 1) : v + 1)} style={{ width: 44, height: 44, borderRadius: 12, border: `1px solid ${C.brd}`, background: C.cream, fontSize: 20, fontFamily: F, color: C.char, cursor: "pointer" }}>+</button>
    </div>
  );
}

// ---------- buscador de productos (añadir, asociar, manual) ----------
function Escaner({ onCodigo, onCerrar }) {
  const video = useRef(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let stream, parar = false;
    (async () => {
      try {
        stream = await abrirCamara();
        if (parar) { stream.getTracks().forEach((t) => t.stop()); return; }
        if (video.current) { video.current.srcObject = stream; await video.current.play(); }
        const det = await crearLector();
        if (!det) { setMsg(MSG_SIN_LECTOR); return; }
        while (!parar) {
          const r = await det.detect(video.current).catch(() => []);
          if (r?.[0]?.rawValue) { parar = true; onCodigo(String(r[0].rawValue).replace(/\D/g, "")); break; }
          await new Promise((s) => setTimeout(s, 250));
        }
      } catch (e) { setMsg(mensajeErrorCamara(e)); }
    })();
    return () => { parar = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <video ref={video} muted playsInline style={{ width: "100%", borderRadius: 12, background: "#000" }} />
      <Aviso msg={msg} />
      <button type="button" onClick={onCerrar} style={btnPeq}>Cerrar la cámara</button>
    </div>
  );
}
function Buscador({ supplierId, titulo, onElegir, onCerrar, permitirNuevo, onNuevo }) {
  const [q, setQ] = useState("");
  const [camara, setCamara] = useState(false);
  const [hallado, setHallado] = useState(null); // {producto} o {codigo} si no está en la tienda
  const [aviso, setAviso] = useState("");
  const mirarCodigo = async (c) => {
    setCamara(false); setAviso(""); setHallado(null);
    try {
      const r = await fn("comprobar_codigo", { codigo: c });
      if (!r.valido) setAviso("Ese código no es válido: escanéalo otra vez");
      else if (r.producto) setHallado({ producto: r.producto, codigo: c });
      else setHallado({ codigo: c });
    } catch (e) { setAviso(e.message || "No he podido comprobar el código"); }
  };
  const [lista, setLista] = useState(null);
  const [todos, setTodos] = useState(false);
  useEffect(() => {
    let vivo = true;
    const t = setTimeout(() => { fn("productos", { supplier_id: supplierId, q, todos }).then((r) => vivo && setLista(r.productos || [])).catch(() => vivo && setLista([])); }, q ? 250 : 0);
    return () => { vivo = false; clearTimeout(t); };
  }, [q, supplierId, todos]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ fontFamily: SF, fontSize: 19, color: C.char }}>{titulo}</div>
        <button type="button" onClick={onCerrar} style={{ ...btnPeq, height: 38 }}>Cerrar</button>
      </div>
      <button type="button" onClick={() => { setHallado(null); setAviso(""); setCamara(true); }} style={{ ...btnDark, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={C.gold} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
        Escanear el código de barras
      </button>
      {camara && <Escaner onCodigo={mirarCodigo} onCerrar={() => setCamara(false)} />}
      <Aviso msg={aviso} />
      {hallado?.producto && (
        <div style={{ ...card, border: `1.5px solid ${C.grn}` }}>
          <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>Código {hallado.codigo}</div>
          <div style={{ fontFamily: F, fontSize: 16, fontWeight: 700, color: C.char }}>{hallado.producto.nombre}</div>
          <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>PVP {eur(hallado.producto.pvp)}</div>
          <button type="button" onClick={() => onElegir(hallado.producto)} style={{ ...btnDark, background: C.grn, color: "#fff" }}>Sí, es este</button>
          <button type="button" onClick={() => { setHallado(null); setCamara(true); }} style={btnPeq}>No, escanear otro</button>
        </div>
      )}
      {hallado && !hallado.producto && (
        <div style={{ ...card, border: "1.5px solid #E0B94A", background: "#FBF0DA" }}>
          <div style={{ fontFamily: F, fontSize: 15, fontWeight: 700, color: "#6B4A0C" }}>Este código no está en la tienda</div>
          <div style={{ fontFamily: F, fontSize: 12.5, color: "#6B4A0C" }}>Código {hallado.codigo}</div>
          {permitirNuevo && <button type="button" onClick={() => onNuevo("", hallado.codigo)} style={btnDark}>Dar de alta como producto nuevo</button>}
          <button type="button" onClick={() => { setHallado(null); setCamara(true); }} style={btnPeq}>Escanear otro</button>
        </div>
      )}
      <label style={{ position: "absolute", left: -9999 }} htmlFor="busca-prod">Buscar producto</label>
      <input id="busca-prod" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="O busca por el nombre…" style={inp}
        onKeyDown={(e) => { if (e.key === "Enter" && /^\d{8,14}$/.test(q.trim())) { e.preventDefault(); mirarCodigo(q.trim()); } }} />
      {supplierId && <label style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: F, fontSize: 13, color: C.mut }}><input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Buscar en todos los proveedores</label>}
      {lista === null ? <Cargando /> : lista.length === 0 ? <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>No encuentro nada con eso.</div> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {lista.map((p) => (
            <button key={p.id} type="button" onClick={() => onElegir(p)} style={{ textAlign: "left", background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 14, padding: "10px 12px", minHeight: 48, fontFamily: F, cursor: "pointer", display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ flex: 1 }}><span style={{ display: "block", fontSize: 14, fontWeight: 600, color: C.char }}>{p.nombre}</span><span style={{ display: "block", fontSize: 11.5, color: C.mut }}>PVP {eur(p.pvp)}{p.barcode ? ` · ${p.barcode}` : ""}</span></span>
              <IcoRight size={16} color={C.mut} />
            </button>
          ))}
        </div>
      )}
      {permitirNuevo && <button type="button" onClick={() => onNuevo(q, "")} style={{ background: "none", border: "none", fontFamily: F, fontSize: 13.5, fontWeight: 600, color: "#4A4236", textDecoration: "underline", padding: 10, cursor: "pointer" }}>No está: es un producto nuevo</button>}
    </div>
  );
}

// ---------- código de barras: pistola, cámara o «No tiene código» ----------
function eanOk(c) {
  if (!/^\d{6,14}$/.test(c)) return false;
  if (c.length !== 8 && c.length !== 13) return true;
  const d = c.split("").map(Number); const chk = d.pop();
  let s = 0; d.reverse().forEach((x, i) => { s += x * (i % 2 === 0 ? 3 : 1); });
  return (10 - (s % 10)) % 10 === chk;
}
function CampoCodigo({ id, codigo, setCodigo, sinCodigo, setSinCodigo, estado }) {
  const [camara, setCamara] = useState(false);
  const [msg, setMsg] = useState("");
  const video = useRef(null);
  useEffect(() => {
    if (!camara) return;
    let stream, parar = false;
    (async () => {
      try {
        stream = await abrirCamara();
        if (parar) { stream.getTracks().forEach((t) => t.stop()); return; }
        if (video.current) { video.current.srcObject = stream; await video.current.play(); }
        const det = await crearLector();
        if (!det) { setMsg(MSG_SIN_LECTOR); setCamara(false); return; }
        while (!parar) {
          const r = await det.detect(video.current).catch(() => []);
          if (r?.[0]?.rawValue) { setCodigo(String(r[0].rawValue).replace(/\D/g, "")); setSinCodigo(false); setCamara(false); break; }
          await new Promise((s) => setTimeout(s, 250));
        }
      } catch (e) { setMsg(mensajeErrorCamara(e)); setCamara(false); }
    })();
    return () => { parar = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [camara, setCodigo, setSinCodigo]);
  const ok = estado === "nuevo";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <input id={id} inputMode="numeric" value={sinCodigo ? "" : codigo} disabled={sinCodigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} placeholder={sinCodigo ? "Sin código: sale en la caja por su nombre" : "Pásale la pistola…"}
          style={{ ...inp, flex: 1, minWidth: 0, letterSpacing: "0.04em", borderColor: ok ? C.grn : estado === "malo" ? C.red : C.brd, background: ok ? "#EAF4EE" : "#fff" }} />
        <button type="button" aria-label="Escanear con la cámara" disabled={sinCodigo} onClick={() => setCamara(true)} style={{ ...btnPeq, width: 52, padding: 0 }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={C.char} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
        </button>
      </div>
      {camara && <video ref={video} muted playsInline style={{ width: "100%", borderRadius: 12, background: "#000" }} />}
      {!sinCodigo && estado === "nuevo" && <div style={{ fontFamily: F, fontSize: 12.5, color: "#1E6B3C", fontWeight: 600 }}>Código nuevo: no está en la tienda</div>}
      {!sinCodigo && estado === "malo" && <div style={{ fontFamily: F, fontSize: 12.5, color: "#A3362B", fontWeight: 600 }}>Ese código no es válido: escanéalo otra vez</div>}
      {!sinCodigo && estado === "mirando" && <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>Comprobando…</div>}
      <Aviso msg={msg} />
      <button type="button" onClick={() => { setSinCodigo(!sinCodigo); if (!sinCodigo) setCodigo(""); }} aria-pressed={sinCodigo}
        style={{ ...btnPeq, height: 40, alignSelf: "flex-start", background: sinCodigo ? C.char : "#fff", color: sinCodigo ? C.gold : C.char, border: sinCodigo ? "none" : btnPeq.border }}>
        {sinCodigo ? "No tiene código ✓" : "No tiene código"}
      </button>
    </div>
  );
}

function SiNo({ valor, onCambio, etiqueta }) {
  const b = (v, t) => (
    <button type="button" aria-pressed={valor === v} onClick={() => onCambio(v)}
      style={{ flex: 1, height: 46, borderRadius: 12, cursor: "pointer", fontFamily: F, fontSize: 15, fontWeight: 600, border: valor === v ? "none" : `1.5px solid ${C.brd}`, background: valor === v ? C.char : "#fff", color: valor === v ? C.gold : C.char }}>{t}</button>
  );
  return <div role="group" aria-label={etiqueta} style={{ display: "flex", gap: 8 }}>{b(true, "Sí")}{b(false, "No")}</div>;
}

// ---------- 8 · Producto nuevo (dentro de un pedido) y 9 · Añadir producto (fuera de pedido) ----------
// modo: "pedido" (se añade a la lista y se da de alta al confirmar), "espera" (pedido que espera su factura: alta inmediata), "fuera" (alta inmediata)
function FichaProducto({ modo, recepcion, proveedor, proveedores, inicial, onListo, onCerrar }) {
  const dentro = modo !== "fuera";
  const [codigo, setCodigo] = useState(inicial?.codigo || "");
  const [sinCodigo, setSinCodigo] = useState(!!inicial?.sin_codigo);
  const [estadoCod, setEstadoCod] = useState("");
  const [existe, setExiste] = useState(null);
  const [nombre, setNombre] = useState(inicial?.nombre || "");
  const [uds, setUds] = useState(inicial?.unidades != null ? fmt(inicial.unidades) : "1");
  const [marcado, setMarcado] = useState(inicial?.marcado ?? (inicial?.precio_marcado != null ? true : null));
  const [pMarcado, setPMarcado] = useState(inicial?.precio_marcado != null ? dinero(inicial.precio_marcado) : "");
  const [coste, setCoste] = useState(inicial?.coste != null ? dineroSube(inicial.coste) : "");
  const [provSel, setProvSel] = useState(inicial?.proveedor || "");
  const [pvp, setPvp] = useState(inicial?.pvp != null ? dinero(inicial.pvp) : "");
  const [tocado, setTocado] = useState(inicial?.pvp != null);
  const [sug, setSug] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [parecidos, setParecidos] = useState(null); // #32: altas automáticas de factura que pueden ser este producto
  const [regla, setRegla] = useState(null); // #297
  const provElegido = !dentro ? (proveedores || []).find((p) => p.nombre === provSel) : null;
  const sinCosteFuera = !dentro && !coste.trim();

  // ¿existe el código?
  useEffect(() => {
    setExiste(null);
    if (sinCodigo || !codigo) { setEstadoCod(""); return; }
    if (codigo.length < 8) { setEstadoCod(""); return; }
    if (!eanOk(codigo)) { setEstadoCod(codigo.length >= 13 || codigo.length === 8 ? "malo" : ""); return; }
    let vivo = true; setEstadoCod("mirando");
    const t = setTimeout(() => fn("comprobar_codigo", { codigo }).then((r) => {
      if (!vivo) return;
      if (!r.valido) setEstadoCod("malo"); else if (r.producto) { setEstadoCod("existe"); setExiste(r.producto); } else setEstadoCod("nuevo");
    }).catch(() => vivo && setEstadoCod("")), 300);
    return () => { vivo = false; clearTimeout(t); };
  }, [codigo, sinCodigo]);

  // precio de venta propuesto
  useEffect(() => {
    const t = setTimeout(() => {
      fn("precio_sugerido", { nombre, recepcion_id: recepcion?.id, supplier_id: dentro ? proveedor?.supplier_id : provElegido?.supplier_id, proveedor: dentro ? proveedor?.nombre : provElegido?.nombre, coste_sin_iva: coste ? subeCent(numero(coste)) : null, marcado: marcado === true, precio_marcado: marcado ? numero(pMarcado) || null : null })
        .then((r) => { setSug(r); if (!tocado) setPvp(r.pvp != null ? dinero(r.pvp) : ""); }).catch(() => {});
    }, 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nombre, coste, marcado, pMarcado, provSel]);

  if (regla) return (
    <div style={{ padding: "16px 16px 28px", display: "flex", flexDirection: "column", gap: 12, maxWidth: 540, margin: "0 auto" }}>
      <div style={{ ...card, padding: 14, border: `1.5px solid ${regla.producto ? C.grn : "#C98A1B"}`, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ fontFamily: F, fontSize: 15, fontWeight: 700, color: C.char }}>{regla.tipo === "igual" ? "Este producto ya lo tenemos" : "Los dulces variados sin sabor no se dan de alta"}</div>
        <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>{regla.tipo === "igual" ? `«${regla.producto.nombre}» (PVP ${eur(regla.producto.pvp)}) es de este proveedor y se llama igual. No se crea otro: se usa ese.` : regla.tipo === "maestro" ? `Van al producto de stock «${regla.producto.nombre}». No se vende en la caja; solo suma el stock.` : `Esta familia${regla.familia ? ` (${regla.familia})` : ""} todavía no tiene producto de stock. Ya he avisado a dirección para que lo cree. No hace falta hacer nada más.`}</div>
        {regla.producto && dentro && <button type="button" onClick={() => onListo({ existente: { ...regla.producto, pvp: regla.tipo === "maestro" ? 0 : regla.producto.pvp }, unidades: numero(uds) })} style={{ ...btnDark, background: C.grn, color: "#fff" }}>Vale, usar «{regla.producto.nombre}»</button>}
        <button type="button" onClick={() => (regla.producto && dentro ? setRegla(null) : onCerrar())} style={{ ...btnDark, background: "#fff", color: C.char, border: "1.5px solid #C9C0B0" }}>{regla.producto && dentro ? "Volver" : "Entendido"}</button>
      </div>
    </div>
  );
  if (parecidos?.datos) return <EsEste candidatos={parecidos.lista} datos={parecidos.datos} proveedor={provElegido?.nombre}
    onListo={(r) => onListo({ alta: r })} onNo={() => { const d = parecidos.datos; setParecidos(null); crear(d, true); }} onVolver={() => setParecidos(null)} />;

  if (existe) return <CodigoExiste producto={existe} modo={modo} recepcion={recepcion} datos={{ nombre, coste: coste ? subeCent(numero(coste)) : null, marcado: marcado === true, precio_marcado: marcado ? numero(pMarcado) : null, pvp: numero(pvp) || null, unidades: dentro ? numero(uds) : null, supplier_id: dentro ? proveedor?.supplier_id : provElegido?.supplier_id, proveedor: dentro ? proveedor?.nombre : provElegido?.nombre, recepcion_id: recepcion?.id }}
    onEsEste={() => onListo({ existente: existe, unidades: numero(uds) })} onVolver={() => { setExiste(null); setCodigo(""); setEstadoCod(""); }} onIncidencia={() => onListo({ incidencia: true })} />;

  const guardar = async () => {
    setMsg("");
    if (!sinCodigo && !codigo) { setMsg("Escanea el código de barras o marca «No tiene código»"); return; }
    if (!sinCodigo && estadoCod !== "nuevo") { setMsg(estadoCod === "malo" ? "Ese código no es válido: escanéalo otra vez" : "Espera a que compruebe el código"); return; }
    if (!nombre.trim()) { setMsg("Escribe el nombre del producto"); return; }
    if (dentro && !(numero(uds) > 0)) { setMsg("Pon las unidades recibidas"); return; }
    if (marcado === null) { setMsg("Dime si viene con el precio marcado"); return; }
    if (marcado && !(numero(pMarcado) > 0)) { setMsg("Pon el precio marcado"); return; }
    // #20: fuera de pedido el coste es opcional (si no se sabe, se deja vacío y dirección lo revisa)
    if (dentro && !(numero(coste) > 0)) { setMsg("Pon el precio de coste"); return; }
    if (!dentro && coste.trim() && !(numero(coste) > 0)) { setMsg("Ese coste no es válido. Si no lo sabes, déjalo vacío"); return; }
    if (!(numero(pvp) > 0)) { setMsg(sinCosteFuera ? "Pon un precio de venta para poder venderlo ya" : "Falta el precio de venta"); return; }
    const datos = { nombre: nombre.trim(), codigo: sinCodigo ? null : codigo, sin_codigo: sinCodigo, marcado, precio_marcado: marcado ? numero(pMarcado) : null, coste: coste.trim() ? subeCent(numero(coste)) : null, pvp: numero(pvp), pvp_sugerido: sug?.pvp ?? null, unidades: dentro ? numero(uds) : null };
    // #297: variados sin sabor → producto de stock de su familia; nombre igual a uno del proveedor → ese producto (no se crea otro)
    const supRegla = dentro ? proveedor?.supplier_id : provElegido?.supplier_id;
    if (supRegla) {
      const rg = await sb.rpc("recepcion_regla_alta", { p_supplier_id: supRegla, p_nombre: datos.nombre }).catch(() => null);
      if (rg?.tipo) {
        if (rg.tipo === "sin_maestro") sb.rpc("recepcion_variados_avisar_alta", { p_supplier_id: supRegla, p_nombre: datos.nombre }).catch(() => {});
        setRegla(rg); return;
      }
    }
    if (modo === "pedido") { onListo({ nuevo: datos }); return; }
    await crear(datos, false);
  };
  // fuera de pedido: antes de crear, ¿ya lo dio de alta sola una factura de ese proveedor? (#32)
  const crear = async (datos, sinMirar) => {
    setBusy(true); setMsg("");
    try {
      if (!sinMirar && modo === "fuera" && provElegido) {
        const c = await fn("alta_parecidos", { nombre: datos.nombre, supplier_id: provElegido.supplier_id, proveedor: provElegido.nombre }).catch(() => null);
        if (c?.candidatos?.length) { setParecidos({ lista: c.candidatos, datos }); setBusy(false); return; }
      }
      setParecidos(null);
      const r = await fn("alta_producto", { ...datos, recepcion_id: recepcion?.id, supplier_id: provElegido?.supplier_id, proveedor: provElegido?.nombre });
      onListo({ alta: r });
    } catch (e) { setParecidos(null); setMsg(e.message || "No se ha podido dar de alta"); }
    setBusy(false);
  };
  const L = (n, t) => <label style={lbl} htmlFor={`fp-${n}`}>{dentro ? `${n} · ` : ""}{t}</label>;
  const ayuda = (t) => <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: -2 }}>{t}</div>;
  return (
    <div style={{ padding: "16px 16px 28px", display: "flex", flexDirection: "column", gap: 14, maxWidth: 540, margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: SF, fontSize: 22, color: C.char }}>{dentro ? "Producto nuevo" : "Añadir producto"}</div>
          <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>{dentro ? `Pedido de ${proveedor?.nombre || recepcion?.proveedor} · se añade a este pedido` : "Algo de la tienda que no pasa por caja"}</div>
        </div>
        <button type="button" onClick={onCerrar} style={{ ...btnPeq, height: 38 }}>{dentro ? "Volver" : "Cerrar"}</button>
      </div>
      {!dentro && <Instrucciones pantalla="anadir" sinMargen />}
      {dentro && <div style={{ fontFamily: F, fontSize: 13, color: C.mut, background: "#F4EFE6", borderRadius: 12, padding: "10px 12px" }}>Para lo que ha llegado y no tenemos dado de alta.{recepcion?.via !== "manual" ? " Cuando llegue la factura, compruebo el coste." : ""}</div>}
      <div>{L(1, "Código de barras")}<CampoCodigo id="fp-1" codigo={codigo} setCodigo={setCodigo} sinCodigo={sinCodigo} setSinCodigo={setSinCodigo} estado={estadoCod} /></div>
      <div>{L(2, "Nombre")}<input id="fp-2" value={nombre} onChange={(e) => setNombre(e.target.value)} style={inp} />{ayuda("Como lo leerías en la caja")}</div>
      {dentro && <div>{L(3, "Unidades recibidas")}<input id="fp-3" inputMode="decimal" value={uds} onChange={(e) => setUds(e.target.value)} onFocus={(e) => e.target.select()} style={{ ...inp, maxWidth: 140, fontWeight: 700 }} /></div>}
      {!dentro && (
        <div>
          <label style={lbl} htmlFor="fp-prov">Proveedor</label>
          <select id="fp-prov" value={provSel} onChange={(e) => setProvSel(e.target.value)} style={inp}>
            <option value="">No lo sé (lo revisa dirección)</option>
            {(proveedores || []).map((p) => <option key={p.nombre} value={p.nombre}>{p.nombre}</option>)}
          </select>
          {ayuda("Si no lo sabes, déjalo en «No lo sé».")}
        </div>
      )}
      <div>
        <div style={lbl}>{dentro ? "4 · " : ""}¿Viene con el precio marcado?</div>
        <SiNo valor={marcado} onCambio={setMarcado} etiqueta="¿Viene con el precio marcado?" />
      </div>
      {marcado && <div><label style={lbl} htmlFor="fp-pm">Precio marcado</label><input id="fp-pm" inputMode="decimal" value={pMarcado} onChange={(e) => setPMarcado(e.target.value)} placeholder="0,00" style={{ ...inp, maxWidth: 160, fontWeight: 700 }} /></div>}
      <div>
        {L(5, dentro ? "Precio de coste" : "Precio de coste (si lo sabes)")}
        <input id="fp-5" inputMode="decimal" value={coste} onChange={(e) => setCoste(e.target.value)} placeholder="0,00" style={{ ...inp, maxWidth: 160, fontWeight: 700 }} />
        <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 6 }}>{dentro ? <>El precio de la línea tal como sale en la factura. Si trae dos precios, pon el que <b>no lleva IVA</b>.</> : <>Si tienes la factura, el de la línea <b>sin IVA</b>. Si no lo sabes, <b>déjalo vacío</b>: dirección lo revisa y se coge de la factura cuando llegue.</>}</div>
      </div>
      <div style={{ border: `1.5px solid ${C.grn}`, borderRadius: 14, padding: 14, background: "#fff", display: "flex", flexDirection: "column", gap: 6 }}>
        <label style={{ ...lbl, marginBottom: 0 }} htmlFor="fp-pvp">Precio de venta</label>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input id="fp-pvp" inputMode="decimal" value={pvp} onChange={(e) => { setPvp(e.target.value); setTocado(true); }} placeholder="—" style={{ ...inp, maxWidth: 140, fontWeight: 700, fontSize: 18 }} />
          <span style={{ fontFamily: F, fontSize: 15, color: C.char }}>€</span>
          {tocado && sug?.pvp != null && Math.abs(numero(pvp) - sug.pvp) > 0.001 && <button type="button" onClick={() => { setPvp(dinero(sug.pvp)); setTocado(false); }} style={{ background: "none", border: "none", fontFamily: F, fontSize: 12.5, color: C.mut, textDecoration: "underline", cursor: "pointer" }}>Volver a {eur(sug.pvp)}</button>}
        </div>
        {sinCosteFuera && sug?.pvp == null ? (
          <div style={{ fontFamily: F, fontSize: 12.5, color: C.char }}>Sin coste no puedo calcularlo: pon un <b>precio momentáneo</b> para poder venderlo ya. Dirección decide el precio final.</div>
        ) : (
          <>
            {sug?.nota && <div style={{ fontFamily: F, fontSize: 12.5, color: C.char }}>{sug.nota}</div>}
            <div style={{ fontFamily: F, fontSize: 12, color: C.mut }}>Sale solo. Si lo cambias, dirección lo revisa.</div>
          </>
        )}
      </div>
      <Aviso msg={msg} />
      <button type="button" disabled={busy} onClick={guardar} style={{ ...btnDark, background: C.grn, color: "#fff", fontSize: 17, padding: 16, opacity: busy ? 0.6 : 1 }}>{busy ? "Dando de alta…" : modo === "pedido" ? "Añadir al pedido" : modo === "espera" ? "Añadir al pedido y dar de alta" : "Dar de alta"}</button>
    </div>
  );
}

// ---------- #32 · ¿Es este? (lo dio de alta sola una factura, sin código) ----------
function EsEste({ candidatos, datos, proveedor, onListo, onNo, onVolver }) {
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState("");
  const elegir = async (c) => {
    setBusy(c.alta_id); setMsg("");
    try { onListo(await fn("alta_es_este", { alta_id: c.alta_id, codigo: datos.codigo, sin_codigo: datos.sin_codigo, nombre: datos.nombre, marcado: datos.marcado, precio_marcado: datos.precio_marcado })); }
    catch (e) { setMsg(e.message || "No se ha podido"); }
    setBusy(null);
  };
  const dia = (t) => new Date(t).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
  return (
    <div style={{ padding: "16px 16px 28px", display: "flex", flexDirection: "column", gap: 14, maxWidth: 540, margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: SF, fontSize: 22 }}>¿Es este?</div>
          <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>«{datos.nombre}»{proveedor ? ` · ${proveedor}` : ""}</div>
        </div>
        <button type="button" onClick={onVolver} style={{ ...btnPeq, height: 38 }}>Volver</button>
      </div>
      <div style={{ fontFamily: F, fontSize: 14 }}>Una factura de {proveedor || "este proveedor"} ya dio de alta {candidatos.length === 1 ? "este producto" : "estos productos"} sin código. Si es el mismo, no hace falta crear otro:</div>
      {candidatos.map((c) => (
        <div key={c.alta_id} style={{ ...card, display: "flex", flexDirection: "column", gap: 8 }}>
          <div>
            <div style={{ fontFamily: F, fontSize: 16, fontWeight: 700 }}>{c.nombre}</div>
            <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>{[c.nombre_documento && c.nombre_documento !== c.nombre ? `En la factura: «${c.nombre_documento}»` : null, `Precio ${eur(c.pvp)}`, `llegó el ${dia(c.creado_en)}`].filter(Boolean).join(" · ")}</div>
          </div>
          <button type="button" disabled={!!busy} onClick={() => elegir(c)} style={{ ...btnDark, background: C.grn, color: "#fff", opacity: busy ? 0.6 : 1 }}>{busy === c.alta_id ? "Guardando…" : "Sí, es este"}</button>
        </div>
      ))}
      <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>Si es este, se le pone {datos.codigo ? "el código que has escaneado" : "lo que has puesto"} y el nombre «{datos.nombre}»{datos.marcado && datos.precio_marcado ? ` y el precio marcado ${eur(datos.precio_marcado)}` : "; el precio se queda como está"}. El coste es el de la factura.</div>
      <Aviso msg={msg} />
      <button type="button" disabled={!!busy} onClick={onNo} style={{ ...btnDark, background: "#fff", color: C.char, border: "1.5px solid #C9C0B0" }}>No, es otro producto: darlo de alta</button>
    </div>
  );
}

// ---------- 10 · Este código ya existe ----------
function CodigoExiste({ producto: p, modo, recepcion, datos, onEsEste, onVolver, onIncidencia }) {
  const [texto, setTexto] = useState("");
  const [foto, setFoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const input = useRef(null);
  const mandar = async () => {
    setBusy(true); setMsg("");
    try { await fn("incidencia_codigo", { codigo: p.barcode, texto, foto, recepcion_id: recepcion?.id, datos }); onIncidencia(); }
    catch (e) { setMsg(e.message || "No se ha podido mandar"); }
    setBusy(false);
  };
  return (
    <>
    <Instrucciones pantalla="incidencia" />
    <div style={{ padding: "16px 16px 28px", display: "flex", flexDirection: "column", gap: 14, maxWidth: 540, margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: SF, fontSize: 22 }}>Este código ya existe</div>
          <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>Código {p.barcode}</div>
        </div>
        <button type="button" onClick={onVolver} style={{ ...btnPeq, height: 38 }}>Volver</button>
      </div>
      <div style={{ fontFamily: F, fontSize: 14 }}>Este código ya lo tiene un producto de la tienda:</div>
      <div style={card}>
        <div style={{ fontFamily: F, fontSize: 16, fontWeight: 700 }}>{p.nombre}</div>
        <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>{[p.proveedor, p.categoria, eur(p.pvp)].filter(Boolean).join(" · ")}</div>
      </div>
      {modo === "pedido" && <button type="button" onClick={onEsEste} style={{ ...btnDark, background: C.grn, color: "#fff" }}>Sí, es este: añadirlo al pedido</button>}
      {modo !== "pedido" && <button type="button" onClick={onEsEste} style={{ ...btnDark, background: C.grn, color: "#fff" }}>Sí, es este</button>}
      {modo === "espera" && <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: -6 }}>No hace falta darlo de alta: se cuenta cuando recepciones el pedido con su factura.</div>}
      <div style={{ background: "#FBEDE9", border: `1.5px solid ${C.red}`, borderRadius: 16, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontFamily: F, fontSize: 15, fontWeight: 700, color: "#A3362B" }}>No es este producto</div>
        <div style={{ fontFamily: F, fontSize: 13, color: C.char }}>Se lo mando a dirección para que lo corrija. Mientras, no se da de alta.</div>
        <label style={lbl} htmlFor="ce-txt">¿Qué producto es? (opcional)</label>
        <input id="ce-txt" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={datos?.nombre || ""} style={{ ...inp, marginTop: -6 }} />
        <input ref={input} type="file" accept="image/*" capture="environment" style={{ display: "none" }} aria-hidden="true" tabIndex={-1}
          onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; try { setFoto(await prepararFoto(f)); } catch (er) { setMsg(er.message); } }} />
        <button type="button" onClick={() => input.current?.click()} style={{ height: 46, borderRadius: 12, border: "1.5px dashed #C9C0B0", background: "transparent", fontFamily: F, fontSize: 13.5, fontWeight: 600, color: "#4A4236", cursor: "pointer" }}>{foto ? "Foto añadida ✓ (cambiar)" : "Añadir foto (opcional)"}</button>
        <Aviso msg={msg} />
        <button type="button" disabled={busy} onClick={mandar} style={{ ...btnDark, background: C.red, color: "#fff", opacity: busy ? 0.6 : 1 }}>{busy ? "Mandando…" : "Mandar incidencia"}</button>
      </div>
    </div>
    </>
  );
}

// ---------- 6 · Productos nuevos: solo falta el código ----------
function FilaSinCodigo({ p, onHecho }) {
  const [codigo, setCodigo] = useState("");
  const [sinCodigo, setSinCodigo] = useState(false);
  const [estado, setEstado] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [hecho, setHecho] = useState(false);
  const [dup, setDup] = useState(null); // producto que ya tiene ese código
  useEffect(() => { if (!codigo || codigo.length < 8) { setEstado(""); return; } setEstado(eanOk(codigo) ? "nuevo" : (codigo.length >= 13 || codigo.length === 8 ? "malo" : "")); }, [codigo]);
  const guardar = async (sin) => {
    setBusy(true); setMsg("");
    try {
      const r = await fn("guardar_codigo", sin ? { alta_id: p.id, sin_codigo: true } : { alta_id: p.id, codigo });
      setHecho(true); onHecho();
    } catch (e) {
      if (e.data?.duplicado) {
        // el código ya lo tiene otro producto: se enseña cuál y se pregunta si es el mismo
        setHecho(true); onHecho();
        try { const v = await fn("codigos", { accion: "ver_duplicado", alta_id: p.id }); setDup({ ...v.existente, resuelto: "" }); }
        catch (_) { setMsg(`Ese código ya lo tiene «${e.data.duplicado.nombre}». No lo he guardado: se lo he mandado a dirección.`); }
      } else setMsg(e.message || "No se ha podido guardar");
    }
    setBusy(false);
  };
  const esElMismo = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await fn("codigos", { accion: "unificar_alta", alta_id: p.id });
      setDup((d) => ({ ...d, resuelto: r.unificado ? "unificado" : "dir" }));
      if (!r.unificado) setMsg(r.motivo || "Se lo he mandado a dirección.");
    } catch (e) { setMsg(e.message || "No se ha podido hacer, avisa a dirección"); }
    setBusy(false);
  };
  return (
    <div style={{ ...card, border: `1.5px solid ${hecho ? C.grn : "#E0B94A"}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: F, fontSize: 15, fontWeight: 700 }}>{p.nombre}</div>
          <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>{[p.proveedor, p.unidades ? `${fmt(p.unidades)} unidades` : null, p.pvp != null ? `PVP ${eur(p.pvp)}` : null].filter(Boolean).join(" · ")}</div>
        </div>
        {hecho && <IcoCheck size={22} color={C.grn} sw={2.4} />}
      </div>
      {!hecho && (
        <>
          <CampoCodigo id={`sc-${p.id}`} codigo={codigo} setCodigo={setCodigo} sinCodigo={sinCodigo} setSinCodigo={(v) => { setSinCodigo(v); }} estado={estado} />
          <button type="button" disabled={busy || (!sinCodigo && estado !== "nuevo")} onClick={() => guardar(sinCodigo)} style={{ ...btnPeq, background: C.char, color: C.gold, border: "none", opacity: busy || (!sinCodigo && estado !== "nuevo") ? 0.5 : 1 }}>{busy ? "Guardando…" : "Guardar"}</button>
        </>
      )}
      {dup && !dup.resuelto && (
        <>
          <div style={{ fontFamily: F, fontSize: 14 }}>Este código ya lo tiene «{dup.nombre}»{dup.pvp != null ? ` (${eur(dup.pvp)})` : ""}. ¿Es el mismo producto?</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" disabled={busy} onClick={esElMismo} style={{ ...btnPeq, flex: 1, background: C.grn, color: "#fff", border: "none", opacity: busy ? 0.6 : 1 }}>{busy ? "Un momento…" : "Sí, es el mismo"}</button>
            <button type="button" disabled={busy} onClick={() => setDup((d) => ({ ...d, resuelto: "otro" }))} style={{ ...btnPeq, flex: 1 }}>No, es otro</button>
          </div>
        </>
      )}
      {dup?.resuelto === "unificado" && <Aviso msg={`Hecho: ahora es «${dup.nombre}». El alta repetida queda archivada y dirección lo ve.`} tipo="bien" />}
      {dup?.resuelto === "otro" && <Aviso msg={`Se queda como aviso para dirección: el código lo tiene «${dup.nombre}».`} tipo="bien" />}
      <Aviso msg={msg} tipo="mal" />
    </div>
  );
}
export function SinCodigo({ productos: iniciales, onTerminar, onCorregir }) {
  const [lista, setLista] = useState(iniciales || null);
  const [hechos, setHechos] = useState(0);
  useEffect(() => { if (!iniciales) fn("sin_codigo").then((r) => setLista(r.productos || [])).catch(() => setLista([])); }, [iniciales]);
  if (!lista) return <Cargando />;
  return (
    <div style={{ padding: "16px 16px 28px", display: "flex", flexDirection: "column", gap: 12, maxWidth: 540, margin: "0 auto" }}>
      <Instrucciones pantalla="sin_codigo" sinMargen />
      {onCorregir && <button type="button" onClick={onCorregir} style={{ ...btnGhost, minHeight: 48 }}>Corregir productos marcados</button>}
      <div style={{ background: C.char, borderRadius: 16, padding: "16px 18px" }}>
        <div style={{ fontFamily: SF, fontSize: 21, color: C.gold }}>{lista.length} producto{lista.length === 1 ? "" : "s"} nuevo{lista.length === 1 ? "" : "s"}</div>
        <div style={{ fontFamily: F, fontSize: 13, color: "#E9DFC6" }}>Solo falta su código de barras: pásales la pistola</div>
      </div>
      {lista.length === 0 ? <div style={{ fontFamily: F, fontSize: 14, color: C.mut }}>No hay productos sin código.</div> : lista.map((p) => <FilaSinCodigo key={p.id ?? p.alta_id} p={{ ...p, id: p.id ?? p.alta_id }} onHecho={() => setHechos((n) => n + 1)} />)}
      <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>Ya están dados de alta en la caja con su precio. Si un producto no tiene código, márcalo y sale en la caja por su nombre.</div>
      <button type="button" onClick={onTerminar} style={btnDark}>{hechos >= lista.length ? "Terminar" : "Terminar (lo que falte, luego)"}</button>
    </div>
  );
}

// ---------- 11 · Poner código a productos que ya existen y no lo tienen (solicitud #12) ----------
const fnCod = (accion, datos = {}) => sb.fn("codigos", { accion, ...datos });
const sinAcentos = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
function FilaPonerCodigo({ p, abierto, onAbrir, onHecho }) {
  const [codigo, setCodigo] = useState("");
  const [noLleva, setNoLleva] = useState(false);
  const [estado, setEstado] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!codigo || codigo.length < 8) { setEstado(""); return; } if (!eanOk(codigo)) { setEstado(codigo.length >= 13 || codigo.length === 8 ? "malo" : ""); return; } setEstado("mirando"); const t = setTimeout(() => fn("comprobar_codigo", { codigo }).then((r) => setEstado(r.producto ? "existe" : "nuevo")).catch(() => setEstado("nuevo")), 300); return () => clearTimeout(t); }, [codigo]);
  const guardar = async () => {
    setBusy(true); setMsg("");
    try {
      if (noLleva) { await fnCod("no_lleva", { product_id: p.id }); onHecho(p.id, "sin"); }
      else {
        const r = await fnCod("poner", { product_id: p.id, codigo });
        if (r.duplicado) { setMsg(`Ese código ya lo tiene «${r.duplicado.nombre}». No lo he guardado: se lo he mandado a dirección.`); setBusy(false); return; }
        onHecho(p.id, "ok");
      }
    } catch (e) { setMsg(e.message || "No se ha podido guardar"); }
    setBusy(false);
  };
  const listo = noLleva || estado === "nuevo";
  return (
    <div style={{ ...card, padding: abierto ? 16 : "12px 16px", gap: abierto ? 10 : 0, border: `1px solid ${abierto ? "#E0B94A" : C.brdL}` }}>
      <button type="button" onClick={onAbrir} aria-expanded={abierto} style={{ display: "flex", alignItems: "center", gap: 10, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left", width: "100%" }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontFamily: F, fontSize: 14.5, fontWeight: 700, color: C.char }}>{p.nombre}</span>
          <span style={{ display: "block", fontFamily: F, fontSize: 12.5, color: C.mut }}>{[p.proveedor, p.categoria, p.pvp ? eur(p.pvp) : null].filter(Boolean).join(" · ")}</span>
        </span>
        <IcoRight size={16} color={C.mutL} sw={2.4} />
      </button>
      {abierto && (
        <>
          <CampoCodigo id={`pc-${p.id}`} codigo={codigo} setCodigo={setCodigo} sinCodigo={noLleva} setSinCodigo={setNoLleva} estado={estado === "existe" ? "malo" : estado} />
          {!noLleva && estado === "existe" && <div style={{ fontFamily: F, fontSize: 12.5, color: "#A3362B", fontWeight: 600 }}>Ese código ya lo tiene otro producto. Si lo guardas, se lo mando a dirección para que lo revise.</div>}
          <Aviso msg={msg} tipo={/mandado/.test(msg) ? "bien" : "mal"} />
          <button type="button" disabled={busy || !(listo || estado === "existe")} onClick={guardar} style={{ ...btnDark, minHeight: 46, opacity: busy || !(listo || estado === "existe") ? 0.5 : 1 }}>{busy ? "Guardando…" : noLleva ? "Guardar: no lleva código" : "Guardar código"}</button>
        </>
      )}
    </div>
  );
}
function PonerCodigos({ onVolver }) {
  const [lista, setLista] = useState(null);
  const [buscar, setBuscar] = useState("");
  const [abierto, setAbierto] = useState(null);
  const [hechos, setHechos] = useState({ ok: 0, sin: 0 });
  useEffect(() => { fnCod("lista").then((r) => setLista(r.productos || [])).catch(() => setLista([])); }, []);
  if (!lista) return <Cargando />;
  const q = sinAcentos(buscar).trim();
  const filtrada = q ? lista.filter((p) => sinAcentos(`${p.nombre} ${p.proveedor || ""} ${p.categoria || ""}`).includes(q)) : lista;
  const MAX = 60;
  return (
    <div style={{ padding: "16px 16px 28px", display: "flex", flexDirection: "column", gap: 12, maxWidth: 540, margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: SF, fontSize: 22, color: C.char }}>Poner código</div>
          <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>{lista.length} producto{lista.length === 1 ? "" : "s"} de la tienda sin código de barras</div>
        </div>
        <button type="button" onClick={onVolver} style={{ ...btnPeq, height: 38 }}>Volver</button>
      </div>
      {(hechos.ok > 0 || hechos.sin > 0) && <Aviso tipo="bien" msg={[hechos.ok ? `${hechos.ok} con código nuevo` : null, hechos.sin ? `${hechos.sin} marcado${hechos.sin === 1 ? "" : "s"} sin código` : null].filter(Boolean).join(" · ") + " ✓"} />}
      <input type="search" value={buscar} onChange={(e) => { setBuscar(e.target.value); setAbierto(null); }} placeholder="Busca por nombre, proveedor o categoría" aria-label="Buscar producto" style={inp} />
      <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, lineHeight: 1.45 }}>Coge el producto de la estantería, búscalo aquí y pásale la pistola. Si de verdad no lleva código (pan del día, fruta, obrador…), márcalo y sale de la lista.</div>
      {filtrada.length === 0 && <div style={{ fontFamily: F, fontSize: 14, color: C.mut }}>{lista.length ? "No hay ninguno con ese nombre." : "Todos los productos tienen ya su código ✓"}</div>}
      {filtrada.slice(0, MAX).map((p) => (
        <FilaPonerCodigo key={p.id} p={p} abierto={abierto === p.id} onAbrir={() => setAbierto(abierto === p.id ? null : p.id)}
          onHecho={(id, tipo) => { setLista((l) => l.filter((x) => x.id !== id)); setHechos((h) => ({ ...h, [tipo]: h[tipo] + 1 })); setAbierto(null); }} />
      ))}
      {filtrada.length > MAX && <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, textAlign: "center" }}>Y {filtrada.length - MAX} más: escribe para buscar.</div>}
    </div>
  );
}

// ---------- 9 · Añadir producto desde el inicio ----------
export function AnadirProductoView({ onFin, codigoInicial }) {
  const [provs, setProvs] = useState(null);
  const [hecho, setHecho] = useState(null);
  const [clave, setClave] = useState(0);
  const [poner, setPoner] = useState(false); // #12: poner código a productos que ya existen
  const [sinCod, setSinCod] = useState(null);
  useEffect(() => { fn("inicio").then((r) => setProvs(r.proveedores || [])).catch(() => setProvs([])); }, []);
  useEffect(() => { if (!poner) fnCod("lista").then((r) => setSinCod((r.productos || []).length)).catch(() => {}); }, [poner]);
  if (poner) return <PonerCodigos onVolver={() => setPoner(false)} />;
  if (!provs) return <Cargando />;
  if (hecho) return (
    <div style={{ padding: "36px 16px 24px", display: "flex", flexDirection: "column", gap: 14, maxWidth: 540, margin: "0 auto" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, textAlign: "center" }}>
        <span style={{ width: 72, height: 72, borderRadius: 999, background: "#EAF4EE", display: "flex", alignItems: "center", justifyContent: "center" }}><IcoCheck size={36} color={C.grn} sw={2.4} /></span>
        <div style={{ fontFamily: SF, fontSize: 24 }}>{hecho.incidencia ? "Incidencia mandada" : hecho.alta?.asociado ? "Hecho: es el mismo producto" : "Producto dado de alta"}</div>
        <div style={{ fontFamily: F, fontSize: 14, color: C.mut }}>{hecho.incidencia ? "Dirección lo revisa y lo corrige." : `${hecho.alta.nombre} · ${eur(hecho.alta.pvp)} · ya se puede vender en la caja`}</div>
      </div>
      <button type="button" onClick={() => { setHecho(null); setClave((k) => k + 1); }} style={{ ...btnGhost, minHeight: 48 }}>Añadir otro</button>
      <button type="button" onClick={onFin} style={btnDark}>Volver al inicio</button>
    </div>
  );
  return (
    <>
      {sinCod > 0 && (
        <div style={{ padding: "16px 16px 0", maxWidth: 540, margin: "0 auto" }}>
          <button type="button" onClick={() => setPoner(true)} style={{ width: "100%", boxSizing: "border-box", display: "flex", alignItems: "center", gap: 12, padding: "13px 16px", background: "#fff", border: "1.5px solid #E0B94A", borderRadius: 16, cursor: "pointer", textAlign: "left" }}>
            <span style={{ minWidth: 34, height: 26, padding: "0 8px", boxSizing: "border-box", borderRadius: 999, background: "#FBF0DA", color: "#7A5410", fontFamily: F, fontSize: 13, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{sinCod}</span>
            <span style={{ flex: 1 }}>
              <span style={{ display: "block", fontFamily: F, fontSize: 14.5, fontWeight: 700, color: C.char }}>¿Ya existe pero no tiene código?</span>
              <span style={{ display: "block", fontFamily: F, fontSize: 12.5, color: C.mut }}>Ponle el código a los productos de la tienda que no lo tienen</span>
            </span>
            <IcoRight size={18} color={C.mutL} sw={2.4} />
          </button>
        </div>
      )}
      <FichaProducto key={clave} modo="fuera" proveedores={provs} inicial={clave === 0 && codigoInicial ? { codigo: codigoInicial } : undefined} onCerrar={onFin} onListo={(r) => { if (r.existente) onFin(); else setHecho(r); }} />
    </>
  );
}

// ---------- #31 · cómo se vende lo de la factura (sueltas, pack como 1, packs de N) ----------
function ComoSeVende({ l, onCambio }) {
  const u = Number(l.unidades_por || 1);
  const modo = u > 1 + 1e-9 ? "sueltas" : u < 1 - 1e-9 ? "packs" : "uno";
  const [abierto, setAbierto] = useState(false);
  const [n, setN] = useState(modo === "sueltas" ? fmt(u) : modo === "packs" ? String(packDe(u)) : "");
  const resumen = modo === "sueltas" ? `Cada una de la factura trae ${fmt(u)} unidades que se venden sueltas` : modo === "packs" ? `Se venden en packs de ${packDe(u)} piezas` : "Cada una de la factura se vende como 1 en caja";
  const elegir = (m, txt) => {
    const k = Math.round(numero(txt ?? n));
    if (m === "uno") return onCambio(cambioUds(l, 1));
    if (!(k >= 2)) return;
    onCambio(cambioUds(l, m === "sueltas" ? k : Math.round(1e6 / k) / 1e6));
  };
  const opc = (m, t) => (
    <button type="button" aria-pressed={modo === m} onClick={() => elegir(m)} style={{ textAlign: "left", padding: "9px 10px", borderRadius: 10, cursor: "pointer", fontFamily: F, fontSize: 13, fontWeight: 600, border: modo === m ? `2px solid ${C.char}` : `1.5px solid ${C.brd}`, background: modo === m ? "#F7F2E9" : "#fff", color: C.char }}>{t}</button>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, fontFamily: F, fontSize: 12.5, color: "#6B4A0C" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ flex: 1 }}>{resumen}</span>
        <button type="button" onClick={() => setAbierto(!abierto)} style={{ background: "none", border: "none", padding: 0, fontFamily: F, fontSize: 12.5, color: "#6B4A0C", textDecoration: "underline", cursor: "pointer" }}>{abierto ? "Listo" : "Cambiar cómo se vende"}</button>
      </div>
      {abierto && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, background: "#FBF7EF", borderRadius: 12, padding: 8 }}>
          {opc("uno", "El pack de la factura se vende como 1 (no multiplica)")}
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label htmlFor={`n-${l.id ?? l.orden}`} style={{ flex: 1 }}>¿Cuántas?</label>
            <input id={`n-${l.id ?? l.orden}`} inputMode="numeric" value={n} onChange={(e) => { setN(e.target.value); if (modo !== "uno") elegir(modo, e.target.value); }} placeholder="N"
              style={{ width: 56, height: 36, textAlign: "center", border: `1px solid ${C.brd}`, borderRadius: 10, fontFamily: F, fontSize: 15 }} />
          </div>
          {opc("sueltas", `Cada una trae ${numero(n) >= 2 ? fmt(Math.round(numero(n))) : "N"} unidades que se venden sueltas (multiplica)`)}
          {opc("packs", `Vienen piezas sueltas que se venden en packs de ${numero(n) >= 2 ? fmt(Math.round(numero(n))) : "N"} (divide)`)}
          <div style={{ color: C.mut }}>Se aprende para este producto de este proveedor: la próxima factura saldrá así.</div>
        </div>
      )}
    </div>
  );
}

// ---------- #139 · ¿son correctas las unidades? ----------
function AvisoCoste({ l, aviso, marcar, onCambio }) {
  const [n, setN] = useState("");
  const k = Math.round(numero(n));
  const txt = aviso.tipo === "cambio"
    ? `El coste por unidad pasa de ${eur(aviso.actual)} a ${eur(aviso.nuevo)} (${aviso.f >= 1 ? `×${fmt(Math.round(aviso.f * 10) / 10)}` : `÷${fmt(Math.round(10 / aviso.f) / 10)}`}). ¿Cuántas unidades trae este bulto?`
    : `Parece un bulto (expositor, caja o pack) pero está como 1 unidad a ${eur(aviso.nuevo)}. ¿Cuántas unidades trae?`;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, background: "#FBEAE7", border: marcar ? `2px solid ${C.red}` : "1.5px solid #E7B8B1", borderRadius: 12, padding: "10px 12px", fontFamily: F, fontSize: 12.5, color: "#7A2A20" }}>
      <div style={{ fontWeight: 700 }}>{txt}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <label htmlFor={`ac-${l.id ?? l.orden ?? l.k}`}>Unidades por bulto</label>
        <input id={`ac-${l.id ?? l.orden ?? l.k}`} inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} placeholder="N"
          style={{ width: 64, height: 40, textAlign: "center", border: `1px solid ${C.brd}`, borderRadius: 10, fontFamily: F, fontSize: 16, fontWeight: 700 }} />
        <button type="button" disabled={!(k >= 2)} onClick={() => onCambio(cambioUds(l, k))} style={{ ...btnPeq, height: 40, padding: "0 12px", opacity: k >= 2 ? 1 : 0.5 }}>Corregir</button>
        <button type="button" onClick={() => onCambio({ coste_ok: aviso.clave })} style={{ ...btnPeq, height: 40, padding: "0 12px" }}>Sí, es correcto</button>
      </div>
      <div style={{ color: C.mut }}>Se aprende para este producto de este proveedor. El precio de venta no cambia solo.</div>
    </div>
  );
}

// ---------- una línea del pedido ----------
const MOTIVOS_NP = [["expositor", "Expositor o surtido sin desglosar"], ["portes", "Portes / transporte"], ["envases", "Envases / fianzas"], ["material", "Material para la tienda (bolsas, limpieza…)"], ["otro", "Otro"]];
const motivoNP = (l) => l.no_producto_motivo === "otro" && l.no_producto_texto ? `Otro: ${l.no_producto_texto}` : (MOTIVOS_NP.find(([k]) => k === l.no_producto_motivo)?.[1] || "No es un producto");

// #52: «No es un producto» (no da de alta, no suma stock, no cambia costes; su importe sigue en el total de la factura)
function NoEsProducto({ l, onCambio, onAnadirExpo, hijos, onQuitar }) {
  const [abierto, setAbierto] = useState(false);
  const [otro, setOtro] = useState("");
  const [elegido, setElegido] = useState(null);
  const marcado = l.tipo !== "venta";
  if (marcado) return (
    <div style={{ background: "#F1EEE8", borderRadius: 12, padding: "8px 10px", display: "flex", flexDirection: "column", gap: 6, fontFamily: F, fontSize: 12.5, color: "#4A4236" }}>
      <div><b>No es un producto:</b> {motivoNP(l)}. No suma stock, no se da de alta y no cambia costes; el importe cuenta en la factura.</div>
      {l.no_producto_motivo === "expositor" && (
        <>
          {hijos.map((h) => <div key={h.k} style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ flex: 1 }}>· {h.nombre} × {fmt(h.q)}</span><button type="button" onClick={() => onQuitar(h.k)} style={{ ...btnPeq, height: 30, padding: "0 10px" }}>Quitar</button></div>)}
          {!hijos.length && <div style={{ color: "#6B4A0C" }}>Sin desglosar: dirección recibirá un aviso para revisarlo.</div>}
          {hijos.length > 0 && <div style={{ color: C.mut }}>El coste del expositor se reparte entre estos productos según su precio de venta.</div>}
          <button type="button" onClick={onAnadirExpo} style={btnPeq}>Añadir lo que trae</button>
        </>
      )}
      <button type="button" onClick={() => onCambio({ tipo: "venta", no_producto_motivo: null, no_producto_texto: null })} style={{ ...btnPeq, height: 36 }}>Sí es un producto</button>
    </div>
  );
  if (!abierto) return <button type="button" onClick={() => setAbierto(true)} style={{ ...btnPeq, height: 38, borderColor: "#B9AE9A", color: "#4A4236" }}>No es un producto</button>;
  return (
    <div style={{ background: "#F1EEE8", borderRadius: 12, padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontFamily: F, fontSize: 12.5, fontWeight: 700, color: "#4A4236" }}>¿Qué es?</div>
      {MOTIVOS_NP.map(([k, t]) => <button key={k} type="button" onClick={() => { if (k === "otro") setElegido("otro"); else { onCambio({ tipo: "uso_interno", no_producto_motivo: k, no_producto_texto: null }); setAbierto(false); } }} style={{ ...btnPeq, justifyContent: "flex-start", textAlign: "left", ...(elegido === k ? { borderColor: C.char } : {}) }}>{t}</button>)}
      {elegido === "otro" && (
        <div style={{ display: "flex", gap: 8 }}>
          <input aria-label="Qué es" value={otro} onChange={(e) => setOtro(e.target.value)} placeholder="Escribe qué es" style={{ flex: 1, height: 40, boxSizing: "border-box", border: `1px solid ${C.brd}`, borderRadius: 10, padding: "0 10px", fontFamily: F, fontSize: 14 }} />
          <button type="button" disabled={!otro.trim()} onClick={() => { onCambio({ tipo: "uso_interno", no_producto_motivo: "otro", no_producto_texto: otro.trim() }); setAbierto(false); setElegido(null); }} style={{ ...btnPeq, opacity: otro.trim() ? 1 : 0.5 }}>Vale</button>
        </div>
      )}
      <button type="button" onClick={() => { setAbierto(false); setElegido(null); }} style={{ background: "none", border: "none", fontFamily: F, fontSize: 12.5, color: C.mut, textDecoration: "underline", cursor: "pointer" }}>Cancelar</button>
    </div>
  );
}

// ---------- #249 · antes de dar de alta un producto nuevo: «¿Es alguno de estos?» y luego el código de barras ----------
// Una línea NUEVO no deja confirmar hasta que la trabajadora ha visto los parecidos y ha escaneado el código (o «No tiene código»).
const faltaComprobar = (l) => l.tipo === "venta" && l.emparejado === "nuevo" && !l.product_id && regaloDe(l) == null && numero(l.q) > 0 && !l.nuevo?.comprobado;
// #250: cómo está cada línea, en texto, para el chat de ayuda (lo que ve la trabajadora y lo que le falta contestar)
function lineaParaChat(l, aviso, avisoAsoc) {
  const titulo = l.nuevo?.nombre || l.producto?.nombre || l.descripcion || "línea sin nombre";
  const p = [titulo];
  if (l.descripcion && l.descripcion !== titulo) p.push(`en el papel: «${l.descripcion}»`);
  if (l.tipo !== "venta") { p.push(`no es producto (${l.no_producto_motivo || l.tipo || "otro"})`); return p.join(" · "); }
  const u = Number(l.unidades_por || 1), qn = numero(l.q), cant = Number(l.cant_doc);
  if (alPeso(l)) p.push(`al peso: ${fmt(l.q)} kg recibidos${l.cant_doc != null ? `, factura ${fmt(l.cant_doc)} kg` : ""}${importeNoCuadra(l) ? " · aviso «No cuadra con la factura»" : ""}`);
  else {
    if (l.cant_doc != null) p.push(`factura ${fmt(l.cant_doc)}${u > 1 + 1e-9 ? ` × ${fmt(u)} uds` : u < 1 - 1e-9 ? ` piezas (packs de ${packDe(u)})` : ""}${l.base_unit != null ? ` a ${dinero(l.base_unit)} €/ud sin IVA` : ""}`);
    p.push(`contadas ${l.q === "" ? "?" : l.q}`);
  }
  if (l.uds_doc != null && Math.abs(qn - Number(l.uds_doc)) > 1e-3) p.push(`en rojo: «El documento dice ${fmt(l.uds_doc)}»`);
  if (qn < 0 || Number(l.uds_doc) < 0) p.push("en negativo (devolución)");
  if (regaloDe(l) != null) p.push("regalo");
  else if (l.emparejado === "nuevo" && !l.product_id) p.push(l.nuevo?.comprobado ? "NUEVO: comprobado, se da de alta al confirmar" : "NUEVO");
  else if (l.producto) p.push(`asociado a «${l.producto.nombre}»${l.producto.pvp != null ? ` (se vende a ${dinero(l.producto.pvp)} €)` : ""}`);
  const pend = [];
  if (!l.producto && l.emparejado !== "nuevo") pend.push("«¿Qué producto es?»");
  if (faltaComprobar(l)) pend.push("«1 · Antes de darlo de alta: ¿es alguno de estos?» / escanear el código");
  if (l.emparejado === "propuesta" && l.producto) pend.push("«Lo he asociado por el nombre. ¿Es este producto?»");
  if (avisoAsoc) pend.push(`${avisoAsoc.motivos.join("; ")}. ¿Es el mismo producto?`);
  if (aviso?.tipo === "bulto") pend.push("«Parece un bulto… ¿Cuántas unidades trae?»");
  if (aviso?.tipo === "cambio") pend.push(`el coste por unidad pasa de ${dinero(aviso.actual)} € a ${dinero(aviso.nuevo)} € («Unidades por bulto» / «Sí, es correcto»)`);
  if (cajaPorContestar(l)) pend.push("«¿Se venden sueltas?»");
  if (l.cant_doc != null && !alPeso(l) && cant > 0 && qn > 0 && l.preg_no !== String(qn)) {
    if (u > 1 + 1e-9 && Math.abs(qn - cant) < 1e-6) pend.push("«¿Se vende el pack como 1 unidad?»");
    else if (Math.abs(u - 1) < 1e-9 && cant > qn && Number.isInteger(cant / qn) && cant / qn >= 2) pend.push(`«¿Se venden en packs de ${cant / qn}?»`);
  }
  if (decimalSinPeso(l)) pend.push("tiene decimales y va por unidades en la caja");
  if (pend.length) p.push(`pendiente: ${pend.join(" + ")}`);
  return p.join(" · ");
}
const resumenVistos = (lista) => (lista || []).map((p) => ({ id: p.id, nombre: p.nombre }));
function ListaParecidos({ nombre, descripcion, supplierId, recepcionId, onElegir, onNinguno, compacto, paso = "1 · Antes de darlo de alta: " }) {
  const [lista, setLista] = useState(null);
  const [regla, setRegla] = useState(undefined); // #297: undefined = mirando; null = nada; {tipo, producto, familia}
  useEffect(() => {
    let vivo = true;
    setRegla(undefined);
    fn("parecidos_nuevo", { nombre, descripcion, supplier_id: supplierId, recepcion_id: recepcionId })
      .then((r) => { if (vivo) setLista(r.productos || []); }).catch(() => vivo && setLista([]));
    if (supplierId) sb.rpc("recepcion_regla_alta", { p_supplier_id: supplierId, p_nombre: nombre || descripcion || "" }).then((r) => vivo && setRegla(r && r.tipo ? r : null)).catch(() => vivo && setRegla(null));
    else setRegla(null);
    return () => { vivo = false; };
  }, [nombre, descripcion, supplierId, recepcionId]);
  useEffect(() => { if (lista && !lista.length && regla === null) onNinguno([]); }, [lista, regla]); // eslint-disable-line react-hooks/exhaustive-deps
  if (lista === null || regla === undefined) return <Cargando texto="Buscando si ya lo tenemos…" />;
  if (regla) return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontFamily: F, fontSize: compacto ? 12.5 : 14, fontWeight: 700, color: "#6B4A0C" }}>{regla.tipo === "igual" ? "Ya lo tenemos: no se crea otro" : "Dulces variados sin sabor: no se dan de alta"}</div>
      <div style={{ fontFamily: F, fontSize: 12, color: "#6B4A0C" }}>{regla.tipo === "igual" ? `Este proveedor ya tiene «${regla.producto.nombre}». La línea va a ese producto.` : regla.tipo === "maestro" ? `Van al producto de stock «${regla.producto.nombre}» (no se vende en la caja; solo suma el stock).` : `Esta familia${regla.familia ? ` (${regla.familia})` : ""} todavía no tiene producto de stock. Quita esta línea del pedido o márcala como «No es un producto»; dirección lo crea.`}</div>
      {regla.producto && <button type="button" onClick={() => onElegir({ ...regla.producto, pvp: regla.tipo === "maestro" ? 0 : regla.producto.pvp })} style={{ ...btnDark, height: 48, background: C.grn, color: "#fff" }}>Vale, va a «{regla.producto.nombre}»</button>}
    </div>
  );
  if (!lista.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontFamily: F, fontSize: compacto ? 12.5 : 14, fontWeight: 700, color: "#6B4A0C" }}>{paso}¿es alguno de estos?</div>
      <div style={{ fontFamily: F, fontSize: 12, color: "#6B4A0C" }}>Son productos que ya tenemos con un nombre parecido. Si es uno de ellos, tócalo y no se crea nada nuevo.</div>
      {lista.map((p) => (
        <button key={p.id} type="button" onClick={() => onElegir(p)} style={{ textAlign: "left", background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "8px 12px", minHeight: 48, fontFamily: F, cursor: "pointer", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1 }}>
            <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: C.char }}>{p.nombre}</span>
            <span style={{ display: "block", fontSize: 11.5, color: C.mut }}>PVP {eur(p.pvp)}{p.barcode ? ` · ${p.barcode}` : " · sin código"}{p.proveedor ? ` · ${p.proveedor}` : ""}</span>
          </span>
          <span style={{ fontFamily: F, fontSize: 12.5, fontWeight: 700, color: "#1E6B3C" }}>Es este</span>
        </button>
      ))}
      <button type="button" onClick={() => onNinguno(resumenVistos(lista))} style={{ ...btnPeq, borderColor: "#B9AE9A", color: "#4A4236" }}>Ninguno es este: es nuevo</button>
    </div>
  );
}
// #249 (cambio de Javi, 01/12): primero el CÓDIGO, que es lo más fiable, y después los parecidos.
// 1) código (o «No tiene código») → si ya es de un producto, se asocia; 2) si no, «¿Es alguno de estos?»;
//    a) elige uno sin código → se asocia y al confirmar se le guarda el código pasado; b) elige uno con OTRO código → aviso y, si confirma,
//    se asocia sin tocar su código y queda para revisar; 3) ninguno → alta nueva con el código pasado.
// codigoAsoc: lo que el servidor hace con el código al confirmar ({ product_id, codigo, otro }).
const codigoAsoc = (p, codigo) => (codigo && p.barcode !== codigo ? { product_id: p.id, codigo, otro: p.barcode || null } : null);
function PasosNuevo({ nombre, descripcion, supplierId, recepcionId, saltarCodigo, inicial, onAsociar, onNuevo, compacto }) {
  const [paso, setPaso] = useState(saltarCodigo ? "parecidos" : "codigo");
  const [codigo, setCodigo] = useState(inicial?.codigo || "");
  const [sinCodigo, setSinCodigo] = useState(!!inicial?.sin_codigo);
  const [estado, setEstado] = useState("");
  const [existe, setExiste] = useState(null);
  const [dudoso, setDudoso] = useState(null); // producto elegido que tiene otro código
  useEffect(() => {
    setExiste(null);
    if (sinCodigo || !codigo || codigo.length < 8) { setEstado(""); return; }
    if (!eanOk(codigo)) { setEstado(codigo.length >= 13 || codigo.length === 8 ? "malo" : ""); return; }
    let vivo = true; setEstado("mirando");
    const t = setTimeout(() => fn("comprobar_codigo", { codigo }).then((r) => {
      if (!vivo) return;
      if (!r.valido) setEstado("malo"); else if (r.producto) { setEstado("existe"); setExiste(r.producto); } else setEstado("nuevo");
    }).catch(() => vivo && setEstado("")), 300);
    return () => { vivo = false; clearTimeout(t); };
  }, [codigo, sinCodigo]);
  const cod = sinCodigo ? null : codigo || null;
  const elegir = (p) => {
    if (cod && p.barcode && p.barcode !== cod) { setDudoso(p); return; }
    onAsociar(p, { codigo_asoc: codigoAsoc(p, cod) });
  };
  const titulo = { fontFamily: F, fontSize: compacto ? 12.5 : 14, fontWeight: 700, color: "#6B4A0C" };
  const enlace = { background: "none", border: "none", alignSelf: "flex-start", fontFamily: F, fontSize: 12.5, color: "#6B4A0C", textDecoration: "underline", cursor: "pointer", padding: 0 };
  if (paso === "codigo") return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={titulo}>1 · Antes de darlo de alta: pasa el código de barras</div>
      <div style={{ fontFamily: F, fontSize: 12, color: "#6B4A0C" }}>Con la pistola o la cámara. Si el producto no trae código, marca «No tiene código».</div>
      <CampoCodigo id={`pn-${nombre}`} codigo={codigo} setCodigo={setCodigo} sinCodigo={sinCodigo} setSinCodigo={setSinCodigo} estado={estado === "existe" ? "" : estado} />
      {existe && (
        <div style={{ ...card, padding: 12, border: `1.5px solid ${C.grn}` }}>
          <div style={{ fontFamily: F, fontSize: 13.5, fontWeight: 700, color: C.char }}>Este código ya es de «{existe.nombre}»</div>
          <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>PVP {eur(existe.pvp)}{existe.proveedor ? ` · ${existe.proveedor}` : ""}. No se crea nada nuevo: la línea va a ese producto.</div>
          <button type="button" onClick={() => onAsociar(existe, { aviso_codigo: existe.nombre })} style={{ ...btnDark, background: C.grn, color: "#fff" }}>Vale, asociarlo a ese producto</button>
        </div>
      )}
      {(sinCodigo || estado === "nuevo") && <button type="button" onClick={() => setPaso("parecidos")} style={{ ...btnDark, height: 48 }}>Seguir</button>}
    </div>
  );
  if (dudoso) return (
    <div style={{ ...card, padding: 12, border: `1.5px solid #C98A1B`, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontFamily: F, fontSize: 13.5, fontWeight: 700, color: C.char }}>Este producto tiene otro código ({dudoso.barcode}). ¿Seguro que es el mismo?</div>
      <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>«{dudoso.nombre}» · has pasado el {cod}. Lo normal es que NO sea el mismo (otro tamaño, envase nuevo o una promo). Si dices que sí, la línea va a ese producto, no se le cambia el código y dirección lo revisa.</div>
      <button type="button" onClick={() => onAsociar(dudoso, { codigo_asoc: codigoAsoc(dudoso, cod) })} style={{ ...btnDark, height: 48 }}>Sí, es el mismo</button>
      <button type="button" onClick={() => setDudoso(null)} style={{ ...btnPeq, borderColor: "#B9AE9A", color: "#4A4236" }}>No, volver a la lista</button>
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontFamily: F, fontSize: 12, color: C.mut }}>{cod ? `Código ${cod}: no está en la tienda.` : "Sin código."}</div>
      <ListaParecidos compacto={compacto} paso="2 · " nombre={nombre} descripcion={descripcion} supplierId={supplierId} recepcionId={recepcionId}
        onElegir={elegir} onNinguno={(v) => onNuevo({ codigo: cod, sin_codigo: sinCodigo, vistos: v })} />
      {!saltarCodigo && <button type="button" onClick={() => setPaso("codigo")} style={enlace}>Volver al código</button>}
    </div>
  );
}
function CompruebaNuevo({ l, supplierId, recepcionId, marcar, onCambio }) {
  const ya = !!(l.nuevo?.codigo || l.nuevo?.sin_codigo); // dado de alta con la ficha: ya tiene código o «No tiene código»
  return (
    <div style={{ background: "#FBF0DA", borderRadius: 12, padding: 10, display: "flex", flexDirection: "column", gap: 8, border: marcar ? `2px solid ${C.red}` : "none" }}>
      <PasosNuevo compacto saltarCodigo={ya} nombre={l.nuevo?.nombre || l.descripcion} descripcion={l.descripcion} supplierId={supplierId} recepcionId={recepcionId}
        onAsociar={(p, extra) => onCambio({ producto: { id: p.id, nombre: p.nombre, pvp: p.pvp }, product_id: p.id, emparejado: "ok", tipo: "venta", aviso_codigo: undefined, codigo_asoc: null, ...extra })}
        onNuevo={(r) => onCambio({ nuevo: { ...l.nuevo, comprobado: true, parecidos_vistos: r.vistos, ...(ya ? {} : { codigo: r.codigo, sin_codigo: r.sin_codigo }) } })} />
    </div>
  );
}

function Linea({ l, abono, manual, aviso, avisoAsoc, onCambio, onAsociar, marcar, normal, hijos = [], onAnadirExpo, onQuitar, supplierId, recepcionId }) {
  const dif = l.uds_doc != null && Math.abs(numero(l.q) - Number(l.uds_doc)) > 1e-3;
  const titulo = l.nuevo?.nombre || l.producto?.nombre || l.descripcion;
  // #164: una línea en negativo es una devolución: resta stock y siempre va a un producto que ya existe (nunca se da de alta)
  const devol = l.tipo === "venta" && (numero(l.q) < 0 || Number(l.uds_doc) < 0);
  const vr = l.variados || null; // #297
  const sinProducto = !vr && l.tipo === "venta" && !l.producto && (l.emparejado !== "nuevo" || (devol && !l.product_id));
  const borde = sinProducto && marcar ? `2.5px solid ${C.red}` : dif || (alPeso(l) && importeNoCuadra(l)) ? `1.5px solid ${C.red}` : sinProducto ? "1.5px solid #E0B94A" : `1px solid ${C.brdL}`;
  const regalo = regaloDe(l) != null;
  const u = Number(l.unidades_por || 1);
  const pack = u < 1 - 1e-9;
  // #31: si la cantidad puesta encaja con un caso claro, se pregunta cómo se vende
  const qn = numero(l.q), cant = Number(l.cant_doc);
  let pregunta = null;
  if (l.tipo === "venta" && l.cant_doc != null && !alPeso(l) && cant > 0 && qn > 0 && l.preg_no !== String(qn)) {
    if (u > 1 + 1e-9 && Math.abs(qn - cant) < 1e-6) pregunta = { txt: `¿Se vende el pack como 1 unidad? (la factura dice ${fmt(cant)} × ${fmt(u)} uds)`, u: 1 };
    else if (Math.abs(u - 1) < 1e-9 && cant > qn && Number.isInteger(cant / qn) && cant / qn >= 2) { const n = cant / qn; pregunta = { txt: `¿Se venden en packs de ${n}? (${fmt(cant)} piezas = ${fmt(qn)} packs)`, u: Math.round(1e6 / n) / 1e6 }; }
  }
  return (
    <div style={{ background: "#fff", borderRadius: 14, padding: "10px 12px", border: borde, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: F, fontSize: 14, fontWeight: 600, color: C.char }}>{titulo}{regalo ? <span style={{ ...chip("#EAF4EE", "#1E6B3C"), marginLeft: 6 }}>REGALO</span> : l.emparejado === "nuevo" && <span style={{ ...chip("#FBF0DA", "#7A5410"), marginLeft: 6 }}>NUEVO</span>}</div>
          {sinProducto && marcar && <div style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: "#A3362B" }}>Falta decir qué producto es</div>}
          {vr && <div style={{ fontFamily: F, fontSize: 12, color: vr.product_id ? "#1E6B3C" : "#6B4A0C", fontWeight: 600, background: vr.product_id ? "#EAF4EE" : "#FBF0DA", borderRadius: 10, padding: "6px 8px", marginTop: 4 }}>{vr.product_id ? <>Dulces variados sin sabor: van al producto de stock «{vr.nombre}». No se vende en la caja, solo suma el stock. No hay que dar de alta nada.</> : <>Dulces variados sin sabor{vr.familia ? ` (${vr.familia})` : ""}: todavía no hay producto de stock para esta familia. Se confirma el pedido sin sumar el stock de esta línea y Javi recibe un aviso para crearlo.</>}</div>}
          {regalo && <div style={{ fontFamily: F, fontSize: 12, color: "#1E6B3C" }}>Regalo: va al mismo producto{normal ? ` que «${normal.nuevo?.nombre || normal.producto?.nombre || normal.descripcion}»` : ""}, con coste 0.</div>}
          {!vr && !regalo && !devol && l.emparejado === "nuevo" && !l.product_id && l.nuevo?.auto && <div style={{ fontFamily: F, fontSize: 12, color: "#6B4A0C" }}>{l.nuevo?.comprobado ? <>Producto nuevo: se da de alta al confirmar{l.nuevo.sin_codigo ? " · sin código" : l.nuevo.codigo ? ` · ${l.nuevo.codigo}` : ""}</> : "No lo he encontrado en la tienda"}{l.precio_marcado != null ? ` (precio marcado ${eur(l.precio_marcado)})` : ""}. <button type="button" onClick={() => onAsociar("buscar")} style={{ ...btnDark, height: 48, marginTop: 8 }}>Ya existe</button></div>}
          {!vr && !regalo && l.emparejado === "nuevo" && !l.product_id && !l.nuevo?.auto && l.nuevo && <div style={{ fontFamily: F, fontSize: 12, color: "#6B4A0C" }}>PVP {eur(l.nuevo.pvp)}{l.nuevo.sin_codigo ? " · sin código" : l.nuevo.codigo ? ` · ${l.nuevo.codigo}` : ""} · se da de alta al confirmar. <button type="button" onClick={() => onAsociar("editar")} style={{ background: "none", border: "none", padding: 0, fontFamily: F, fontSize: 12, color: "#6B4A0C", textDecoration: "underline", cursor: "pointer" }}>Cambiar</button></div>}
          {l.codigo_asoc && Number(l.codigo_asoc.product_id) === Number(l.product_id) && <div style={{ fontFamily: F, fontSize: 12, color: l.codigo_asoc.otro ? "#8A5A00" : "#1E6B3C", fontWeight: 600 }}>{l.codigo_asoc.otro ? `Has pasado el código ${l.codigo_asoc.codigo} y este producto tiene el ${l.codigo_asoc.otro}: no se le cambia; dirección lo revisa.` : `Al confirmar se le guarda el código ${l.codigo_asoc.codigo} para reconocerlo la próxima vez.`}</div>}
          {l.aviso_codigo && l.product_id && <div style={{ fontFamily: F, fontSize: 12, color: "#1E6B3C", fontWeight: 600 }}>El código escaneado ya era de «{l.aviso_codigo}»: va a ese producto, no se crea nada.</div>}
          {l.descripcion && l.descripcion !== titulo && <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut }}>{l.via === "foto" ? "Leído: «" + l.descripcion + "»" : l.descripcion}</div>}
          {l.cant_doc != null && !alPeso(l) && <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut }}>Factura: {fmt(l.cant_doc)}{u > 1 ? ` × ${fmt(u)} uds` : ""}{pack ? ` piezas = ${fmt(udsDoc(l.cant_doc, u))} packs de ${packDe(u)}` : ""}{l.base_unit != null ? ` · ${eur(l.base_unit)}/${pack ? "pack" : "ud"} sin IVA` : ""}</div>}
          {l.expositor_de != null && <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut }}>Viene dentro de un expositor</div>}
          {devol && !abono && <div style={{ fontFamily: F, fontSize: 11.5, color: "#2F5C8F", fontWeight: 600 }}>Devolución dentro de esta factura: al confirmar se resta del stock</div>}
          {decimalSinPeso(l) && <div style={{ fontFamily: F, fontSize: 11.5, color: "#A3362B", fontWeight: 600 }}>Este producto va por unidades en la caja: no admite decimales. Pon unidades enteras o avisa a dirección para que lo pase a «al peso».{redondeoCerca(l) != null && <> <button type="button" onClick={() => onCambio({ q: String(redondeoCerca(l)) })} style={{ ...btnPeq, height: 34, padding: "0 10px", marginTop: 6, borderColor: "#A3362B", color: "#A3362B" }}>¿Son {redondeoCerca(l)}? Poner {redondeoCerca(l)}</button></>}</div>}
          {dif && <div style={{ fontFamily: F, fontSize: 11.5, color: "#A3362B", fontWeight: 600 }}>El documento dice {fmt(l.uds_doc)}{alPeso(l) ? " kg" : ""}</div>}
        </div>
        {l.tipo === "venta" && (alPeso(l) ? (
          <label style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, fontFamily: F, fontSize: 11, color: C.mut, flexShrink: 0 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <input aria-label={`Kilos de ${titulo}`} inputMode="decimal" value={l.q} onChange={(e) => onCambio({ q: e.target.value })} onFocus={(e) => e.target.select()}
                style={{ width: 70, height: 44, boxSizing: "border-box", textAlign: "center", border: `1px solid ${C.brdL}`, borderRadius: 10, fontFamily: F, fontSize: 17, fontWeight: 700, color: C.char }} />
              <span style={{ fontFamily: F, fontSize: 14, fontWeight: 700, color: C.char }}>kg</span>
            </span>
            kilos recibidos
          </label>
        ) : <Cantidad valor={l.q} etiqueta={titulo} neg={!!abono || devol} onCambio={(v) => onCambio({ q: v })} />)}
      </div>
      {l.tipo === "venta" && alPeso(l) && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, alignItems: "end", background: importeNoCuadra(l) ? "#FBEAE7" : "#F7F2E9", borderRadius: 12, padding: "8px 10px" }}>
          <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut }}>Kilos factura<div style={{ fontSize: 16, fontWeight: 700, color: C.char }}>{fmt(kgFactura(l))} kg</div></div>
          <label style={{ fontFamily: F, fontSize: 11.5, color: C.mut }}>€/kg sin IVA
            <input inputMode="decimal" aria-label={`Precio por kilo sin IVA de ${titulo}`} value={l.coste_txt ?? (l.base_unit != null ? dineroSube(l.base_unit) : "")} onChange={(e) => onCambio({ coste_txt: e.target.value })} onFocus={(e) => e.target.select()} placeholder="0,00"
              style={{ display: "block", width: "100%", boxSizing: "border-box", height: 40, marginTop: 2, textAlign: "center", border: `1.5px solid ${l.coste_txt != null && l.base_unit != null && Math.abs(numero(l.coste_txt) - Number(l.base_unit)) > 0.0005 ? C.grn : C.brd}`, borderRadius: 10, fontFamily: F, fontSize: 16, fontWeight: 700, color: C.char, background: "#fff" }} />
          </label>
          <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, textAlign: "right" }}>Importe<div style={{ fontSize: 16, fontWeight: 700, color: C.char }}>{eur(importeLinea(l))}</div></div>
          {importeNoCuadra(l) && <div style={{ gridColumn: "1 / -1", fontFamily: F, fontSize: 12, fontWeight: 700, color: "#A3362B" }}>No cuadra con la factura: la línea dice {eur(l.importe_doc)}. Revisa el precio por kilo.</div>}
          {l.coste_txt != null && l.base_unit != null && Math.abs(numero(l.coste_txt) - Number(l.base_unit)) > 0.0005 && <div style={{ gridColumn: "1 / -1", fontFamily: F, fontSize: 12, color: "#1E6B3C" }}>Corregido (se había leído {dineroSube(l.base_unit)} €/kg). Al confirmar, este es el coste que va a la caja.</div>}
        </div>
      )}
      {!vr && !devol && faltaComprobar(l) && <CompruebaNuevo key={`cn-${l.nuevo?.nombre || l.descripcion}`} l={l} supplierId={supplierId} recepcionId={recepcionId} marcar={marcar} onCambio={onCambio} />}
      {avisoAsoc && <AvisoAsociacion l={l} aviso={avisoAsoc} marcar={marcar} onCambio={onCambio} onAsociar={onAsociar} />}
      {aviso && <AvisoCoste l={l} aviso={aviso} marcar={marcar} onCambio={onCambio} />}
      {cajaPorContestar(l) && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", background: "#FBF0DA", borderRadius: 12, padding: "8px 10px", fontFamily: F, fontSize: 12.5, color: "#6B4A0C", border: marcar ? `2px solid ${C.red}` : "none" }}>
          <span style={{ flex: "1 1 200px", fontWeight: 600 }}>La factura pone «{l.descripcion}»: lo he contado como {fmt(l.cant_doc)} {Number(l.cant_doc) === 1 ? "caja" : "cajas"} de {fmt(l.uds_de_descripcion)} = {fmt(udsDoc(l.cant_doc, l.uds_de_descripcion))} unidades sueltas{l.base_unit != null ? ` a ${eur(l.base_unit)}/ud sin IVA` : ""}. ¿Se venden sueltas?</span>
          <button type="button" onClick={() => onCambio({ caja_ok: "sueltas" })} style={{ ...btnPeq, height: 36, padding: "0 12px" }}>Sí, sueltas</button>
          <button type="button" onClick={() => onCambio({ ...cambioUds(l, 1), caja_ok: "pack" })} style={{ ...btnPeq, height: 36, padding: "0 12px" }}>No, el paquete es 1</button>
        </div>
      )}
      {pregunta && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", background: "#FBF0DA", borderRadius: 12, padding: "8px 10px", fontFamily: F, fontSize: 12.5, color: "#6B4A0C" }}>
          <span style={{ flex: "1 1 180px", fontWeight: 600 }}>{pregunta.txt}</span>
          <button type="button" onClick={() => onCambio({ ...cambioUds(l, pregunta.u), q: l.q })} style={{ ...btnPeq, height: 36, padding: "0 12px" }}>Sí</button>
          <button type="button" onClick={() => onCambio({ preg_no: String(qn) })} style={{ ...btnPeq, height: 36, padding: "0 12px" }}>No, han faltado</button>
        </div>
      )}
      {l.tipo === "venta" && l.cant_doc != null && !alPeso(l) && !regalo && <ComoSeVende l={l} onCambio={onCambio} />}
      {manual && l.tipo === "venta" && l.emparejado !== "nuevo" && !alPeso(l) && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: F, fontSize: 12.5, color: C.mut }}>
          Coste (sin IVA)
          <input inputMode="decimal" value={l.coste_txt ?? ""} onChange={(e) => onCambio({ coste_txt: e.target.value })} placeholder={l.coste_ref != null ? fmt(l.coste_ref) : "0,00"} style={{ width: 80, height: 36, textAlign: "center", border: `1px solid ${C.brd}`, borderRadius: 10, fontFamily: F, fontSize: 15 }} aria-label="Coste sin IVA" />
        </label>
      )}
      {sinProducto && (
        <div style={{ background: "#FBF0DA", borderRadius: 12, padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontFamily: F, fontSize: 12.5, fontWeight: 700, color: "#6B4A0C" }}>¿Qué producto es?</div>
          {(l.nuevo?.candidatos || []).slice(0, 3).map((c) => (
            <button key={c.id} type="button" onClick={() => onCambio({ producto: { id: c.id, nombre: c.nombre, pvp: c.pvp }, product_id: c.id, emparejado: "ok" })} style={{ ...btnPeq, justifyContent: "flex-start", borderColor: C.grn, color: "#1E6B3C", textAlign: "left" }}>{c.nombre}</button>
          ))}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button type="button" onClick={() => onAsociar("buscar")} style={btnPeq}>Buscar otro</button>
            {!devol && !abono && <button type="button" onClick={() => onAsociar("nuevo")} style={btnPeq}>Es nuevo</button>}
          </div>
        </div>
      )}
      {!vr && regaloDe(l) == null && !l.expositor_de && <NoEsProducto l={l} onCambio={onCambio} hijos={hijos} onAnadirExpo={onAnadirExpo} onQuitar={onQuitar} />}
      {!vr && l.emparejado === "propuesta" && l.producto && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: F, fontSize: 12, color: "#6B4A0C" }}>
          <span style={{ flex: 1 }}>Lo he asociado por el nombre. ¿Es este producto?</span>
          <button type="button" onClick={() => onCambio({ emparejado: "ok" })} style={{ ...btnPeq, height: 36, padding: "0 10px" }}>Sí</button>
          <button type="button" onClick={() => onAsociar("buscar")} style={{ ...btnPeq, height: 36, padding: "0 10px" }}>Cambiar</button>
        </div>
      )}
    </div>
  );
}

// ---------- revisar y confirmar ----------
function Revisar({ datos, onHecho, onVolver, onAnadirHoja }) {
  const { recepcion: rec, proveedor: prov } = datos;
  const manual = rec.via === "manual";
  const [lineas, setLineas] = useState(() => (datos.lineas || []).map((l) => ({ ...l, via: rec.via, q: fmt(l.uds_confirmadas ?? l.uds_doc ?? 0) })));
  // #297: variados sin sabor → maestro de su familia (o sin maestro: sin stock y aviso a Javi)
  const supplierRegla = prov?.supplier_id ?? rec.supplier_id;
  const descsRegla = (datos.lineas || []).map((l) => l.descripcion || "").join("\u0001");
  useEffect(() => {
    if (!supplierRegla || !descsRegla) return;
    let vivo = true;
    const descs = (datos.lineas || []).map((l) => l.descripcion || "");
    sb.rpc("recepcion_variados_lineas", { p_supplier_id: supplierRegla, p_descripciones: descs }).then((r) => {
      if (!vivo || !Array.isArray(r) || !r.some(Boolean)) return;
      setLineas((ls) => ls.map((l) => {
        const k = descs.indexOf(l.descripcion || "");
        const v = k >= 0 && l.descripcion ? r[k] : null;
        if (!v || !aplicaVariados(l) || regaloDe(l) != null) return l;
        if (!v.product_id && numero(l.q) < 0) return l; // devolución de una familia sin maestro: se deja como venga
        return { ...l, ...cambioVariados(l, v) };
      }));
    }).catch(() => {});
    return () => { vivo = false; };
  }, [rec.id, supplierRegla, descsRegla]); // eslint-disable-line react-hooks/exhaustive-deps
  const [panel, setPanel] = useState(null); // {modo:'buscar'|'nuevo'|'anadir', idx}
  const [detalleAbierto, setDetalleAbierto] = useState(!(prov && prov.revision === false) || manual);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(datos.aviso || "");
  // #229: otra recepción del mismo proveedor con el mismo importe y fecha (±2 días): puede ser el mismo pedido subido dos veces
  const [parecidas, setParecidas] = useState([]);
  const [unificando, setUnificando] = useState(false);
  useEffect(() => {
    if (rec.estado !== "por_revisar") return;
    let vivo = true;
    sb.rpc("recepcion_parecidas", { p_id: rec.id }).then((r) => { if (vivo && Array.isArray(r)) setParecidas(r); }).catch(() => {});
    return () => { vivo = false; };
  }, [rec.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // factura y forma de pago (#24, #26)
  const conFactura = hoyMadrid() >= FACTURAS_DESDE;
  const [facImporte, setFacImporte] = useState(rec.total != null ? dinero(rec.total) : "");
  const [sinImporte, setSinImporte] = useState(false);
  const [pago, setPago] = useState(null);
  const [pagoAuto, setPagoAuto] = useState(false);
  const [numFac, setNumFac] = useState(rec.doc_numero || ""); // #50
  // #66: si el documento no trae número, sale ya puesto el código automático (siglas + DDMMAA del día de llegada)
  const [autoCod, setAutoCod] = useState(rec.doc_numero_generado ? rec.doc_numero || "" : "");
  useEffect(() => {
    if (rec.doc_numero) return;
    const dia = rec.llegada_en ? new Date(rec.llegada_en).toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" }) : hoyMadrid();
    let vivo = true;
    sb.rpc("recepcion_codigo_generar", { p_rec: rec.id, p_prov: rec.proveedor, p_dia: dia }).then((c) => {
      if (!vivo || typeof c !== "string" || !c) return;
      setAutoCod(c);
      setNumFac((n) => n.trim() ? n : c);
    }).catch(() => {});
    return () => { vivo = false; };
  }, [rec.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const numEsAuto = !!autoCod && numFac.trim() === autoCod;
  const [modoProv, setModoProv] = useState(null);
  useEffect(() => {
    sb.select("proveedor_pago_defecto", "select=nombre,pago,modo").then((r) => {
      const d = (r || []).find((x) => claveProv(x.nombre) === claveProv(rec.proveedor) || (prov?.nombre && claveProv(x.nombre) === claveProv(prov.nombre)));
      setModoProv(d?.modo || null);
      const dp = d?.pago === "tarjeta" ? "banco" : d?.pago;
      if (dp && ETQ_PAGO[dp]) { setPago((p) => p ?? dp); setPagoAuto(true); }
    }).catch(() => {});
  }, [rec.proveedor, prov?.nombre]);
  const facImporteN = importeNum(facImporte);
  // #31: lo que se cambia en una línea normal (producto, cómo se vende) lo sigue su línea de regalo
  const cambiar = (i, cambio) => setLineas((ls) => {
    const orden = ls[i]?.orden;
    return ls.map((l, k) => {
      if (k === i) return { ...l, ...cambio };
      if (orden == null || regaloDe(l) !== Number(orden)) return l;
      let c = {};
      if ("product_id" in cambio || "producto" in cambio) c = { producto: cambio.producto ?? null, product_id: cambio.product_id ?? null, ...(cambio.producto || cambio.product_id ? { emparejado: "ok" } : {}) };
      if ("tipo" in cambio) c.tipo = cambio.tipo;
      if ("unidades_por" in cambio) c = { ...c, ...cambioUds(l, cambio.unidades_por) };
      return { ...l, ...c };
    });
  });
  const [marcar, setMarcar] = useState(false);
  // #164: abono / devolución del proveedor. Se detecta si el total viene en negativo o TODAS las líneas con unidades van en negativo
  // (mezcladas con total positivo = factura normal: las negativas ya están en el total)
  const [abono, setAbono] = useState(() => {
    const ls = (datos.lineas || []).map((l) => Number(l.uds_confirmadas ?? l.uds_doc ?? 0)).filter((n) => n !== 0);
    return (rec.total != null && Number(rec.total) < 0) || (ls.length > 0 && ls.every((n) => n < 0));
  });
  // #164: un documento con total positivo o con líneas que entran NO es un abono aparte (la devolución va dentro de la factura)
  const docPositivo = () => (rec.total != null && Number(rec.total) > 0) || (datos.lineas || []).some((l) => Number(l.uds_doc ?? 0) > 0);
  const AVISO_ABONO = "Este documento tiene total positivo o trae productos que entran.\n\nSi la devolución viene dentro de la misma factura, NO es un abono: déjalo sin marcar. Lo que entra suma stock y las líneas en negativo (devolución) lo restan.\n\nMárcalo como abono solo si es un documento aparte en el que TODO se devuelve. Al marcarlo, todas las cantidades y el importe pasan a negativo.\n\n¿Seguro que es un abono aparte?";
  const cambiarAbono = (on) => {
    if (on && docPositivo() && !window.confirm(AVISO_ABONO)) return;
    setAbono(on);
    setLineas((ls) => ls.map((l) => { const n = numero(l.q); return n === 0 ? l : { ...l, q: fmt(on ? -Math.abs(n) : Math.abs(n)) }; }));
    setFacImporte((f) => { const n = importeNum(f); return Number.isFinite(n) && n !== 0 ? dinero(on ? -Math.abs(n) : Math.abs(n)) : f; });
  };
  // #139: coste actual de los productos de la recepción, para detectar saltos grandes
  const [costes, setCostes] = useState({});
  const idsClave = [...new Set(lineas.map((l) => l.product_id).filter((x) => x != null))].sort().join(",");
  useEffect(() => {
    if (!idsClave) return;
    let vivo = true;
    sb.rpc("recepcion_costes_actuales", { p_ids: idsClave.split(",").map(Number) }).then((r) => {
      if (!vivo || !Array.isArray(r)) return;
      setCostes((c) => { const m = { ...c }; for (const x of r) m[x.product_id] = Number(x.coste); return m; });
    }).catch(() => {});
    return () => { vivo = false; };
  }, [idsClave]);
  // #233: nombre y precio de venta de los productos asociados, para avisar si no encajan con la línea
  const [fichas, setFichas] = useState({});
  useEffect(() => {
    if (!idsClave) return;
    let vivo = true;
    const ids = idsClave.split(",").map(Number);
    Promise.all([sb.rpc("recepcion_productos_ficha", { p_ids: ids }), sb.rpc("recepcion_asoc_confirmadas", { p_ids: ids }).catch(() => [])]).then(([r, oks]) => {
      if (!vivo || !Array.isArray(r)) return;
      const ok = new Map();
      for (const x of Array.isArray(oks) ? oks : []) { if (!ok.has(x.product_id)) ok.set(x.product_id, new Set()); ok.get(x.product_id).add(claveProv(x.descripcion)); }
      setFichas((c) => { const m = { ...c }; for (const x of r) m[x.product_id] = { nombre: x.nombre, pvp: x.pvp, ok: ok.get(x.product_id) || new Set() }; return m; });
    }).catch(() => {});
    return () => { vivo = false; };
  }, [idsClave]);
  const avisos = lineas.map((l) => avisoCoste(l, costes));
  const listaAviso = lineas.filter((l, i) => avisos[i]);
  const avisosAsoc = lineas.map((l) => (l.variados ? null : avisoAsociacion(l, fichas)));
  const listaAsoc = lineas.filter((l, i) => avisosAsoc[i]);
  // #250: lo que ve el chat de ayuda de este pedido
  const textosChat = lineas.map((l, i) => lineaParaChat(l, avisos[i], avisosAsoc[i]));
  const lineasChat = lineas.map((l, i) => ({ k: String(l.id ?? l.k ?? `n${i}`), texto: textosChat[i], etiqueta: `${l.nuevo?.nombre || l.producto?.nombre || l.descripcion || "Línea sin nombre"}${textosChat[i].includes("pendiente:") ? " (pregunta algo)" : ""}`.slice(0, 80) }));
  const contextoChat = () => ({
    pantalla: abono ? "Revisar el pedido (abono)" : "Revisar el pedido", recepcion_id: rec.id, proveedor: rec.proveedor, via: rec.via, abono: !!abono,
    documento: [tipoDoc(rec.doc_tipo), rec.doc_numero ? `nº ${rec.doc_numero}${rec.doc_numero_generado ? " (código interno)" : ""}` : null, rec.doc_fecha ? fechaDoc(rec.doc_fecha) : null].filter(Boolean).join(" · ") || null,
    total: facImporte || null, aviso: msg || null, repetido: parecidas.length > 0,
    lineas: textosChat.slice(0, 80), lineas_cortadas: textosChat.length > 80 ? textosChat.length : null,
  });
  const listaPend = lineas.filter((l) => l.tipo === "venta" && !l.producto && (abono || numero(l.q) < 0 ? numero(l.q) !== 0 && !l.product_id : l.emparejado !== "nuevo" && numero(l.q) > 0));
  const pendientes = listaPend.length;
  const difs = lineas.filter((l) => l.uds_doc != null && Math.abs(numero(l.q) - Number(l.uds_doc)) > 1e-3).length;
  const total = lineas.filter((l) => l.tipo === "venta").reduce((s, l) => s + numero(l.q), 0);
  // Suma de líneas (importe de cada línea, que ya lleva el descuento; si se ha corregido el precio, cantidad × precio) frente al total sin IVA del documento
  const conPrecio = lineas.filter((l) => l.cant_doc != null && precioKg(l) != null);
  const sumaLineas = !manual && conPrecio.length ? Math.round(conPrecio.reduce((s, l) => s + (l.importe_doc != null && (l.coste_txt == null || l.coste_txt === "") ? Number(l.importe_doc) : Number(l.cant_doc) * Number(l.unidades_por || 1) * precioKg(l)), 0) * 100) / 100 : null;

  const anadir = (p, expo) => {
    setLineas((ls) => [...ls, { id: null, k: `x${Date.now()}${ls.length}`, via: rec.via, descripcion: p.nombre, producto: p, product_id: p.id, tipo: "venta", emparejado: "ok", anadida: true, q: "1", coste_ref: p.coste != null ? Math.round(p.coste * 100) / 100 : null, ...(expo != null ? { expositor_de: expo } : {}) }]);
    setPanel(null);
  };
  const unificar = async (p) => {
    setUnificando(true); setMsg("");
    try {
      const r = await sb.rpc("recepcion_unificar", { p_id: rec.id, p_con: p.id });
      if (r?.confirmada) { window.alert(r.aviso || "Hecho: era el mismo pedido. No se ha sumado nada."); onVolver(true); return; }
      const n = r?.doc_numero;
      if (n && !r.doc_numero_generado) setNumFac((x) => (!x.trim() || x.trim() === autoCod ? n : x));
      setParecidas((ps) => ps.filter((x) => x.id !== p.id));
      setMsg(r.aviso || "Hecho: he quitado la otra copia.");
    } catch (e) { setMsg((e.message || "No se ha podido unificar").replace(/^RPC \S+: \d+ /, "").replace(/^.*"message":"([^"]+)".*$/, "$1")); }
    setUnificando(false);
  };
  const confirmar = async () => {
    if (parecidas.length) { setMsg("Antes de confirmar, contesta arriba si es el mismo pedido que la otra recepción."); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (pendientes) { setMsg(`Falta decir qué producto es: ${listaPend.map((l) => l.descripcion || "línea sin nombre").join(", ")}`); setMarcar(true); setDetalleAbierto(true); return; }
    const listaNuevos = abono ? [] : lineas.filter(faltaComprobar);
    if (listaNuevos.length) { setMsg(`Productos nuevos sin comprobar: ${listaNuevos.map((l) => l.nuevo?.nombre || l.descripcion || "línea sin nombre").join(", ")}. Mira si es alguno de los parecidos y, si no, escanea su código (o «No tiene código»)`); setMarcar(true); setDetalleAbierto(true); return; }
    if (listaAsoc.length) { setMsg(`Falta contestar si es el mismo producto: ${listaAsoc.map((l) => l.descripcion || l.producto?.nombre || "línea sin nombre").join(", ")}`); setMarcar(true); setDetalleAbierto(true); return; }
    const listaCaja = lineas.filter(cajaPorContestar);
    if (listaCaja.length) { setMsg(`Falta contestar si se venden sueltas: ${listaCaja.map((l) => l.descripcion || "línea sin nombre").join(", ")}`); setMarcar(true); setDetalleAbierto(true); return; }
    if (listaAviso.length) { setMsg(`Falta contestar si son correctas las unidades de: ${listaAviso.map((l) => l.producto?.nombre || l.descripcion || "línea sin nombre").join(", ")}`); setMarcar(true); setDetalleAbierto(true); return; }
    const conDecimales = lineas.filter(decimalSinPeso);
    if (conDecimales.length) { setMsg(`Van por unidades en la caja y no admiten decimales: ${conDecimales.map((l) => `${l.nuevo?.nombre || l.producto?.nombre || l.descripcion} (${l.q})`).join(", ")}. Pon unidades enteras o avisa a dirección para que lo pase a «al peso»`); setMarcar(true); setDetalleAbierto(true); return; }
    if (!lineas.some((l) => (abono ? numero(l.q) < 0 : numero(l.q) > 0))) { setMsg(abono ? "No hay nada que devolver: pon las unidades en negativo" : "No hay nada que recepcionar"); return; }
    if (abono && lineas.some((l) => numero(l.q) > 0)) { setMsg("En un abono todas las cantidades van en negativo"); return; }
    // #164: líneas positivas y negativas mezcladas = factura normal (las negativas restan stock); solo si TODO va en negativo es un abono aparte
    if (!abono && !lineas.some((l) => l.tipo === "venta" && numero(l.q) > 0) && lineas.some((l) => numero(l.q) < 0)) { setMsg("Todas las cantidades van en negativo: marca el documento como «Abono / devolución»"); return; }
    if (abono && docPositivo() && !window.confirm("Has marcado «Abono / devolución», pero el documento tiene total positivo o trae productos que entran. Si confirmas así, se RESTA el stock de todas las líneas y la factura queda en negativo.\n\n¿Seguro que es un abono aparte?")) return;
    if (abono && Number.isFinite(facImporteN) && facImporteN > 0 && !sinImporte) { setMsg("El importe de un abono va en negativo (dinero a favor de Recao)"); return; }
    if (conFactura && !pago) { setMsg("Elige cómo se ha pagado la factura"); return; }
    if (conFactura && !sinImporte && !(Number.isFinite(facImporteN) && facImporteN !== 0)) { setMsg("Pon el importe total de la factura o marca «No sé el importe»"); return; }
    if (!numFac.trim()) { setMsg("Pon el número de factura o albarán. Si el papel no lo trae, deja el código automático"); return; }
    // #52: el coste de un expositor se reparte entre lo que trae, en proporción al precio de venta de cada producto
    const costeExpo = new Map();
    for (const e of lineas.filter((x) => x.tipo !== "venta" && x.no_producto_motivo === "expositor" && x.orden != null)) {
      const hs = lineas.filter((x) => x.expositor_de != null && Number(x.expositor_de) === Number(e.orden) && numero(x.q) > 0);
      if (!hs.length) continue;
      const pvpDe = (x) => Number(x.nuevo?.pvp ?? x.producto?.pvp ?? 0);
      const falta = hs.find((x) => !(pvpDe(x) > 0));
      if (falta) { setMsg(`Falta el precio de venta de «${falta.nuevo?.nombre || falta.producto?.nombre || falta.descripcion}» para repartir el coste del expositor`); return; }
      const importe = e.importe_doc != null ? Number(e.importe_doc) : Number(e.cant_doc || 1) * Number(e.unidades_por || 1) * Number(e.base_unit || 0);
      if (!(importe > 0)) { setMsg(`No sé el importe del expositor «${e.descripcion}»: no puedo repartir su coste`); return; }
      const peso = hs.reduce((t, x) => t + numero(x.q) * pvpDe(x), 0);
      for (const x of hs) costeExpo.set(x.id ?? x.k, subeCent(importe * pvpDe(x) / peso));
    }
    setBusy(true); setMsg("");
    try {
      // #24: importe y forma de pago se guardan antes; al confirmar, la factura se crea sola en «Facturas»
      if (conFactura) await sb.rpc("recepcion_factura_preparar", { p_id: rec.id, p_pago: pago, p_importe: sinImporte ? null : Math.round(facImporteN * 100) / 100, p_sin_importe: sinImporte, p_numero: numEsAuto ? null : numFac.trim() || null });
      // #164: un abono se confirma en su propia función (no da de alta productos ni toca costes); resta stock solo si se ha dicho
      const r = abono ? await sb.fn("recepcion-abono", { id: rec.id, restar_stock: true, lineas: lineas.map((l) => ({ id: l.id || undefined, product_id: l.product_id ?? l.producto?.id ?? null, uds_confirmadas: numero(l.q), tipo: l.tipo, descripcion: l.descripcion })) }) : await fn("confirmar", {
        id: rec.id,
        lineas: lineas.map((l) => { const ce = costeExpo.get(l.id ?? l.k); return { id: l.id || undefined, product_id: l.product_id ?? l.producto?.id ?? null, uds_confirmadas: numero(l.q), tipo: l.tipo, no_producto_motivo: l.tipo !== "venta" ? (l.no_producto_motivo || "otro") : null, no_producto_texto: l.tipo !== "venta" ? l.no_producto_texto || null : null, expositor_de: l.expositor_de ?? undefined, unidades_por: l.unidades_por, descripcion: l.descripcion, nuevo: l.emparejado === "nuevo" && !l.product_id ? (ce != null ? { ...l.nuevo, coste: ce } : l.nuevo) : undefined, coste_sin_iva: ce != null && l.emparejado !== "nuevo" ? ce : l.emparejado === "nuevo" ? undefined : l.coste_txt ? subeCent(numero(l.coste_txt)) : manual && l.coste_ref != null ? l.coste_ref : undefined }; }),
      });
      // #249: códigos pasados al asociar a un parecido: sin código → se le guarda; con otro → queda para revisar
      const conCodigo = abono ? [] : lineas.filter((l) => l.codigo_asoc && Number(l.codigo_asoc.product_id) === Number(l.product_id ?? l.producto?.id)).map((l) => ({ product_id: Number(l.codigo_asoc.product_id), codigo: l.codigo_asoc.codigo, descripcion: l.descripcion || null }));
      if (conCodigo.length) { try { await sb.rpc("recepcion_codigos_asociados", { p_recepcion_id: rec.id, p_items: conCodigo }); } catch (e) { console.error("códigos asociados", e); } }
      // #164: devolución dentro de una factura normal (líneas en negativo): después de confirmar se resta su stock
      if (!abono && lineas.some((l) => l.tipo === "venta" && numero(l.q) < 0)) {
        try {
          const d = await sb.fn("recepcion-abono", { accion: "devoluciones", id: rec.id });
          if (d?.errores?.length && r?.stock) r.stock = { ...r.stock, aplicado: false, errores: [...(r.stock.errores || []), ...d.errores] };
        } catch (e) { if (r?.stock) r.stock = { ...r.stock, aplicado: false, errores: [...(r.stock.errores || []), `Devoluciones: ${e.message || "no se ha podido restar el stock"}`] }; }
      }
      if (conFactura) { try { const fs = await sb.select("facturas_proveedores", `select=id,importe,tipo_pago&recepcion_id=eq.${rec.id}`); r.factura = fs[0] || { error: true }; } catch { /* la factura se ve en «Facturas» */ } }
      onHecho(r);
    } catch (e) { setMsg((e.message || "No se ha podido confirmar").replace(/^RPC \S+: \d+ /, "").replace(/^.*"message":"([^"]+)".*$/, "$1")); }
    setBusy(false);
  };
  const descartar = async () => {
    if (!window.confirm("¿Descartar este pedido? No se suma nada.")) return;
    try { await fn("descartar", { id: rec.id }); onVolver(true); } catch (e) { setMsg(e.message); }
  };

  if (panel?.modo === "buscar" || panel?.modo === "anadir") return (
    <div style={{ padding: "18px 16px" }}>
      <Buscador supplierId={prov?.supplier_id} titulo={panel.modo === "anadir" ? (panel.expo != null ? "¿Qué trae el expositor?" : `Añadir de ${rec.proveedor}`) : "¿Qué producto es?"} permitirNuevo
        onCerrar={() => setPanel(null)}
        onNuevo={(q, codigo) => setPanel({ modo: "nuevo", idx: panel.modo === "anadir" ? null : panel.idx, nombre: q, codigo, expo: panel.expo })}
        onElegir={(p) => { if (panel.modo === "anadir") anadir(p, panel.expo); else { cambiar(panel.idx, { producto: p, product_id: p.id, emparejado: "ok", tipo: "venta" }); setPanel(null); } }} />
    </div>
  );
  if (panel?.modo === "nuevo" || panel?.modo === "editar") {
    const l = panel.idx != null ? lineas[panel.idx] : null;
    // #249: «Es nuevo» primero pide el código y luego enseña los parecidos que ya tenemos
    const nombreBusca = panel.modo === "nuevo" ? (panel.nombre || (l ? l.nuevo?.nombre || l.descripcion : "")) : "";
    if (panel.modo === "nuevo" && nombreBusca && !panel.vistos) return (
      <div style={{ padding: "18px 16px", display: "flex", flexDirection: "column", gap: 10, maxWidth: 540, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ fontFamily: SF, fontSize: 19, color: C.char }}>Producto nuevo</div>
          <button type="button" onClick={() => setPanel(null)} style={{ ...btnPeq, height: 38 }}>Volver</button>
        </div>
        <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>«{nombreBusca}»</div>
        <PasosNuevo nombre={nombreBusca} descripcion={l?.descripcion} supplierId={prov?.supplier_id ?? rec.supplier_id} recepcionId={rec.id} inicial={{ codigo: panel.codigo }}
          onAsociar={(p, extra) => { if (l) { cambiar(panel.idx, { producto: { id: p.id, nombre: p.nombre, pvp: p.pvp }, product_id: p.id, emparejado: "ok", tipo: "venta", nuevo: null, aviso_codigo: undefined, codigo_asoc: null, ...extra }); setPanel(null); } else { anadir({ ...p }, panel.expo); if (extra?.codigo_asoc) setLineas((ls) => ls.map((x, k) => (k === ls.length - 1 ? { ...x, codigo_asoc: extra.codigo_asoc } : x))); } }}
          onNuevo={(r) => setPanel((x) => (x ? { ...x, vistos: r.vistos, codigo: r.codigo || "", sin_codigo: r.sin_codigo } : x))} />
      </div>
    );
    const inicial = l?.nuevo && !l.nuevo.auto && l.nuevo.pvp != null
      ? { ...l.nuevo, unidades: numero(l.q) }
      : { codigo: panel.codigo || "", sin_codigo: !!panel.sin_codigo, nombre: panel.nombre || (l ? (l.nuevo?.nombre || l.descripcion) : ""), unidades: l ? numero(l.q) || null : null, coste: l?.base_unit ?? null, marcado: l?.precio_marcado != null ? true : null, precio_marcado: l?.precio_marcado ?? null };
    return (
      <FichaProducto modo="pedido" recepcion={rec} proveedor={prov || { nombre: rec.proveedor, supplier_id: rec.supplier_id }} inicial={inicial}
        onCerrar={() => setPanel(null)}
        onListo={(r) => {
          if (r.nuevo) {
            const n = r.nuevo;
            // #249: ya ha visto los parecidos (aquí o en la línea) y la ficha obliga a escanear el código o marcar «No tiene código»
            const vistos = panel.vistos ?? (panel.modo === "editar" && l?.nuevo?.comprobado ? l.nuevo.parecidos_vistos || [] : null);
            const cambio = { emparejado: "nuevo", nuevo: { ...n, ...(vistos ? { comprobado: true, parecidos_vistos: vistos } : {}) }, producto: null, product_id: null, tipo: "venta", q: fmt(n.unidades) };
            if (l) cambiar(panel.idx, cambio); else setLineas((ls) => [...ls, { id: null, k: `x${Date.now()}${ls.length}`, via: rec.via, descripcion: n.nombre, anadida: true, ...(panel.expo != null ? { expositor_de: panel.expo } : {}), ...cambio }]);
          } else if (r.existente) {
            const p = r.existente; const cambio = { producto: { id: p.id, nombre: p.nombre, pvp: p.pvp }, product_id: p.id, emparejado: "ok", nuevo: null, tipo: "venta", q: fmt(r.unidades || 1) };
            if (l) cambiar(panel.idx, cambio); else setLineas((ls) => [...ls, { id: null, k: `x${Date.now()}${ls.length}`, via: rec.via, descripcion: p.nombre, anadida: true, ...(panel.expo != null ? { expositor_de: panel.expo } : {}), ...cambio }]);
          } else if (r.incidencia) setMsg("Incidencia mandada a dirección. Ese producto no se ha añadido al pedido.");
          setPanel(null);
        }} />
    );
  }

  return (
    <div style={{ padding: "16px 16px 28px", display: "flex", flexDirection: "column", gap: 12, maxWidth: 540, margin: "0 auto" }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontFamily: SF, fontSize: 22, color: C.char, flex: 1 }}>{rec.proveedor}</span>
          {CHIPS[rec.via] && <span style={chip(CHIPS[rec.via][0], CHIPS[rec.via][1])}>{CHIPS[rec.via][2]}</span>}
        </div>
        <div style={{ fontFamily: F, fontSize: 12, color: C.mut }}>{[tipoDoc(rec.doc_tipo), rec.doc_numero ? `${rec.doc_numero}${rec.doc_numero_generado ? " (código interno)" : ""}` : null, (rec.doc_tipo || rec.doc_numero || rec.doc_fecha) ? fechaDoc(rec.doc_fecha) : null, rec.total != null ? eur(rec.total) : null].filter(Boolean).join(" · ") || (manual ? "Sin factura: apunta lo que ha llegado" : "")}</div>
      </div>
      <ChatAyudaRecepcion contexto={contextoChat} lineas={lineasChat} />
      {rec.prueba && <div style={{ fontFamily: F, fontSize: 12.5, background: "#EAF0F8", color: "#2F5C8F", borderRadius: 12, padding: "8px 12px" }}>Modo prueba hasta el inventario: se guarda todo, pero el stock de la caja aún no cambia. Los productos nuevos sí se dan de alta en la caja.</div>}
      <Aviso msg={msg} tipo={msg && /ya estaba|^He visto|^Hecho:/.test(msg) && !/No he podido leer/.test(msg) ? "bien" : "mal"} />
      {parecidas.map((p) => (
        <div key={p.id} style={{ ...card, border: "2px solid #C77D1E", background: "#FFF6E8" }}>
          <div style={{ fontFamily: F, fontSize: 15, fontWeight: 700, color: C.char }}>⚠️ Esto parece el mismo pedido que otro</div>
          <div style={{ fontFamily: F, fontSize: 13.5, color: C.char }}>
            {`${rec.proveedor} · ${eur(p.total)} · ${fechaDoc(p.dia)}${p.doc_numero ? ` · nº ${p.doc_numero}${p.doc_numero_generado ? " (código interno)" : ""}` : ""}`}
            {["confirmada", "con_diferencias"].includes(p.estado) ? " · ya está recepcionado" : " · está en la lista sin confirmar"}{p.via === "email" ? " (llegó por correo)" : ""}.
          </div>
          <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>Mismo proveedor, mismo importe y casi la misma fecha. Si es el mismo papel (o la factura del mismo albarán), no lo confirmes otra vez: se sumaría el stock dos veces y saldrían dos facturas.</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" disabled={unificando} onClick={() => unificar(p)} style={{ ...btnPeq, background: C.char, color: "#fff", border: "none", flex: 1 }}>{unificando ? "Un momento…" : "Sí, es el mismo: dejar uno"}</button>
            <button type="button" disabled={unificando} onClick={() => { setParecidas((ps) => ps.filter((x) => x.id !== p.id)); setMsg(""); }} style={{ ...btnPeq, flex: 1 }}>No, es otro pedido</button>
          </div>
        </div>
      ))}
      {onAnadirHoja && rec.via === "foto" && !abono && (
        <button type="button" onClick={() => onAnadirHoja(lineas)} style={{ ...btnPeq, width: "100%" }}>+ Añadir hoja (falta una hoja de este documento)</button>
      )}

      {!detalleAbierto ? (
        <div style={card}>
          <div style={{ fontFamily: F, fontSize: 15, fontWeight: 600 }}>{lineas.length} productos · {fmt(total)} unidades</div>
          <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>Este proveedor no hace falta contarlo línea a línea. Si algo no cuadra, abre el detalle.</div>
          <button type="button" onClick={() => setDetalleAbierto(true)} style={btnPeq}>Ver el detalle</button>
        </div>
      ) : (
        <>
          {!manual && <p style={{ margin: 0, fontFamily: F, fontSize: 13, color: C.mut }}>Salen las unidades del documento. Cuenta lo que ha llegado y cambia lo que no coincida.</p>}
          {manual && <p style={{ margin: 0, fontFamily: F, fontSize: 13, color: C.mut }}>Pon solo lo que ha llegado. El coste sale de la última compra (sin IVA): cámbialo si es otro.</p>}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {lineas.map((l, i) => <Linea key={l.id ?? l.k ?? `n${i}`} l={l} abono={abono} aviso={avisos[i]} avisoAsoc={avisosAsoc[i]} manual={manual} marcar={marcar} normal={regaloDe(l) != null ? lineas.find((x) => x !== l && Number(x.orden) === regaloDe(l)) : null} onCambio={(c) => cambiar(i, c)} onAsociar={(modo) => setPanel({ modo, idx: i })}
              hijos={l.orden != null ? lineas.filter((x) => x.expositor_de != null && Number(x.expositor_de) === Number(l.orden)).map((x) => ({ k: x.id ?? x.k, nombre: x.nuevo?.nombre || x.producto?.nombre || x.descripcion, q: numero(x.q) })) : []}
              onAnadirExpo={() => setPanel({ modo: "anadir", expo: Number(l.orden) })} onQuitar={(k) => setLineas((ls) => ls.filter((x) => (x.id ?? x.k) !== k))} supplierId={prov?.supplier_id ?? rec.supplier_id} recepcionId={rec.id} />)}
          </div>
          <button type="button" onClick={() => setPanel({ modo: "anadir" })} style={{ height: 46, borderRadius: 12, border: "1.5px dashed #C9C0B0", background: "transparent", fontFamily: F, fontSize: 13.5, fontWeight: 600, color: "#4A4236", cursor: "pointer" }}>{manual ? "+ Añadir producto" : "+ Ha llegado algo que no está en la lista"}</button>
          <button type="button" onClick={() => setPanel({ modo: "nuevo" })} style={{ height: 46, borderRadius: 12, border: `1.5px solid ${C.char}`, background: "#fff", fontFamily: F, fontSize: 13.5, fontWeight: 600, color: C.char, cursor: "pointer" }}>+ Producto nuevo (no lo tenemos dado de alta)</button>
        </>
      )}

      {sumaLineas != null && rec.total_base != null && (
        <div style={{ fontFamily: F, fontSize: 12.5, color: Math.abs(sumaLineas - Number(rec.total_base)) > 0.05 ? "#A3362B" : C.mut, fontWeight: Math.abs(sumaLineas - Number(rec.total_base)) > 0.05 ? 700 : 400 }}>
          Suma de las líneas {eur(sumaLineas)} · total de la factura sin IVA {eur(rec.total_base)}{Math.abs(sumaLineas - Number(rec.total_base)) > 0.05 ? ": no cuadra, revisa los precios" : ""}
        </div>
      )}
      <div style={{ ...card, ...(abono ? { border: "2px solid #2F5C8F" } : {}) }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: F, fontSize: 15, fontWeight: 700, color: C.char, cursor: "pointer" }}>
          <input type="checkbox" checked={abono} onChange={(e) => cambiarAbono(e.target.checked)} style={{ width: 20, height: 20 }} />
          Abono / devolución del proveedor
        </label>
        <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>{abono ? "El proveedor se lleva mercancía y nos devuelve el dinero: las unidades y el importe van en negativo. La factura queda como importe a favor de Recao y no cambia costes ni precios." : "Márcalo solo si el documento es una devolución aparte (unidades e importe en negativo). Si la devolución ya viene descontada dentro de una factura normal, no lo marques."}</div>
        {abono && <div style={{ fontFamily: F, fontSize: 12.5, color: C.char }}>Al confirmar se resta de la caja el stock de estos productos (el proveedor se los lleva).</div>}
      </div>
      <div style={card}>
        <div style={{ fontFamily: F, fontSize: 15, fontWeight: 700, color: C.char }}>Factura y pago</div>
        {!conFactura && <div style={{ fontFamily: F, fontSize: 12.5, color: "#2F5C8F", background: "#EAF0F8", borderRadius: 10, padding: "8px 10px" }}>Hasta el sábado 24 esto es solo de prueba: la factura todavía no se apunta sola, sigue apuntándola en «Facturas».</div>}
        <label style={{ ...lbl, marginBottom: 0 }}>Importe total a pagar, con IVA (€)</label>
        <input inputMode="decimal" value={sinImporte ? "" : facImporte} disabled={sinImporte} onChange={(e) => setFacImporte(e.target.value)} placeholder={sinImporte ? "Pendiente de importe" : "0,00"} style={{ ...inp, marginBottom: 0, ...(sinImporte ? { background: "#FDEBD3", borderColor: "#E8913A" } : {}) }} />
        {!sinImporte && rec.total != null && facImporte && Number.isFinite(facImporteN) && Math.abs(facImporteN - Number(rec.total)) > 0.005 && <div style={{ fontFamily: F, fontSize: 12, color: "#1E6B3C" }}>Corregido: en el documento se había leído {eur(rec.total)}.</div>}
        <div style={{ fontFamily: F, fontSize: 12, color: C.mut }}>{rec.total != null ? "Es el total que se ha leído del documento: corrígelo si no es lo que se paga (por ejemplo, si el repartidor descuenta algo). " : ""}Abonos en negativo.</div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: F, fontSize: 13.5, color: C.char, cursor: "pointer" }}>
          <input type="checkbox" checked={sinImporte} onChange={(e) => setSinImporte(e.target.checked)} style={{ width: 18, height: 18 }} />
          No sé el importe (queda pendiente y se avisa a dirección)
        </label>
        <label style={{ ...lbl, marginBottom: 0, marginTop: 4 }}>Nº factura/albarán{numEsAuto && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, padding: "1px 7px", borderRadius: 999, background: "#F0ECE2", color: "#5E5444" }}>código interno</span>}</label>
        <input value={numFac} onChange={(e) => setNumFac(e.target.value)} placeholder="Tal cual sale en el papel" style={{ ...inp, marginBottom: 0, ...(!numFac.trim() ? { background: "#FDEBD3", borderColor: "#E8913A" } : {}) }} />
        <div style={{ fontFamily: F, fontSize: 12, color: C.mut }}>{numEsAuto ? "El documento no trae número, así que se pone un código automático. Si lo ves en el papel, escribe el número real." : "Obligatorio. Si el papel no trae número, deja el código automático."}</div>
        <label style={{ ...lbl, marginBottom: 0, marginTop: 4 }}>¿Cómo se ha pagado?</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {PAGOS_REC.map(([v, t]) => {
            const on = pago === v;
            return <button key={v} type="button" onClick={() => setPago(v)} aria-pressed={on} style={{ flex: "1 1 40%", padding: "12px 6px", borderRadius: 10, cursor: "pointer", fontFamily: F, fontSize: 14, fontWeight: 700, border: on ? `2px solid ${C.char}` : `1.5px solid ${C.brd}`, background: on ? C.char : "#fff", color: on ? C.gold : C.mut }}>{t}</button>;
          })}
        </div>
        {pagoAuto && <div style={{ fontFamily: F, fontSize: 12, color: C.mut }}>Sale ya puesta la forma de pago de este proveedor. Cámbiala si hoy se ha pagado de otra forma.</div>}
      </div>
      {difs > 0 && <div style={{ fontFamily: F, fontSize: 12.5, color: "#A3362B" }}>{difs} línea{difs > 1 ? "s" : ""} no coincide{difs > 1 ? "n" : ""} con el documento: queda apuntado para reclamar.</div>}
      <button type="button" disabled={busy} onClick={confirmar} style={{ ...btnDark, background: C.grn, color: "#fff", fontSize: 18, padding: 16, opacity: busy ? 0.6 : 1 }}>{busy ? "Guardando…" : "Confirmar recepción"}</button>
      <button type="button" onClick={descartar} style={{ background: "none", border: "none", fontFamily: F, fontSize: 13, color: C.mut, textDecoration: "underline", cursor: "pointer" }}>Descartar este pedido</button>
    </div>
  );
}

// ---------- hecho ----------
function Hecho({ r, onFin }) {
  const fila = (ok, texto) => (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start", fontFamily: F, fontSize: 13.5 }}>
      <span style={{ flexShrink: 0, marginTop: 1 }}>{ok ? <IcoCheck size={18} color={C.grn} sw={2.4} /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#A3362B" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></svg>}</span>
      <span>{texto}</span>
    </div>
  );
  return (
    <div style={{ padding: "36px 16px 24px", display: "flex", flexDirection: "column", gap: 14, maxWidth: 540, margin: "0 auto" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, textAlign: "center" }}>
        <span style={{ width: 72, height: 72, borderRadius: 999, background: "#EAF4EE", display: "flex", alignItems: "center", justifyContent: "center" }}><IcoCheck size={36} color={C.grn} sw={2.4} /></span>
        <div style={{ fontFamily: SF, fontSize: 26 }}>Pedido recepcionado</div>
        <div style={{ fontFamily: F, fontSize: 14, color: C.mut }}>{r.proveedor} · {r.productos} productos · {fmt(r.unidades)} unidades</div>
      </div>
      <div style={card}>
        {r.prueba ? fila(true, "Guardado. Modo prueba: el stock de la caja empieza a sumar tras el inventario.") : r.stock?.aplicado ? fila(true, "Stock sumado en la caja") : fila(false, r.stock?.errores?.length ? "No se ha podido sumar todo el stock: dirección ya está avisada" : "Guardado. El stock de la caja aún no se suma automáticamente.")}
        {r.factura?.error ? fila(false, "No encuentro la factura en «Facturas»: apúntala a mano y avisa a dirección.") : r.factura?.id ? fila(true, r.factura.importe == null ? "Factura apuntada en «Facturas» como pendiente de importe: dirección ya está avisada" : `Factura apuntada en «Facturas»: ${eur(r.factura.importe)}${r.factura.tipo_pago ? ` · ${ETQ_PAGO[r.factura.tipo_pago] || r.factura.tipo_pago}` : ""}`) : null}
        {r.diferencias?.length ? fila(false, `${r.diferencias.length} diferencia${r.diferencias.length > 1 ? "s" : ""} apuntada${r.diferencias.length > 1 ? "s" : ""} para reclamar: ${r.diferencias.map((d) => `${d.descripcion} (${fmt(d.recibido - d.doc)})`).join(", ")}`) : fila(true, "Todo coincide con el documento")}
        {r.altas?.length ? fila(true, `${r.altas.length} producto${r.altas.length > 1 ? "s" : ""} nuevo${r.altas.length > 1 ? "s" : ""} dado${r.altas.length > 1 ? "s" : ""} de alta en la caja: ${r.altas.map((a) => `${a.nombre} (${eur(a.pvp)})`).join(", ")}`) : null}
        {r.fallos_alta?.length ? fila(false, `No se ha podido dar de alta: ${r.fallos_alta.join("; ")}. Dirección ya está avisada.`) : null}
        {r.precios_por_aprobar ? fila(true, `${r.precios_por_aprobar} precio${r.precios_por_aprobar > 1 ? "s" : ""} para que dirección los revise`) : fila(true, "Ningún precio de venta cambia")}
      </div>
      <div style={{ ...card, background: "#FBF0DA", border: "1px solid #E0B94A" }}>
        <div style={{ fontFamily: F, fontSize: 13, fontWeight: 700, color: "#6B4A0C" }}>Antes de colocar</div>
        <div style={{ fontFamily: F, fontSize: 13.5 }}>Saca a la tienda primero lo que ya había (lo más antiguo delante).</div>
      </div>
      <button type="button" onClick={onFin} style={btnDark}>Volver a los pedidos</button>
    </div>
  );
}

// ---------- #213: varias hojas por foto ----------
const MAX_HOJAS = 8;
// Al añadir una hoja se vuelve a leer todo: se conserva lo corregido a mano en las líneas que siguen igual
const claveLinea = (l) => (l.ref ? "r:" + l.ref : "d:" + claveProv(l.descripcion));
const CAMPOS_MANO = ["producto", "product_id", "emparejado", "tipo", "unidades_por", "uds_doc", "base_unit", "coste_txt", "coste_ok", "asoc_ok", "no_producto_motivo", "no_producto_texto", "preg_no", "caja_ok"];
function conservarCorregido(nuevas, viejas) {
  if (!viejas?.length) return nuevas;
  const usadas = new Set();
  const out = (nuevas || []).map((n) => {
    if (n.anadida) return n;
    const i = viejas.findIndex((v, j) => !usadas.has(j) && v.id != null && !v.anadida && claveLinea(v) === claveLinea(n) && Number(v.cant_doc) === Number(n.cant_doc));
    if (i < 0) return n;
    usadas.add(i);
    const v = viejas[i];
    const c = { uds_confirmadas: numero(v.q) };
    for (const k of CAMPOS_MANO) if (k in v) c[k] = v[k];
    if (v.nuevo && v.nuevo.regalo_de == null && !(n.nuevo && n.nuevo.regalo_de != null)) c.nuevo = v.nuevo;
    return { ...n, ...c };
  });
  return [...out, ...viejas.filter((v) => v.id == null)];
}
function Hojas({ hojas, anadir, msg, onCamara, onGaleria, onQuitar, onLeer, onCancelar }) {
  const n = hojas.length;
  return (
    <div style={{ padding: "18px 16px", display: "flex", flexDirection: "column", gap: 12, maxWidth: 540, margin: "0 auto" }}>
      <div style={{ fontFamily: SF, fontSize: 22 }}>{anadir ? "Añadir hoja" : "Fotos del documento"}</div>
      <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>{anadir ? "Haz la foto de la hoja que falta. Se vuelve a leer el documento con todas sus hojas." : "Si la factura o el albarán tiene varias hojas, haz una foto de cada una. Si son varios documentos, puedes fotografiarlos seguidos: los separo yo."}</div>
      <Aviso msg={msg} />
      {n > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
          {hojas.map((h, i) => (
            <div key={h.k} style={{ position: "relative", borderRadius: 12, overflow: "hidden", border: `1px solid ${C.brdL}`, background: "#fff" }}>
              <img src={`data:${h.mime};base64,${h.base64}`} alt={`Hoja ${i + 1}`} style={{ width: "100%", height: 120, objectFit: "cover", display: "block" }} />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 6px" }}>
                <span style={{ fontFamily: F, fontSize: 12, fontWeight: 700 }}>Hoja {i + 1}</span>
                <button type="button" onClick={() => onQuitar(i)} aria-label={`Quitar la hoja ${i + 1}`} style={{ border: "none", background: "none", fontFamily: F, fontSize: 12, color: "#A3362B", textDecoration: "underline", cursor: "pointer", minHeight: 32 }}>Quitar</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {n < MAX_HOJAS ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <button type="button" onClick={onCamara} style={{ ...btnPeq, borderColor: C.char }}>{n ? "+ Añadir otra hoja" : "Hacer foto"}</button>
          <button type="button" onClick={onGaleria} style={btnPeq}>Elegir de la galería</button>
        </div>
      ) : <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>Como mucho {MAX_HOJAS} hojas de una vez.</div>}
      <button type="button" disabled={!n} onClick={onLeer} style={{ ...btnDark, opacity: n ? 1 : 0.45, cursor: n ? "pointer" : "default" }}>{n ? `Ya están todas, leer (${n} hoja${n > 1 ? "s" : ""})` : "Haz al menos una foto"}</button>
      <button type="button" onClick={onCancelar} style={{ background: "none", border: "none", fontFamily: F, fontSize: 13, color: C.mut, textDecoration: "underline", cursor: "pointer", minHeight: 40 }}>Cancelar</button>
    </div>
  );
}

// ---------- vista principal ----------
// pendientes: por fecha del documento, del más antiguo al más reciente; los que aún no tienen fecha, al final
const ordenPend = (ls) => [...ls].sort((a, b) => (a.doc_fecha && b.doc_fecha ? a.doc_fecha.localeCompare(b.doc_fecha) || a.id - b.id : a.doc_fecha ? -1 : b.doc_fecha ? 1 : 0));

export function RecepcionView({ onContar }) {
  const [vista, setVista] = useState("lista"); // lista | proveedor | leyendo | revisar | hecho
  const [datos, setDatos] = useState(null);
  const [lista, setLista] = useState(null);
  const [provs, setProvs] = useState([]);
  const [prueba, setPrueba] = useState(false);
  const [elegido, setElegido] = useState(null);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [avisoBien, setAvisoBien] = useState("");
  const [resultado, setResultado] = useState(null);
  const [sinCodigo, setSinCodigo] = useState(0);
  const [espera, setEspera] = useState(null); // pedido que espera su factura y al que se añade un producto nuevo
  const fotoElegidaRef = useRef(null);
  // #213: el selector de fotos se crea fuera de React, para que no se pierda al cambiar de pantalla mientras la cámara está abierta
  const elegirFotos = (camara) => {
    const el = document.createElement("input");
    el.type = "file"; el.accept = "image/*"; el.style.display = "none";
    if (camara) el.setAttribute("capture", "environment"); else el.multiple = true;
    el.onchange = (e) => { fotoElegidaRef.current?.(e); el.remove(); };
    document.body.appendChild(el);
    el.click();
  };
  const destinoFoto = useRef(null); // {proveedor, recepcion_id, anadir, lineas, volver}
  const [hojas, setHojas] = useState([]); // #213: fotos preparadas antes de leer
  const [msgFotos, setMsgFotos] = useState("");
  const [revKey, setRevKey] = useState(0);
  const [revisiones, setRevisiones] = useState(0); // #284: preguntas del agente de revisión sobre pedidos ya confirmados

  const cargar = useCallback(async () => {
    sb.rpc("recepcion_revision_contar").then((n) => setRevisiones(Number(n) || 0)).catch(() => {});
    try { const r = await fn("inicio"); setLista(ordenPend(r.pendientes || [])); setProvs(r.proveedores || []); setPrueba(!!r.prueba); setSinCodigo(r.sin_codigo || 0); onContar && onContar((r.pendientes || []).length); }
    catch (e) { setMsg(e.message || "No se han podido cargar los pedidos"); setLista([]); }
  }, [onContar]);
  useEffect(() => { cargar(); }, [cargar]);

  const abrir = async (id) => { setMsg(""); setVista("leyendo"); try { setDatos(await fn("abrir", { id })); setVista("revisar"); } catch (e) { setMsg(e.message); setVista("lista"); } };
  // #213: «Hacer foto» abre la cámara y deja juntar varias hojas antes de leer
  const pedirFoto = (proveedor, recepcion_id, extra = {}) => {
    destinoFoto.current = { proveedor, recepcion_id, volver: extra.anadir ? "revisar" : vista, ...extra };
    setHojas([]); setMsg(""); setMsgFotos(""); setVista("fotos");
    elegirFotos(true);
  };
  const fotoElegida = async (e) => {
    const files = [...(e.target.files || [])]; e.target.value = "";
    if (!files.length) return;
    setMsgFotos("");
    const sitio = Math.max(0, MAX_HOJAS - hojas.length);
    if (files.length > sitio) setMsgFotos(`Como mucho ${MAX_HOJAS} hojas: he cogido ${sitio}.`);
    const nuevas = [];
    for (const f of files.slice(0, sitio)) { try { nuevas.push({ ...(await prepararFoto(f)), k: `${Date.now()}-${Math.random()}` }); } catch (er) { setMsgFotos(er.message || "No puedo abrir esa foto"); } }
    setHojas((h) => [...h, ...nuevas].slice(0, MAX_HOJAS));
  };
  fotoElegidaRef.current = fotoElegida;
  const leerHojas = async () => {
    if (!hojas.length) return;
    const d = destinoFoto.current || {};
    setVista("leyendo"); setMsgFotos("");
    try {
      const r = await fn("leer_foto", { supplier_id: d.proveedor?.supplier_id, proveedor: d.proveedor?.nombre, recepcion_id: d.recepcion_id, anadir: !!d.anadir, fotos: hojas.map(({ mime, base64 }) => ({ mime, base64 })) });
      if (d.anadir && d.lineas && r.recepcion?.id === d.recepcion_id) r.lineas = conservarCorregido(r.lineas, d.lineas);
      setHojas([]); destinoFoto.current = { ...d, anadir: false, lineas: null };
      setDatos(r); setRevKey((k) => k + 1); setVista("revisar");
    } catch (er) { setMsgFotos(er.message || "No he podido leer la foto"); setVista("fotos"); }
  };
  const cancelarFotos = () => { const d = destinoFoto.current || {}; setHojas([]); setMsgFotos(""); setVista(d.anadir && datos ? "revisar" : d.volver === "proveedor" && elegido ? "proveedor" : "lista"); };
  const manual = async (p) => { setVista("leyendo"); try { setDatos(await fn("crear_manual", { supplier_id: p.supplier_id, proveedor: p.nombre })); setVista("revisar"); } catch (e) { setMsg(e.message); setVista("proveedor"); } };
  const haLlegado = async (p) => { try { await fn("ha_llegado", { supplier_id: p.supplier_id, proveedor: p.nombre }); setElegido(null); setVista("lista"); setMsg(""); cargar(); } catch (e) { setMsg(e.message); } };

  const input = null;
  const leyendoHojas = hojas.length > 0;
  const textoLeyendo = leyendoHojas ? (hojas.length > 1 ? `Leyendo ${hojas.length} hojas… tarda un poco más de un minuto` : "Leyendo el documento… tarda unos 20 segundos") : "Un momento…";
  const pantallaHojas = <Hojas hojas={hojas} anadir={!!destinoFoto.current?.anadir} msg={msgFotos} onCamara={() => elegirFotos(true)} onGaleria={() => elegirFotos(false)}
    onQuitar={(i) => setHojas((h) => h.filter((_, j) => j !== i))} onLeer={leerHojas} onCancelar={cancelarFotos} />;
  // Revisar sigue montada (oculta) mientras se añade una hoja, para no perder lo que ya se ha tocado si se cancela
  const anadiendo = !!destinoFoto.current?.anadir && (vista === "fotos" || vista === "leyendo");
  if (datos && (vista === "revisar" || anadiendo)) return (
    <div>{input}
      <div style={{ display: vista === "revisar" ? "block" : "none" }}>
        <Instrucciones pantalla="recepcion" />
        <Revisar key={`${datos.recepcion?.id}-${revKey}`} datos={datos} onVolver={(recargar) => { setDatos(null); setVista("lista"); if (recargar) cargar(); }} onHecho={(r) => { setResultado(r); setDatos(null); setVista(r.sin_codigo?.length ? "sincodigo" : "hecho"); }}
          onAnadirHoja={(ls) => pedirFoto({ nombre: datos.recepcion.proveedor, supplier_id: datos.recepcion.supplier_id }, datos.recepcion.id, { anadir: true, lineas: ls })} />
      </div>
      {vista === "fotos" && pantallaHojas}
      {vista === "leyendo" && <Cargando texto={textoLeyendo} />}
    </div>
  );
  if (vista === "fotos") return <div>{input}{pantallaHojas}</div>;
  if (vista === "revisiones") return <RevisionesPendientes onCambio={setRevisiones} onVolver={() => { setVista("lista"); cargar(); }} />;
  if (vista === "leyendo") return <div>{input}<Cargando texto={textoLeyendo} /></div>;
  if (vista === "sincodigo") return <SinCodigo productos={resultado?.sin_codigo?.length ? resultado.sin_codigo.map((a) => ({ ...a, id: a.alta_id })) : null} onTerminar={() => { if (resultado) setVista("hecho"); else { setVista("lista"); cargar(); } }} />;
  if (vista === "espera" && espera) return <FichaProducto modo="espera" recepcion={espera} proveedor={{ nombre: espera.proveedor, supplier_id: espera.supplier_id }} onCerrar={() => { setEspera(null); setVista("lista"); }}
    onListo={(r) => { setEspera(null); setVista("lista"); setMsg(""); if (r.alta) { setAvisoBien(`${r.alta.nombre} dado de alta a ${eur(r.alta.pvp)} y añadido al pedido de ${espera.proveedor}.`); cargar(); } else if (r.incidencia) setAvisoBien("Incidencia mandada a dirección."); }} />;
  if (vista === "hecho" && resultado) return <Hecho r={resultado} onFin={() => { setResultado(null); setElegido(null); destinoFoto.current = null; setVista("lista"); cargar(); }} />;

  if (vista === "proveedor") {
    if (elegido) {
      const p = elegido;
      return (
        <div style={{ padding: "18px 16px", display: "flex", flexDirection: "column", gap: 12, maxWidth: 540, margin: "0 auto" }}>
          {input}
          <div style={{ fontFamily: SF, fontSize: 22 }}>{p.nombre}</div>
          <Aviso msg={msg} />
          <button type="button" onClick={() => pedirFoto(p, null)} style={{ ...btnDark, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>Hacer foto de la factura o albarán</button>
          {p.canal === "email" && <button type="button" onClick={() => haLlegado(p)} style={{ ...btnGhost, minHeight: 48 }}>Ha llegado, la factura viene por correo</button>}
          <button type="button" onClick={() => manual(p)} style={{ ...btnGhost, minHeight: 48 }}>No hay papel: apuntar a mano</button>
          {p.canal === "email" && <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>Si esperas al correo, el pedido queda pendiente y te aviso cuando llegue la factura.</div>}
          <button type="button" onClick={() => { setElegido(null); setMsg(""); }} style={{ background: "none", border: "none", fontFamily: F, fontSize: 13, color: C.mut, textDecoration: "underline", cursor: "pointer" }}>Elegir otro proveedor</button>
        </div>
      );
    }
    const filtrados = provs.filter((p) => !q || p.nombre.toLowerCase().includes(q.toLowerCase()));
    return (
      <div style={{ padding: "18px 16px", display: "flex", flexDirection: "column", gap: 10, maxWidth: 540, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontFamily: SF, fontSize: 20 }}>¿De qué proveedor?</div>
          <button type="button" onClick={() => setVista("lista")} style={{ ...btnPeq, height: 38 }}>Volver</button>
        </div>
        <label htmlFor="busca-prov" style={{ position: "absolute", left: -9999 }}>Buscar proveedor</label>
        <input id="busca-prov" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar proveedor…" style={inp} />
        {filtrados.map((p) => (
          <button key={p.nombre} type="button" onClick={() => setElegido(p)} style={{ textAlign: "left", background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 14, padding: "12px 14px", minHeight: 48, fontFamily: F, fontSize: 15, fontWeight: 600, color: C.char, cursor: "pointer", display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ flex: 1 }}>{p.nombre}</span>
            {p.canal && CHIPS[p.canal] && <span style={chip(CHIPS[p.canal][0], CHIPS[p.canal][1])}>{CHIPS[p.canal][2]}</span>}
          </button>
        ))}
      </div>
    );
  }

  // lista de pedidos por recepcionar
  return (
    <div style={{ padding: "16px 16px 28px", display: "flex", flexDirection: "column", gap: 12, maxWidth: 540, margin: "0 auto" }}>
      {input}
      <Instrucciones pantalla="recepcion" sinMargen />
      <ChatAyudaRecepcion contexto={() => ({ pantalla: `Lista de pedidos por recepcionar (aún no ha abierto ninguno). En la lista: ${(lista || []).slice(0, 30).map((r) => `${r.proveedor}${r.estado === "esperando_documento" ? " (esperando la factura por correo)" : r.via === "email" ? " (factura recibida)" : " (sin terminar)"}`).join("; ") || "ninguno"}` })} />
      <p style={{ margin: 0, fontFamily: F, fontSize: 13, color: C.mut }}>Elige el pedido que acaba de llegar. El stock sube cuando confirmas.</p>
      {prueba && <div style={{ fontFamily: F, fontSize: 12.5, background: "#EAF0F8", color: "#2F5C8F", borderRadius: 12, padding: "8px 12px" }}>Modo prueba hasta el inventario: el stock de la caja aún no cambia. Ojo: los productos nuevos que des de alta sí entran en la caja.</div>}
      <Aviso msg={msg} />
      <Aviso msg={avisoBien} tipo="bien" />
      {revisiones > 0 && (
        <button type="button" onClick={() => setVista("revisiones")} style={{ ...card, flexDirection: "row", alignItems: "center", cursor: "pointer", border: "1.5px solid #4A7AB5", background: "#EAF0F8", textAlign: "left" }}>
          <span style={{ flex: 1 }}>
            <span style={{ display: "block", fontFamily: F, fontSize: 14, fontWeight: 700, color: "#2F5C8F" }}>Revisiones pendientes ({revisiones})</span>
            <span style={{ display: "block", fontFamily: F, fontSize: 12.5, color: "#2F5C8F" }}>Hay {revisiones > 1 ? "preguntas" : "una pregunta"} sobre {revisiones > 1 ? "pedidos" : "un pedido"} que ya recepcionaste. Es un momento.</span>
          </span>
          <IcoRight size={18} color="#2F5C8F" />
        </button>
      )}
      {sinCodigo > 0 && (
        <button type="button" onClick={() => { setResultado(null); setVista("sincodigo"); }} style={{ ...card, flexDirection: "row", alignItems: "center", cursor: "pointer", border: "1.5px solid #E0B94A", background: "#FBF0DA", textAlign: "left" }}>
          <span style={{ flex: 1, fontFamily: F, fontSize: 14, fontWeight: 600, color: "#6B4A0C" }}>Hay {sinCodigo} producto{sinCodigo > 1 ? "s" : ""} nuevo{sinCodigo > 1 ? "s" : ""} sin código de barras: pásale{sinCodigo > 1 ? "s" : ""} la pistola</span>
          <IcoRight size={18} color="#6B4A0C" />
        </button>
      )}
      {lista === null ? <Cargando /> : lista.length === 0 ? (
        <div style={{ ...card, alignItems: "center", textAlign: "center" }}><div style={{ fontFamily: F, fontSize: 14, color: C.mut }}>No hay pedidos pendientes.</div></div>
      ) : lista.map((r) => {
        const esp = r.estado === "esperando_documento";
        const ch = CHIPS[r.via];
        return (
          <div key={r.id} style={card}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontFamily: SF, fontSize: 19, flex: 1 }}>{r.proveedor}</span>
              {ch && <span style={chip(ch[0], ch[1])}>{ch[2]}</span>}
            </div>
            {esp ? (
              <>
                <div style={{ fontFamily: F, fontSize: 13, color: "#8A5A0B", fontWeight: 600 }}>Esperando la factura por correo</div>
                <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>Llegó el {new Date(r.llegada_en || r.creado_en).toLocaleDateString("es-ES", { weekday: "long", day: "numeric" })}. Puedes esperar o adelantarte con una foto.</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <button type="button" onClick={() => pedirFoto({ nombre: r.proveedor, supplier_id: r.supplier_id }, r.id)} style={btnPeq}>Hacer foto</button>
                  <button type="button" onClick={() => { setAvisoBien(""); setEspera(r); setVista("espera"); }} style={{ ...btnPeq, borderColor: C.char }}>+ Producto nuevo</button>
                </div>
                {r.lineas > 0 && <div style={{ fontFamily: F, fontSize: 12, color: C.mut }}>{r.lineas} producto{r.lineas > 1 ? "s" : ""} nuevo{r.lineas > 1 ? "s" : ""} ya añadido{r.lineas > 1 ? "s" : ""}: se cuentan cuando llegue la factura</div>}
              </>
            ) : (
              <>
                {r.via === "email" && <div style={{ fontFamily: F, fontSize: 13, color: "#1E6B3C", fontWeight: 600 }}>Factura recibida</div>}
                <div style={{ fontFamily: F, fontSize: 13.5, color: C.char, fontWeight: 600 }}>{[tipoDoc(r.doc_tipo) || "Documento", r.doc_numero ? `${r.doc_numero}${r.doc_numero_generado ? " (código interno)" : ""}` : null, fechaDoc(r.doc_fecha)].filter(Boolean).join(" · ")}</div>
                <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>{r.lineas} producto{r.lineas === 1 ? "" : "s"}{r.total != null ? ` · ${eur(r.total)}` : ""}{r.via !== "email" ? " · sin terminar" : ""}</div>
                <button type="button" onClick={() => abrir(r.id)} style={{ ...btnDark, padding: 13 }}>{r.via === "email" ? "Revisar y recepcionar" : "Seguir"}</button>
              </>
            )}
          </div>
        );
      })}
      <button type="button" onClick={() => { setElegido(null); setQ(""); setMsg(""); setVista("proveedor"); }} style={{ height: 52, borderRadius: 14, border: "1.5px dashed #C9C0B0", background: "transparent", fontFamily: F, fontSize: 15, fontWeight: 600, color: "#4A4236", cursor: "pointer" }}>+ Ha llegado un pedido</button>
    </div>
  );
}
