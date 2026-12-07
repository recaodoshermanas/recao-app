// #274 · Refuerzos cogidos por la propia trabajadora (tabla bolsa_refuerzos; cada una solo ve los suyos).
// Se usan en «Mi horario», «Mis turnos» (eventuales) y «Horas extra» para que el refuerzo salga como un turno más.
import { sb } from "./supabase.js";

// Pablo 07/12: el refuerzo se ve como un turno más, con su color propio (verde azulado)
export const REF_BG = "#2E8C8C";
export const REF_FG = "#FFFFFF";
export const hm = (t) => String(t || "").slice(0, 5);
export const refHorario = (r) => `${hm(r.ini)}–${hm(r.fin)}`;
export const refHoras = (r) => {
  const [a, b] = [hm(r.ini), hm(r.fin)].map((x) => { const [h, m] = x.split(":").map(Number); return h * 60 + m; });
  return Math.round(((b - a) / 60) * 100) / 100;
};
export const hTxtRef = (n) => Number(n).toLocaleString("es-ES", { maximumFractionDigits: 2 });

export async function cargarMisRefuerzos(uid, desde, hasta) {
  const r = await sb.select("bolsa_refuerzos", `select=id,fecha,ini,fin,nota,horas_extra_id&cogido_por=eq.${uid}&estado=eq.cubierto&fecha=gte.${desde}&fecha=lte.${hasta}&order=fecha.asc,ini.asc`);
  return Array.isArray(r) ? r : [];
}

// fecha → [refuerzos]
export const refPorFecha = (lista) => (lista || []).reduce((m, r) => { (m[r.fecha] ||= []).push(r); return m; }, {});
