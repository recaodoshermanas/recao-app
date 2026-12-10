// #273 Producto → Control → Mermas por caducidad: lo que se retira en la revisión de caducidades.
// Casos 1 (caducado sin pegatina), 3 (caducado con pegatina), 4 (con pegatina y 2 días o menos) y 5 (#289: pegatina puesta, 7 días o menos); los dos últimos cuando se retiran.
// Cada merma se apunta sola en Epos desde la app; si Epos no la acepta o el producto no está en Epos, se ve aquí.
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb } from "../../../src/lib/supabase.js";
import { Cargando, avisar } from "../ui.jsx";
import { eur, num } from "../fmt.js";

const mesActual = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date()).slice(0, 7);
const fc = (f) => (f ? new Date(f + "T12:00:00").toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit" }) : "—");
const CASO = { 1: "Caducado sin pegatina", 3: "Caducado con pegatina", 4: "Con pegatina, 2 días o menos", 5: "Pegatina puesta, 7 días o menos" };
const ESTADO = { ok: ["En Epos", "up"], pendiente: ["Enviando a Epos…", ""], enviando: ["Enviando a Epos…", ""], error: ["Epos no la aceptó", "down"], manual: ["No está en Epos: meter en el TPV", "down"], tpv: ["Metida a mano en el TPV", "up"] };

export function MermasCaducidad() {
  const [mes, setMes] = useState(mesActual());
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(null);
  const cargar = useCallback(async () => {
    try { const r = await sb.rpc("caducidades_registro", { p_mes: mes }); setD(r || { filas: [], pendientes: [] }); }
    catch (e) { setD({ filas: [], pendientes: [] }); avisar("No se ha podido cargar el registro", "mal"); }
  }, [mes]);
  useEffect(() => { setD(null); cargar(); }, [cargar]);

  const filas = d?.filas || [];
  const porProducto = useMemo(() => {
    const m = new Map();
    for (const f of filas) {
      const k = f.product_id ? `p${f.product_id}` : `n${f.producto}`;
      const x = m.get(k) || { producto: f.producto, cantidad: 0, coste: 0, veces: 0 };
      x.cantidad += Number(f.cantidad) || 0; x.coste += Number(f.coste) || 0; x.veces += 1;
      m.set(k, x);
    }
    return [...m.values()].sort((a, b) => b.cantidad - a.cantidad || a.producto.localeCompare(b.producto));
  }, [filas]);
  const totalUds = filas.reduce((s, f) => s + (Number(f.cantidad) || 0), 0);
  const totalCoste = filas.reduce((s, f) => s + (Number(f.coste) || 0), 0);
  const conProblema = filas.filter((f) => f.merma_estado === "error" || f.merma_estado === "manual");

  async function accion(fn, f, ok) {
    setBusy(f.id);
    try { const r = await sb.rpc(fn, { p_id: f.id }); if (r && r.ok) { avisar(ok); setTimeout(cargar, fn === "caducidades_merma_reintentar" ? 6000 : 0); } else avisar("No se ha podido", "mal"); }
    catch (e) { avisar("No se ha podido", "mal"); }
    setBusy(null);
  }

  return (
    <>
      <div className="grid sin-margen">
        <div className="card c4 fkpi2"><h2>Unidades retiradas</h2><p className="num">{num(totalUds)}</p><p className="sub">en {filas.length} {filas.length === 1 ? "reporte" : "reportes"} este mes</p></div>
        <div className="card c4 fkpi2"><h2>Coste de lo caducado</h2><p className="num">{eur(totalCoste, 2)}</p><p className="sub">a precio de coste de Epos</p></div>
        <div className="card c4 fkpi2"><h2>Por revisar</h2><p className={`num${conProblema.length ? " down" : ""}`}>{conProblema.length}</p><p className="sub">mermas que no han entrado en Epos</p></div>
      </div>

      {(d?.pendientes || []).length > 0 && (
        <div className="card">
          <div className="head"><div><h2>Con pegatina, pendientes de retirar</h2><p className="sub">Productos con pegatina reportados (casos 4 y 5). El día que caducan le salen como tarea a la principal de mañana; si la marca «No hecho», a la de tarde. Siguen saliendo hasta que alguien los retira.</p></div></div>
          <div className="tabla-scroll"><table className="ranking">
            <thead><tr><th>Producto</th><th className="r">Cant.</th><th>Zona</th><th>Caso</th><th>Caduca</th><th>Reportó</th><th className="r">Veces sin hacer</th></tr></thead>
            <tbody>{d.pendientes.map((p) => (
              <tr key={p.id}><td>{p.producto}</td><td className="r">{num(p.cantidad)}</td><td>{p.zona}</td><td>{CASO[p.caso] || p.caso_txt}</td><td className={p.fecha_caducidad <= new Date().toISOString().slice(0, 10) ? "down" : ""}>{fc(p.fecha_caducidad)}</td><td>{p.quien || "—"} · {fc(p.reportado)}</td><td className="r">{p.no_hechos}</td></tr>
            ))}</tbody>
          </table></div>
        </div>
      )}

      <div className="card">
        <div className="head">
          <div><h2>Mermas por caducidad</h2><p className="sub">Lo apuntado desde la app al retirar un producto en la revisión de caducidades. Las mermas metidas directamente en el TPV no salen aquí.</p></div>
          <label className="sub">Mes <input type="month" value={mes} max={mesActual()} onChange={(e) => e.target.value && setMes(e.target.value)} /></label>
        </div>
        {!d ? <Cargando /> : filas.length === 0 ? <p className="empty">No hay mermas por caducidad apuntadas este mes.</p> : (
          <div className="tabla-scroll"><table className="ranking">
            <thead><tr><th>Fecha</th><th>Producto</th><th className="r">Cant.</th><th>Zona</th><th>Caso</th><th>Caducaba</th><th>Quién</th><th>Epos</th><th /></tr></thead>
            <tbody>{filas.map((f) => { const e = ESTADO[f.merma_estado] || [f.merma_estado, ""]; return (
              <tr key={f.id}>
                <td>{fc(f.fecha)}</td>
                <td>{f.producto}{!f.product_id && <small className="pf"> · escrito a mano</small>}</td>
                <td className="r">{num(f.cantidad)}</td>
                <td>{f.zona}</td>
                <td>{CASO[f.caso] || f.caso_txt}</td>
                <td>{fc(f.fecha_caducidad)}</td>
                <td>{(f.caso === 4 || f.caso === 5) && f.retiro ? <>{f.retiro} <small className="pf">(reportó {f.quien || "—"})</small></> : f.quien || "—"}</td>
                <td className={e[1]} title={f.merma_error || undefined}>{e[0]}</td>
                <td className="r">
                  {f.merma_estado === "error" && f.product_id && <button className="btn-txt" disabled={busy === f.id} onClick={() => accion("caducidades_merma_reintentar", f, "Reintentando en Epos…")}>Reintentar</button>}
                  {(f.merma_estado === "error" || f.merma_estado === "manual") && <button className="btn-txt" disabled={busy === f.id} onClick={() => accion("caducidades_merma_manual_hecha", f, "Marcada como metida en el TPV")}>Ya está en el TPV</button>}
                </td>
              </tr>
            ); })}</tbody>
          </table></div>
        )}
      </div>

      {porProducto.length > 0 && (
        <div className="card">
          <div className="head"><div><h2>Total por producto · {new Date(mes + "-15").toLocaleDateString("es-ES", { month: "long", year: "numeric" })}</h2><p className="sub">Lo que más se caduca este mes</p></div></div>
          <div className="tabla-scroll"><table className="ranking">
            <thead><tr><th>Producto</th><th className="r">Unidades</th><th className="r">Veces</th><th className="r">Coste</th></tr></thead>
            <tbody>{porProducto.map((p) => <tr key={p.producto}><td>{p.producto}</td><td className="r b">{num(p.cantidad)}</td><td className="r">{p.veces}</td><td className="r">{eur(p.coste, 2)}</td></tr>)}</tbody>
          </table></div>
        </div>
      )}
    </>
  );
}
