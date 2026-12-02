// Pantallas que vienen tal cual de la app (src/views/owner). Es el mismo código:
// lo que se arregle allí se arregla aquí, y al revés.
import { CabFacturas } from "./finanzas/DiaFacil.jsx"; // #149
import { Plegable } from "./finanzas/Facil.jsx"; // #149
import { DatosMesView } from "../../src/views/owner/DatosMesView.jsx";
import { Tesoreria } from "./finanzas/Tesoreria.jsx"; // #89: sustituye a TesoreriaView (saldo estimado)
import { HistoriaDinero } from "./finanzas/HistoriaDinero.jsx"; // #153
import { AjustesView } from "../../src/views/owner/AjustesView.jsx";
import { AnalyticaView } from "../../src/views/owner/AnalyticaView.jsx";
import { Seleccion } from "./personas/Acogida.jsx"; // #230: Candidatas · Ranking · Acogida
import { WorkerView } from "../../src/views/WorkerView.jsx";
import { PaqueteTrimestre } from "./finanzas/PaqueteTrimestre.jsx";

const NECESITA_DATOS = new Set(["finanzas"]);

export function Legado({ area, sub, datos, user, mesFoco, onEditMonth, extra }) {
  const { facturas, monthlyData, proveedores, config, loading, error, reload } = datos;

  if (NECESITA_DATOS.has(area)) {
    if (loading) return <div className="state">Cargando…</div>;
    if (error) return (
      <div className="state">
        <div>No se han podido cargar los datos.<br /><button className="btn" onClick={reload}>Reintentar</button></div>
      </div>
    );
  }

  const v = `${area}/${sub}`;
  let vista = null;
  switch (v) {
    case "personas/seleccion": vista = <Seleccion user={user} extra={extra} />; break;
    case "finanzas/tesoreria": vista = <Tesoreria />; break;
    case "finanzas/historia": vista = <HistoriaDinero />; break;
    case "finanzas/cierre": vista = <DatosMesView facturas={facturas} monthlyData={monthlyData} config={config} onReload={reload} initialMonth={mesFoco} ancho={820} />; break;
    case "finanzas/facturas": vista = <><CabFacturas facturas={facturas} /><Plegable titulo="Facturas, filtros y paquete del trimestre" abierta><PaqueteTrimestre facturas={facturas} /><WorkerView facturas={facturas} proveedores={proveedores} onReload={reload} user={user} panel /></Plegable></>; break;
    case "producto/analitica": vista = <AnalyticaView />; break;
    case "ajustes/general": vista = <AjustesView currentUser={user} />; break;
    default: vista = <div className="state">Esta sección aún no existe.</div>;
  }
  return <div className="legado">{vista}</div>;
}
