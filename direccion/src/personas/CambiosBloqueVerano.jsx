// Personas · Ventanas · Sorteo de verano · Peticiones de cambio a un bloque libre (#300)
// La trabajadora con bloque pide pasarse a uno libre desde la app; dirección ve quién lo pide, qué bloque tiene y cuál pide,
// puede cambiar el destino por otro libre (que empiece dentro de más de 3 meses) y acepta o rechaza.
import { useEffect, useState, useCallback } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { avisar, fechaCorta } from "../ui.jsx";

const errMsg = (e) => { const t = String(e?.message || e || ""); const i = t.indexOf("{"); if (i >= 0) { try { return JSON.parse(t.slice(i)).message || t; } catch (x) { /* noop */ } } return t || "No se ha podido"; };
const ESTADO = { pendiente: "Pendiente", aceptado: "Aceptada", rechazado: "Rechazada" };

export function CambiosBloqueVerano({ ventanaId, bloques, onCambio }) {
  const [lista, setLista] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState({}); // { [id]: { bloque, nota } }
  const cargar = useCallback(async () => {
    try { const r = await sb.rpc("vac_verano_cambios_panel", { p_ventana: ventanaId }); setLista(Array.isArray(r) ? r : []); }
    catch (e) { avisar(errMsg(e), "mal"); setLista([]); }
  }, [ventanaId]);
  useEffect(() => { cargar(); }, [cargar]);
  // #301: desde el aviso del inicio (#/personas/solicitudes/ventanas:<id>) se baja directamente a las peticiones
  const conLista = !!lista;
  useEffect(() => {
    if (!conLista || !window.location.hash.endsWith(`/ventanas:${ventanaId}`)) return;
    const t = setTimeout(() => { const el = document.getElementById(`cambios-bloque-${ventanaId}`); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 150);
    return () => clearTimeout(t);
  }, [conLista, ventanaId]);
  if (!lista) return null;
  const rango = (n) => { const b = (bloques || []).find((x) => x.n === Number(n)); return b ? `${fechaCorta(b.ini)} – ${fechaCorta(b.fin)}` : ""; };
  const pend = lista.filter((c) => c.estado === "pendiente");
  const hist = lista.filter((c) => c.estado !== "pendiente");
  const resolver = async (c, aceptar, dest) => {
    const destino = Number(dest || c.bloque_pedido);
    const nota = sel[c.id]?.nota || "";
    const txt = aceptar
      ? `Se mueven las vacaciones de ${c.nombre} del bloque ${c.bloque_actual} al bloque ${destino} (${rango(destino)}). Su bloque ${c.bloque_actual} queda libre al momento para las demás, y este será su único cambio del año. Se le avisa en la app. ¿Aceptar?`
      : `${c.nombre} se queda con su bloque ${c.bloque_actual} y el bloque ${c.bloque_pedido} vuelve a quedar libre para las demás. Se le avisa en la app y puede pedir otro cambio. ¿Rechazar?`;
    if (!window.confirm(txt)) return;
    setBusy(true);
    try {
      const r = await sb.rpc("vac_verano_cambio_resolver", { p_cambio: c.id, p_aceptar: aceptar, p_bloque: aceptar ? destino : null, p_nota: nota || null });
      if (aceptar && r && r.dias_sin_turno_guardado > 0) avisar(`Cambio hecho. Revisa a mano en el cuadrante ${r.dias_sin_turno_guardado} días del bloque ${c.bloque_actual} que no tenían turno guardado debajo`, "mal");
      else avisar(aceptar ? "Cambio aceptado y puesto en el calendario" : "Petición rechazada");
      await cargar(); onCambio && onCambio();
    } catch (e) { avisar(errMsg(e), "mal"); await cargar(); }
    setBusy(false);
  };

  return (
    <div id={`cambios-bloque-${ventanaId}`} style={{ marginTop: 16, scrollMarginTop: 80 }}>
      <h4 style={{ margin: "0 0 4px", fontSize: 14 }}>Peticiones de cambio a un bloque libre {pend.length ? `(${pend.length} pendiente${pend.length > 1 ? "s" : ""})` : ""}</h4>
      <p className="sub" style={{ margin: "0 0 6px" }}>Desde «Mis vacaciones», quien tiene bloque puede pedir pasarse a uno libre. Mientras la petición está pendiente, ese bloque no se ofrece a nadie más. Solo se puede llevar a un bloque libre que empiece dentro de más de 3 meses, y cada persona tiene un único cambio aceptado al año.</p>
      {pend.length === 0 && <p className="sub" style={{ margin: 0 }}>No hay peticiones pendientes.</p>}
      {pend.map((c) => {
        const eleg = c.elegibles || [];
        const pedidoVale = eleg.some((b) => b.n === c.bloque_pedido);
        const destino = sel[c.id]?.bloque || (pedidoVale ? String(c.bloque_pedido) : "");
        return (
          <div key={c.id} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", padding: "8px 0", borderTop: "1px solid var(--line)" }}>
            <span style={{ flex: "1 1 220px" }}>
              <b>{c.nombre}</b>: tiene el <b>B{c.bloque_actual}</b> ({rango(c.bloque_actual)}) y pide el <b>B{c.bloque_pedido}</b> ({rango(c.bloque_pedido)})
              <span className="pf">Pedido el {fechaCorta(c.creado_en)}{!pedidoVale ? " · el bloque pedido ya no se puede dar (empieza dentro de 3 meses o menos)" : ""}</span>
            </span>
            <label className="campo" style={{ marginBottom: 0 }}>Bloque de destino
              <select value={destino} onChange={(e) => setSel({ ...sel, [c.id]: { ...sel[c.id], bloque: e.target.value } })}>
                <option value="">Elige…</option>
                {eleg.map((b) => <option key={b.n} value={b.n}>B{b.n} ({fechaCorta(b.ini)} – {fechaCorta(b.fin)}){b.n === c.bloque_pedido ? " · el que pide" : ""}</option>)}
              </select>
            </label>
            <label className="campo" style={{ marginBottom: 0, minWidth: 180 }}>Nota para ella (opcional)
              <input value={sel[c.id]?.nota || ""} onChange={(e) => setSel({ ...sel, [c.id]: { ...sel[c.id], nota: e.target.value } })} />
            </label>
            <button className="btn-p" disabled={busy || !destino} onClick={() => resolver(c, true, destino)}>Aceptar</button>
            <button className="btn-l" disabled={busy} onClick={() => resolver(c, false)}>Rechazar</button>
          </div>
        );
      })}
      {hist.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary className="sub" style={{ cursor: "pointer" }}>Peticiones ya resueltas ({hist.length})</summary>
          <ul className="sub" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {hist.map((c) => (
              <li key={c.id}>{c.nombre}: B{c.bloque_actual} → pidió B{c.bloque_pedido} · <b>{ESTADO[c.estado] || c.estado}</b>{c.estado === "aceptado" && c.bloque_final !== c.bloque_pedido ? ` (a B${c.bloque_final})` : ""} el {fechaCorta(c.resuelto_en)}{c.resuelto_por ? ` por ${c.resuelto_por}` : ""}{c.nota ? ` · ${c.nota}` : ""}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
