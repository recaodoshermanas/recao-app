// Producto · Recepción · «Chat de ayuda» (#250, prueba): lo que preguntan las trabajadoras al recepcionar y qué les contesta el chat.
// Arriba el resumen del mes (cifras + resumen redactado por Claude a petición), luego cada conversación y la guía que usa el chat.
import { useCallback, useEffect, useState } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { Panel, Cargando, avisar, hace } from "../ui.jsx";
import { eur } from "../fmt.js";

const TEMA = { nuevo: "Producto NUEVO", que_producto: "¿Qué producto es?", es_el_mismo: "¿Es el mismo producto?", bulto: "Unidades del bulto", sueltas: "¿Se venden sueltas?", packs: "Packs", como_se_vende: "Cómo se vende", decimales: "Decimales", no_es_producto: "No es un producto", expositor: "Expositor", fruta_peso: "Fruta / al peso", pedido_repetido: "Pedido repetido", devolucion_abono: "Devolución / abono", falta_producto: "Falta decir qué producto es", foto_hojas: "Fotos y hojas", proveedor: "Proveedor", factura_pago: "Factura y pago", sin_papel: "Sin papel", factura_correo: "Factura por correo", sin_codigo: "Sin código", precio: "Precios", otro: "Otro" };
const PASO = { lista_pedidos: "Lista de pedidos", elegir_proveedor: "Elegir proveedor", foto: "Foto", leyendo: "Leyendo", contar_lineas: "Contar líneas", preguntas_linea: "Preguntas de una línea", factura_pago: "Factura y pago", confirmar: "Confirmar", despues: "Después de confirmar", otro: "Otro" };
const mesDe = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const nombreMes = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString("es-ES", { month: "long", year: "numeric" });

