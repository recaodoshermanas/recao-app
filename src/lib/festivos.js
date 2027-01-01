// Festivos (nacionales, de Andalucía y locales de Dos Hermanas) y plus por trabajarlos.
// La lista vive en la tabla `festivos`; dirección la mantiene desde Personas → Horarios → Festivos.
import { sb } from "./supabase.js";
import { horasTurno, horasPagoNavidad, NAV_DIAS_FEST } from "./turnos.js";

export const AMBITOS = { nacional: "Nacional", andalucia: "Andalucía", local: "Local (Dos Hermanas)" };

// Plus por trabajar un festivo: 37,50 € más del salario diario en un turno de 8 h, proporcional en turnos más cortos (Pablo, solicitud #6).
export const PLUS_FESTIVO_8H = 37.5;

// fecha "AAAA-MM-DD" → { fecha, nombre, ambito } de los festivos activos entre dos fechas
export async function cargarFestivos(desde, hasta) {
  const r = await sb.select("festivos", `select=fecha,nombre,ambito&activo=eq.true&fecha=gte.${desde}&fecha=lte.${hasta}&order=fecha.asc`);
  return Object.fromEntries((r || []).map((f) => [f.fecha, f]));
}

// Horas de un turno un día concreto (con las variantes de fin de semana), p. ej. "Apoyo 3" un martes → 5
export function horasDeTurno(turno, fecha) {
  const t = horasTurno(turno, fecha);
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(t || "");
  if (!m) return 0;
  const ini = +m[1] * 60 + +m[2]; let fin = +m[3] * 60 + +m[4];
  if (fin <= ini) fin += 24 * 60;
  return (fin - ini) / 60;
}

// #162: horas que se pagan un día concreto (el 24 y 31/12 el turno normal; el 25/12, 1/1 y 6/1 un turno normal doble)
export function horasPagoDeTurno(turno, fecha) {
  const n = horasPagoNavidad(turno, fecha);
  return n != null ? n : horasDeTurno(turno, fecha);
}
// #162: el 25/12, 1/1 y 6/1 no hay plus festivo: lo sustituye el turno doble
export const plusFestivoDia = (fecha, horas) => (NAV_DIAS_FEST.includes(fecha) ? 0 : plusFestivo(horas));

// #59: 37,50 € por un turno de 8 h; si dura otra cosa, la parte proporcional redondeada hacia arriba al euro (6 h = 29 €).
// La misma regla está en la base de datos (función extras_auto, que lo mete en Efectivo de sobres y Salarios).
// #311: lo mismo que calcula el servidor (extras_auto) para la pantalla «Plus festivos».
// 25/12, 1/1 y 6/1: la plantilla con nómina cobra un turno extra (64 € Mañana/Tarde, 48 € apoyos); eventuales y sueldo por horas ya lo cobran en su turno.
// Resto de festivos: 37,50 € por 8 h (proporcional); eventuales desde el 1/1/2027, 29 € en 8 h o 22 € en 6 h (proporcional).
export function plusFestivoPersona({ fecha, turno, horas, eventual, porHoras }) {
  if (NAV_DIAS_FEST.includes(fecha)) {
    if (eventual) return { importe: 0, nota: "Eventual: lo cobra en su turno (+75 %)" };
    if (porHoras) return { importe: 0, nota: "Cobra por horas: va en su sueldo" };
    const h = turno === "Mañana" || turno === "Tarde" ? 8 : 6;
    return { importe: h === 8 ? 64 : 48, nota: `Navidad · turno extra (cobra doble) · ${h} h` };
  }
  if (!horas) return { importe: 0, nota: "" };
  if (eventual && fecha >= "2027-01-01") return { importe: horas === 8 ? 29 : Math.ceil((22 * horas) / 6), nota: "" };
  return { importe: plusFestivo(horas), nota: "" };
}
export const plusFestivo = (horas) => (!horas ? 0 : horas === 8 ? PLUS_FESTIVO_8H : Math.ceil((PLUS_FESTIVO_8H * horas) / 8));
