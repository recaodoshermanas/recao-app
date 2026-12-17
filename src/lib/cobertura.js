// Turnos imprescindibles todos los días.
export const TURNOS_REQUERIDOS = ["Mañana", "Tarde", "Apoyo 1", "Apoyo 2"];

// Turnos que se piden además según el día de la semana (0 = domingo … 6 = sábado).
// Domingos: también un Apoyo 3 (17:00–23:00).
export const TURNOS_REQUERIDOS_POR_DIA = { 0: ["Apoyo 3"] };

// Turnos de trabajo (quien tiene uno de estos ese día no está libre para cubrir otro).
export const TURNOS_TRABAJO = ["Mañana", "Tarde", "Apoyo 1", "Apoyo 2", "Apoyo 3"];

// Texto para explicar la regla en pantalla.
export const REGLA_COBERTURA = "Mañana, Tarde, Apoyo 1 y Apoyo 2 todos los días, y Apoyo 3 los domingos y festivos (salvo Navidad o si dirección lo quita)";

// #302: días con A3 obligatorio según la base de datos (función a3_dias): fecha → { obligatorio, quitado, ... }.
// Incluye los festivos de la lista de dirección y marca los días en que dirección ha quitado el A3.
export const mapaA3 = (filas) => Object.fromEntries((Array.isArray(filas) ? filas : []).map((x) => [x.fecha, x]));

// Turnos que tienen que estar cubiertos en una fecha ("AAAA-MM-DD").
// Si se pasa `a3` (mapa de mapaA3 que cubra esa fecha), manda él para el Apoyo 3; si no, solo domingos.
export function requeridosDe(fecha, a3) {
  if (a3) { const d = a3[fecha]; return [...TURNOS_REQUERIDOS, ...(d && d.obligatorio && !d.quitado ? ["Apoyo 3"] : [])]; }
  const dow = new Date(fecha + "T12:00:00Z").getUTCDay();
  return [...TURNOS_REQUERIDOS, ...(TURNOS_REQUERIDOS_POR_DIA[dow] || [])];
}

// A partir de los horarios ([{usuario_id, fecha, turno}]) devuelve los turnos
// requeridos sin cubrir en cualquier día con horario cargado (no solo los días
// con vacaciones). Cada hueco: {fecha, turno}.
export function huecosCobertura(horarios, a3) {
  const porDia = {};
  for (const h of horarios) { (porDia[h.fecha] = porDia[h.fecha] || []).push(h.turno); }
  const huecos = [];
  for (const fecha of Object.keys(porDia).sort()) {
    const turnos = porDia[fecha];
    for (const t of requeridosDe(fecha, a3)) {
      if (!turnos.includes(t)) huecos.push({ fecha, turno: t });
    }
  }
  return huecos;
}