export function ChatAyuda() {
  const meses = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return mesDe(d); });
  const [mes, setMes] = useState(meses[0]);
  const [cifras, setCifras] = useState(null);
  const [resumen, setResumen] = useState(null);
  const [chats, setChats] = useState(null);
  const [filtro, setFiltro] = useState("todas");
  const [abierto, setAbierto] = useState(null);
  const [generando, setGenerando] = useState(false);
  const [verGuia, setVerGuia] = useState(false);

  const cargar = useCallback(async () => {
    const desde = `${mes}-01`;
    const d = new Date(`${mes}-01T12:00:00`); d.setMonth(d.getMonth() + 1);
    const hasta = `${mesDe(d)}-01`;
    try {
      const [c, r, l] = await Promise.all([
        sb.rpc("recepcion_chat_cifras", { p_mes: desde }),
        sb.select("recepcion_chat_resumenes", `select=resumen,generado_en&mes=eq.${desde}`),
        sb.select("recepcion_chats", `select=id,trabajadora,proveedor,recepcion_id,linea,pasada_javi,motivo_javi,temas,pasos,mensajes,coste,revisada,nota_revision,creado_en&prueba=is.false&creado_en=gte.${desde}&creado_en=lt.${hasta}&order=id.desc`),
      ]);
      setCifras(c); setResumen(r?.[0] || null); setChats(l || []);
    } catch (e) { avisar(e.message || "No se ha podido cargar el chat de ayuda", "mal"); setChats([]); }
  }, [mes]);
  useEffect(() => { setCifras(null); setChats(null); setResumen(null); cargar(); }, [cargar]);

  const generar = async () => {
    setGenerando(true);
    try { const r = await sb.fn("recepcion-ayuda", { accion: "resumen", mes }); setResumen({ resumen: r.resumen, generado_en: new Date().toISOString() }); avisar("Resumen hecho"); }
    catch (e) { avisar(e.message || "No se ha podido hacer el resumen", "mal"); }
    setGenerando(false);
  };

  const lista = (chats || []).filter((c) => filtro === "todas" || (filtro === "javi" ? c.pasada_javi : !c.revisada));
  const R = resumen?.resumen;
  return (
    <>
      <div className="head">
        <div><h2>Chat de ayuda</h2><p className="sub">Prueba: las trabajadoras preguntan sus dudas en «Recepcionar pedido». El chat solo explica; lo que es de dirección lo manda a preguntarte por WhatsApp. Tope de gasto: {eur(3)} al día.</p></div>
        <select className="mini-input" value={mes} onChange={(e) => setMes(e.target.value)} aria-label="Mes">{meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}</select>
      </div>
      {!cifras ? <Cargando /> : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10, margin: "8px 0 14px" }}>
            {[["Conversaciones", cifras.conversaciones], ["Preguntas", cifras.preguntas], ["Pasadas a Javi", cifras.pasadas_javi], ["Sin revisar", cifras.sin_revisar], ["Gasto del mes", eur(cifras.coste, 2)]].map(([t, v]) => (
              <div key={t} className="card" style={{ padding: "10px 12px" }}><div className="sub" style={{ margin: 0 }}>{t}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{v}</div></div>
            ))}
          </div>
          {cifras.conversaciones > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginBottom: 14 }}>
              <Ranking titulo="Temas más repetidos" filas={(cifras.temas || []).map((x) => [TEMA[x.tema] || x.tema, x.n])} />
              <Ranking titulo="Dónde se atascan" filas={(cifras.pasos || []).map((x) => [PASO[x.paso] || x.paso, x.n])} />
              <Ranking titulo="Quién pregunta" filas={(cifras.trabajadoras || []).map((x) => [x.nombre, x.n])} />
              <Ranking titulo="Proveedores" filas={(cifras.proveedores || []).map((x) => [x.nombre, x.n])} />
            </div>
          )}
          <div className="card" style={{ padding: 14, marginBottom: 14 }}>
            <div className="head" style={{ marginBottom: 6 }}>
              <div><h2 style={{ fontSize: 16 }}>Resumen de {nombreMes(mes)}</h2>{resumen && <p className="sub">Hecho {hace(resumen.generado_en)}. Vuelve a hacerlo al final del mes para que salgan todas.</p>}</div>
              <button className="btn-p" disabled={generando || !cifras.conversaciones} onClick={generar}>{generando ? "Leyendo las conversaciones…" : resumen ? "Rehacer resumen" : "Hacer resumen"}</button>
            </div>
            {!R ? <p className="sub">{cifras.conversaciones ? "Claude lee todas las conversaciones del mes y te dice los temas que más se repiten, dónde se atascan, cuáles pasó a ti, las respuestas dudosas y qué cambiar en la guía o en la app." : "Este mes aún no hay conversaciones."}</p> : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 14 }}>
                <p style={{ margin: 0 }}>{R.resumen}</p>
                <Bloque titulo="Temas" items={(R.temas || []).map((x) => `${x.tema}${x.veces ? ` (${x.veces})` : ""}: ${x.comentario}`)} />
                <Bloque titulo="Dónde se atascan" items={(R.atascos || []).map((x) => `${x.paso}: ${x.comentario}`)} />
                <Bloque titulo="Pasadas a Javi" items={(R.pasadas_javi || []).map((x) => ({ t: x.por_que, id: x.chat }))} onAbrir={(id) => setAbierto(id)} />
                <Bloque titulo="Respuestas dudosas (revisar)" items={(R.dudosas || []).map((x) => ({ t: x.por_que, id: x.chat }))} onAbrir={(id) => setAbierto(id)} rojo />
                <Bloque titulo="Qué mejorar" items={(R.mejoras || []).map((x) => `${x.donde === "app" ? "App" : x.donde === "reglas" ? "Reglas" : "Guía"}: ${x.propuesta}`)} />
              </div>
            )}
          </div>
          <div className="head">
            <h2 style={{ fontSize: 16 }}>Conversaciones</h2>
            <div className="seg" role="tablist" aria-label="Filtrar conversaciones">
              {[["todas", "Todas"], ["javi", "Pasadas a Javi"], ["sin", "Sin revisar"]].map(([k, t]) => <button key={k} role="tab" aria-selected={filtro === k} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{t}</button>)}
            </div>
          </div>
          {chats === null ? <Cargando /> : !lista.length ? <p className="sub">No hay conversaciones.</p> : (
            <div className="tabla-scroll">
              <table className="ranking">
                <thead><tr><th>Cuándo</th><th>Trabajadora</th><th>Pedido</th><th>Temas</th><th className="r">Mensajes</th><th></th></tr></thead>
                <tbody>
                  {lista.map((c) => (
                    <tr key={c.id}>
                      <td>{hace(c.creado_en)}</td>
                      <td><span className="pn">{c.trabajadora || "—"}</span></td>
                      <td>{c.proveedor || <span className="pf">Sin pedido abierto</span>}{c.recepcion_id && <span className="pf">Recepción {c.recepcion_id}</span>}</td>
                      <td>{(c.temas || []).map((t) => TEMA[t] || t).join(", ") || "—"}{c.pasada_javi && <span className="pf" style={{ color: "#8A5A0B", fontWeight: 700 }}>Pasada a Javi{c.motivo_javi ? `: ${c.motivo_javi}` : ""}</span>}</td>
                      <td className="r">{c.mensajes}</td>
                      <td className="r"><button className="btn-l" onClick={() => setAbierto(c.id)}>{c.revisada ? "Ver" : "Revisar"}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="sub" style={{ marginTop: 14 }}>
            <button className="btn-txt" onClick={() => setVerGuia(true)}>Ver o cambiar la guía que usa el chat</button>
          </p>
        </>
      )}
      {abierto && <Conversacion id={abierto} onClose={() => setAbierto(null)} onCambio={cargar} />}
      {verGuia && <Guia onClose={() => setVerGuia(false)} />}
    </>
  );
}

function Ranking({ titulo, filas }) {
  if (!filas.length) return null;
  return (
    <div>
      <div className="sub" style={{ fontWeight: 700, marginBottom: 4 }}>{titulo}</div>
      {filas.slice(0, 8).map(([t, n]) => <div key={t} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, padding: "2px 0", borderBottom: "1px solid var(--brd, #eee)" }}><span>{t}</span><b>{n}</b></div>)}
    </div>
  );
}
function Bloque({ titulo, items, onAbrir, rojo }) {
  if (!items?.length) return null;
  return (
    <div>
      <div style={{ fontWeight: 700, color: rojo ? "#A3362B" : undefined }}>{titulo}</div>
      <ul style={{ margin: "4px 0 0", paddingLeft: 20 }}>
        {items.map((x, i) => typeof x === "string" ? <li key={i}>{x}</li> : <li key={i}>{x.t} {x.id != null && <button className="btn-txt" onClick={() => onAbrir(x.id)}>ver conversación</button>}</li>)}
      </ul>
    </div>
  );
}

function Conversacion({ id, onClose, onCambio }) {
  const [c, setC] = useState(null);
  const [msgs, setMsgs] = useState(null);
  const [nota, setNota] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    Promise.all([sb.select("recepcion_chats", `select=*&id=eq.${id}`), sb.select("recepcion_chat_mensajes", `select=id,rol,texto,tipo,linea,creado_en&chat_id=eq.${id}&order=id`)])
      .then(([a, b]) => { setC(a?.[0] || null); setNota(a?.[0]?.nota_revision || ""); setMsgs(b || []); }).catch((e) => avisar(e.message, "mal"));
  }, [id]);
  const guardar = async (revisada) => {
    setBusy(true);
    try { await sb.rpc("recepcion_chat_revisar", { p_id: id, p_revisada: revisada, p_nota: nota }); avisar(revisada ? "Marcada como revisada" : "Guardado"); onCambio(); onClose(); }
    catch (e) { avisar(e.message || "No se ha podido guardar", "mal"); }
    setBusy(false);
  };
  return (
    <Panel titulo={c ? `${c.trabajadora || "Trabajadora"} · ${c.proveedor || "sin pedido abierto"}` : "Conversación"} sub={c ? `${new Date(c.creado_en).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" })} · gasto ${eur(c.coste, 2)}${c.pasada_javi ? " · pasada a Javi" : ""}` : null} onClose={onClose}
      pie={c && <><button className="btn-l" disabled={busy} onClick={() => guardar(c.revisada)}>Guardar nota</button>{" "}<button className="btn-p" disabled={busy} onClick={() => guardar(!c.revisada)}>{c.revisada ? "Quitar «revisada»" : "Marcar revisada"}</button></>}>
      {!msgs ? <Cargando /> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {c?.linea && <p className="sub" style={{ margin: 0 }}>Sobre la línea: {c.linea}</p>}
          {msgs.map((m) => (
            <div key={m.id} style={{ alignSelf: m.rol === "trabajadora" ? "flex-end" : "flex-start", maxWidth: "90%", background: m.rol === "trabajadora" ? "#2C2C2C" : m.tipo === "pasar_a_javi" || m.tipo === "tope" || m.tipo === "error" ? "#FBF0DA" : "#fff", color: m.rol === "trabajadora" ? "#fff" : "#2C2C2C", border: m.rol === "trabajadora" ? "none" : "1px solid #EBE3D5", borderRadius: 12, padding: "8px 11px", fontSize: 14, whiteSpace: "pre-wrap" }}>
              {m.rol !== "trabajadora" && m.tipo && m.tipo !== "respuesta" && <div style={{ fontSize: 11.5, fontWeight: 700, color: "#8A5A0B" }}>{m.tipo === "pregunta" ? "Repregunta" : m.tipo === "pasar_a_javi" ? "Pasada a Javi" : m.tipo === "tope" ? "Tope del día / apagado" : "Error"}</div>}
              {m.texto}
            </div>
          ))}
          <label className="sub" style={{ marginTop: 10 }}>Nota (qué estaba mal, qué hay que cambiar)
            <textarea className="mini-input" rows={3} style={{ width: "100%", boxSizing: "border-box" }} value={nota} onChange={(e) => setNota(e.target.value)} />
          </label>
        </div>
      )}
    </Panel>
  );
}

function Guia({ onClose }) {
  const [texto, setTexto] = useState(null);
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { sb.select("recepcion_chat_guia", "select=texto,actualizado_en&id=eq.1").then((r) => { setTexto(r?.[0]?.texto || ""); setInfo(r?.[0]?.actualizado_en || null); }).catch((e) => avisar(e.message, "mal")); }, []);
  const guardar = async () => {
    setBusy(true);
    try { await sb.rpc("recepcion_chat_guardar_guia", { p_texto: texto }); avisar("Guía guardada: el chat la usa desde la próxima pregunta"); onClose(); }
    catch (e) { avisar(e.message || "No se ha podido guardar", "mal"); }
    setBusy(false);
  };
  return (
    <Panel titulo="Guía del chat de ayuda" sub={`Es lo único que sabe el chat (además de las instrucciones de cada pantalla). Cuando cambie la guía de recepción, cámbiala aquí también.${info ? ` Última vez: ${hace(info)}.` : ""}`} onClose={onClose} ancho={760}
      pie={<button className="btn-p" disabled={busy || texto === null} onClick={guardar}>Guardar guía</button>}>
      {texto === null ? <Cargando /> : <textarea className="mini-input" aria-label="Texto de la guía" style={{ width: "100%", minHeight: "60vh", boxSizing: "border-box", fontSize: 13, lineHeight: 1.45 }} value={texto} onChange={(e) => setTexto(e.target.value)} />}
    </Panel>
  );
}
