// Plantilla · Turnos para cubrir (Mañana y Tarde de los días que libra)
//  · Apoyo: cubre cambiando uno de sus días de apoyo de esa semana (+2/+3 h)
//  · Principal: trabaja su día libre (+8 h); si se queda sin descanso semanal,
//    la app le propone un descanso compensatorio
//  · #269: quien ese día tiene un apoyo puede cambiarlo por el turno principal
//    (su apoyo sale a la bolsa de eventuales; + horas de diferencia)
//  · #292: las apoyos también ven los turnos de apoyo de sus días de descanso y eligen:
//    librar otro apoyo de esa semana (que no sea más largo) o trabajarlo como horas complementarias.
//    Si les quedarían 11 h de descanso entre jornadas, tienen que aceptarlo antes.
import { useState, useEffect, useCallback, useMemo } from "react";
import { F, SF, C, btnDark } from "../../lib/styles.js";
import { sb } from "../../lib/supabase.js";
import { IcoCheck } from "../../lib/icons.jsx";
import {
  BOLSA_ACTIVA, TELEFONO_DIRECCION, DIAS_SOLTAR, horarioDe, horasDe, fechaLarga, fechaCorta, mesLargo,
  hoyYmd, plazo, diasHasta, horaCorta, motivo,
} from "../../lib/bolsa.js";
import { card, seccion, btnNo, btnSi, btnTexto, ShiftChip, DateBlock, PlazoChip, Toast, Hoja, Fila, PreferenciaAvisos } from "../bolsa/BolsaUI.jsx";
import { useRefuerzosBolsa, porFecha } from "../bolsa/RefuerzosBolsa.jsx"; // #271: refuerzos en la misma lista

const tel = TELEFONO_DIRECCION.replace(/\s/g, "");

export function CubrirTurnosView({ user }) {
  const esApoyo = user.jornada === "apoyo";
  const [ofertas, setOfertas] = useState([]);
  const [misApoyos, setMisApoyos] = useState({}); // fecha → «Apoyo 1» (para el cambio del mismo día, #269)
  const [mias, setMias] = useState([]);         // coberturas que he cogido
  const [pend, setPend] = useState([]);         // mis descansos compensatorios pendientes
  const [emailOn, setEmailOn] = useState(true);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState(null);
  const [prev, setPrev] = useState(null);       // bolsa_previsualizar
  const [elegido, setElegido] = useState(null); // fecha del día de apoyo que libra
  const [modo, setModo] = useState(null);       // #292: libra_dia | complementarias (apoyo cogiendo un turno de apoyo)
  const [acepta11, setAcepta11] = useState(false); // #292: acepta 11 h de descanso entre jornadas
  const [fase, setFase] = useState(null);       // confirmar | ok | motivo | soltar
  const [mot, setMot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const avisar = (t) => { setToast(t); setTimeout(() => setToast(""), 2600); };
  // Solo el cambio a otro día de la semana pide elegir día (no el cambio del mismo día, #269)
  const apoyoApoyo = !!(prev && prev.tipo === "apoyo_apoyo"); // #292
  const necesitaDia = !!(prev && (prev.tipo === "apoyo_cambio" || (apoyoApoyo && modo === "libra_dia")));
  const faltaOpcion = apoyoApoyo && (!modo || (prev.pide_11h && !acepta11));

  const load = useCallback(async () => {
    try {
      const hoy = hoyYmd();
      const [o, m, p, u, ha] = await Promise.all([
        sb.rpc("bolsa_disponibles"),
        sb.select("bolsa_turnos", `select=*&cogido_por=eq.${user.id}&estado=eq.cubierto&fecha=gte.${hoy}&order=fecha.asc`),
        sb.select("bolsa_turnos", `select=*&descanso_de=eq.${user.id}&estado=eq.abierto&sin_quitar=is.false&order=fecha.asc`),
        sb.select("usuarios", `select=avisos_email&id=eq.${user.id}`),
        sb.select("horarios", `select=fecha,turno&usuario_id=eq.${user.id}&fecha=gte.${hoy}&turno=like.Apoyo*`).catch(() => []),
      ]);
      setMisApoyos(Object.fromEntries((ha || []).map(h => [h.fecha, h.turno])));
      setOfertas((o || []).filter(x => x.destino === "plantilla"));
      setMias(m); setPend(p);
      if (u && u[0]) setEmailOn(u[0].avisos_email !== false);
    } catch (e) { avisar("No se han podido cargar los turnos."); }
    setLoading(false);
  }, [user.id]);
  useEffect(() => { load(); }, [load]);

  const pendientes = useMemo(() => ofertas.filter(o => !o.rechazado), [ofertas]);
  const descartadas = useMemo(() => ofertas.filter(o => o.rechazado), [ofertas]);
  const ref = useRefuerzosBolsa(); // #271
  const cerrar = () => { setSel(null); setPrev(null); setElegido(null); setModo(null); setAcepta11(false); setFase(null); setMot(null); };

  const abrir = async (o) => {
    setSel(o); setFase("cargando"); setElegido(null); setModo(null); setAcepta11(false);
    try {
      const r = await sb.rpc("bolsa_previsualizar", { p_id: o.id });
      if (r && r.ok) { setPrev(r); setFase("confirmar"); }
      else { setMot(motivo(r && r.motivo)); setFase("motivo"); load(); }
    } catch (e) { setMot({ titulo: "Error de conexión", texto: "Inténtalo de nuevo en un momento." }); setFase("motivo"); }
  };

  const confirmar = async () => {
    if (!sel || busy || (necesitaDia && !elegido) || faltaOpcion) return;
    setBusy(true);
    try {
      const r = apoyoApoyo
        ? await sb.rpc("aceptar_turno_bolsa_opcion", { p_id: sel.id, p_cambio_fecha: modo === "libra_dia" ? elegido : null, p_modo: modo, p_acepta_11h: !!acepta11 }) // #292
        : await sb.rpc("aceptar_turno_bolsa", { p_id: sel.id, p_cambio_fecha: necesitaDia ? elegido : null });
      if (r && r.ok) { setFase("ok"); load(); }
      else { setMot(motivo(r && r.motivo)); setFase("motivo"); load(); }
    } catch (e) { setMot({ titulo: "No se ha podido cubrir", texto: "Ha fallado la conexión. Inténtalo de nuevo." }); setFase("motivo"); }
    setBusy(false);
  };

  const responder = async (o, noPuedo) => {
    setOfertas(p => p.map(x => x.id === o.id ? { ...x, rechazado: noPuedo } : x));
    try {
      await sb.rpc(noPuedo ? "rechazar_turno_bolsa" : "deshacer_rechazo_turno_bolsa", { p_id: o.id });
      avisar(noPuedo ? "Gracias por avisar. No te avisaremos más de este turno." : "Vuelve a estar en tu lista.");
    } catch (e) { load(); }
  };

  const soltar = async () => {
    if (!sel || busy) return;
    setBusy(true);
    try {
      const r = await sb.rpc("soltar_turno_bolsa", { p_id: sel.id });
      if (r && r.ok) { cerrar(); avisar("Turno devuelto a la bolsa. Todo vuelve a como estaba."); load(); }
      else { setMot(motivo(r && r.motivo)); setFase("motivo"); }
    } catch (e) { setMot({ titulo: "No se ha podido soltar", texto: "Inténtalo de nuevo." }); setFase("motivo"); }
    setBusy(false);
  };

  const cambiarEmail = async (v) => { setEmailOn(v); try { await sb.rpc("bolsa_set_avisos_email", { p_email: v }); } catch (e) { setEmailOn(!v); } };

  if (!BOLSA_ACTIVA) return <div style={{ padding: 30, fontFamily: F, color: C.mut, textAlign: "center" }}>Esta sección aún no está activa.</div>;

  const opcion = prev && prev.opciones ? prev.opciones.find(o => o.fecha === elegido) : null;
  const mismoDia = prev && prev.tipo === "apoyo_mismo_dia";

  return (
    <div style={{ padding: "16px 16px 40px", maxWidth: 540, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ ...card, flexDirection: "column", alignItems: "stretch", gap: 8, padding: 16 }}>
        <div style={{ fontFamily: SF, fontSize: 17, color: C.char }}>Turnos de Mañana y Tarde sin cubrir</div>
        <div style={{ fontFamily: F, fontSize: 13.5, color: C.mut, lineHeight: 1.5 }}>
          Solo ves los de <strong style={{ color: C.char }}>los días que libras</strong> o <strong style={{ color: C.char }}>en los que tienes un apoyo</strong> (lo cambias por el turno), y con 12 h de descanso entre turnos. Salen con 3 semanas de antelación: responde lo antes posible. Se lo queda la primera que acepta.
        </div>
        <div style={{ fontFamily: F, fontSize: 13.5, color: C.mut, lineHeight: 1.5 }}>
          {esApoyo
            ? <>Tienes <strong style={{ color: C.char }}>prioridad las primeras 48 h</strong>. A cambio libras uno de tus días de apoyo de esa misma semana y se te apuntan como extra <strong style={{ color: C.char }}>las horas de diferencia</strong> entre los dos turnos. También ves <strong style={{ color: C.char }}>los turnos de apoyo de tus días de descanso</strong>: eliges si libras otro día o lo trabajas como horas complementarias.</>
            : <>Trabajas tu día libre y se te pagan <strong style={{ color: C.char }}>8 h extra</strong>. Si esa semana te quedas sin tu descanso, te proponemos otro día para descansar.</>}
        </div>
      </div>

      {pend.map(p => (
        <div key={p.id} style={{ ...card, flexDirection: "column", alignItems: "stretch", gap: 6, border: "1.5px dashed #E0B94A", background: "#FFFBF0" }}>
          <div style={{ fontFamily: SF, fontSize: 16, color: C.char }}>Descanso pendiente · {fechaLarga(p.fecha)}</div>
          <div style={{ fontFamily: F, fontSize: 13, color: C.mut, lineHeight: 1.45 }}>Tu {p.turno} de ese día está en la bolsa para que puedas descansar. <strong style={{ color: C.char }}>Hasta que alguien lo coja, sigues trabajándolo.</strong></div>
        </div>
      ))}

      {loading ? <div style={{ fontFamily: F, fontSize: 13, color: C.mut, textAlign: "center", padding: 24 }}>Cargando…</div>
        : pendientes.length + ref.pend.length === 0 ? (
          <div style={{ ...card, flexDirection: "column", alignItems: "center", textAlign: "center", padding: 22, borderStyle: "dashed" }}>
            <div style={{ fontFamily: SF, fontSize: 17, color: C.char }}>Nada pendiente</div>
            <div style={{ fontFamily: F, fontSize: 13, color: C.mut }}>Te avisaremos si sale algún turno en tus días libres.</div>
          </div>
        ) : [...pendientes, ...ref.pend.map(r => ({ ...r, _ref: true }))].sort(porFecha).map(o => {
          if (o._ref) return ref.tarjeta(o); // #271
          const cambioDia = o.tipo === "apoyo_mismo_dia";
          const prio = (esApoyo || cambioDia) && o.prioridad_apoyo_hasta && new Date(o.prioridad_apoyo_hasta) > new Date();
          return (
            <div key={o.id} style={{ ...card, flexDirection: "column", alignItems: "stretch", gap: 12, border: plazo(o.fecha).urgente ? "1.5px solid #E9B9B0" : card.border }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <DateBlock f={o.fecha} />
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                  <ShiftChip turno={o.turno} />
                  <span style={{ fontFamily: F, fontSize: 16.5, fontWeight: 700, color: C.char }}>{horarioDe(o.turno, o.fecha)}</span>
                  {cambioDia && misApoyos[o.fecha]
                    ? <span style={{ fontFamily: F, fontSize: 13, fontWeight: 600, color: C.char }}>Cambiar tu {misApoyos[o.fecha]} por la {o.turno} · {horarioDe(o.turno, o.fecha)}</span>
                    : <span style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>
                    {o.origen === "descanso_comp" ? "Descanso de una compañera · " : o.origen === "cambio" ? "Cambio de turno de una compañera · " : ""}{cambioDia ? "cambias tu apoyo de ese día" : o.tipo === "apoyo_apoyo" ? "libras otro día o lo haces como horas complementarias" : esApoyo ? "cambias un día de apoyo" : `${horasDe(o.turno, o.fecha)} h extra`}
                  </span>}
                </div>
                <PlazoChip f={o.fecha} />
              </div>
              {prio && <div style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: "#8A6410", background: "#FBF0DA", borderRadius: 9, padding: "6px 10px", alignSelf: "flex-start" }}>Prioridad para apoyos hasta el {horaCorta(o.prioridad_apoyo_hasta)}</div>}
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => responder(o, true)} style={btnNo}>No puedo</button>
                <button onClick={() => abrir(o)} style={btnSi}>{cambioDia ? "Lo cojo" : "Lo cubro"}</button>
              </div>
            </div>
          );
        })}

      {descartadas.length > 0 && (
        <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, textAlign: "center" }}>
          Has dicho que no puedes a {descartadas.length} turno{descartadas.length > 1 ? "s" : ""}.{" "}
          {descartadas.map(o => <button key={o.id} onClick={() => responder(o, false)} style={{ border: "none", background: "none", color: C.goldSub, fontFamily: F, fontSize: 12.5, fontWeight: 700, textDecoration: "underline", cursor: "pointer", padding: "4px 2px" }}>{fechaCorta(o.fecha)}: al final sí puedo</button>)}
        </div>
      )}

      {ref.desc.map(ref.descartado)}

      {mias.length + ref.mios.length > 0 && <>
        <div style={seccion}>Turnos que estás cubriendo</div>
        {[...mias, ...ref.mios.map(r => ({ ...r, _ref: true }))].sort(porFecha).map(m => m._ref ? ref.mio(m) : (
          <div key={m.id} style={{ ...card, flexDirection: "column", alignItems: "stretch", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <DateBlock f={m.fecha} />
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
                <ShiftChip turno={m.turno} />
                <span style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>
                  {m.apoyo_modo === "complementarias" ? `En tu día de descanso · +${horasDe(m.turno, m.fecha)} h complementarias` : m.cogido_como === "apoyo_cambio" && m.cambio_fecha === m.fecha ? `Cambio desde tu ${m.cambio_turno} · +${horasDe(m.turno, m.fecha) - horasDe(m.cambio_turno, m.fecha)} h` : m.cogido_como === "apoyo_cambio" ? `A cambio libras tu ${m.cambio_turno} del ${fechaCorta(m.cambio_fecha)} · +${horasDe(m.turno, m.fecha) - horasDe(m.cambio_turno, m.cambio_fecha)} h` : `+${horasDe(m.turno, m.fecha)} h extra`}
                </span>
              </div>
            </div>
            {diasHasta(m.fecha) >= DIAS_SOLTAR
              ? <button onClick={() => { setSel(m); setFase("soltar"); }} style={{ alignSelf: "flex-start", minHeight: 38, padding: "0 12px", border: `1.5px solid ${C.brd}`, borderRadius: 11, background: "#fff", fontFamily: F, fontSize: 13, fontWeight: 600, color: C.char, cursor: "pointer" }}>Ya no puedo</button>
              : <a href={`tel:${tel}`} style={{ fontFamily: F, fontSize: 13, fontWeight: 700, color: C.goldSub }}>¿No puedes? Llama a dirección · {TELEFONO_DIRECCION}</a>}
          </div>
        ))}
      </>}

      <PreferenciaAvisos email={emailOn} onChange={cambiarEmail} />
      {ref.hoja}
      <Toast texto={toast} />

      {fase && sel && (
        <Hoja etiqueta="Cubrir turno">
          {fase === "cargando" && <div style={{ fontFamily: F, fontSize: 14, color: C.mut, textAlign: "center", padding: 20 }}>Comprobando…</div>}

          {fase === "confirmar" && prev && (<>
            <div style={{ fontFamily: SF, fontSize: 23, color: C.char }}>{mismoDia ? `Cambias tu ${prev.apoyo.turno} del ${fechaCorta(sel.fecha)}` : `Cubres el ${fechaCorta(sel.fecha)}`}</div>
            <div style={{ background: C.cream, borderRadius: 14, padding: "12px 14px", display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontFamily: F, fontSize: 15, fontWeight: 700, color: C.char, flex: 1 }}>{fechaLarga(sel.fecha)}</span>
              <ShiftChip turno={sel.turno} /><span style={{ fontFamily: F, fontSize: 13, fontWeight: 600 }}>{horarioDe(sel.turno, sel.fecha)}</span>
            </div>

            {mismoDia && (<>
              <div style={{ background: "#FFF8E6", border: `1.5px solid ${C.gold}`, borderRadius: 14, padding: "12px 14px", fontFamily: F, fontSize: 14, lineHeight: 1.5, color: C.char }}>
                Pasas de <strong>{prev.apoyo.turno}, {prev.apoyo.horario}</strong> a <strong>{sel.turno}, {prev.horario}</strong>. Tu {prev.apoyo.turno} sale a la bolsa de eventuales. Se te suman <strong>{prev.extra} h extra</strong> en {mesLargo(sel.fecha)}.
              </div>
              <div style={{ background: C.cream, borderRadius: 14, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
                <Fila etiqueta="En tu horario">{prev.apoyo.turno} → {sel.turno}</Fila>
                <Fila etiqueta="Tus días libres">Los mismos</Fila>
                <Fila etiqueta="Horas extra">+{prev.extra} h en {mesLargo(sel.fecha)}</Fila>
              </div>
            </>)}

            {apoyoApoyo && (<>
              <div style={{ fontFamily: F, fontSize: 13.5, fontWeight: 700, color: C.char }}>¿Cómo lo cubres?</div>
              {[["libra_dia", "Libro otro día", "Libras uno de tus apoyos de esa semana (que no sea más largo). Se te apunta solo la diferencia de horas."], ["complementarias", "Lo trabajo como horas complementarias", `No libras ningún otro día. Se te apuntan las ${horasDe(sel.turno, sel.fecha)} h como horas complementarias.`]].map(([k, t, d]) => {
                const on = modo === k;
                return (
                  <button key={k} onClick={() => { setModo(k); setElegido(null); }} aria-pressed={on} style={{ padding: "10px 14px", borderRadius: 14, display: "flex", alignItems: "flex-start", gap: 12, cursor: "pointer", textAlign: "left", background: on ? "#FFF8E6" : "#fff", border: on ? `2px solid ${C.gold}` : `1.5px solid ${C.brd}` }}>
                    <span style={{ width: 18, height: 18, marginTop: 2, borderRadius: "50%", boxSizing: "border-box", flexShrink: 0, border: on ? `6px solid ${C.char}` : "2px solid #C9C0B0" }} />
                    <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontFamily: F, fontSize: 14.5, fontWeight: 700, color: C.char }}>{t}</span>
                      <span style={{ fontFamily: F, fontSize: 12.5, color: C.mut, lineHeight: 1.4 }}>{d}</span>
                    </span>
                  </button>
                );
              })}
              {modo === "complementarias" && (
                <div style={{ background: C.cream, borderRadius: 14, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
                  <Fila etiqueta="En tu horario">Descanso → {sel.turno}</Fila>
                  <Fila etiqueta="Tus días libres">Ese día ya no descansas</Fila>
                  <Fila etiqueta="Horas complementarias">+{horasDe(sel.turno, sel.fecha)} h en {mesLargo(sel.fecha)}</Fila>
                </div>
              )}
              {prev.pide_11h && (
                <label style={{ background: "#FBF0DA", borderRadius: 14, padding: "12px 14px", display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer", fontFamily: F, fontSize: 13.5, lineHeight: 1.5, color: "#6A4A08" }}>
                  <input type="checkbox" checked={acepta11} onChange={(e) => setAcepta11(e.target.checked)} style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0 }} />
                  <span>Si coges este turno tendrás <strong>11 horas de descanso entre jornadas</strong>. ¿Estás de acuerdo?</span>
                </label>
              )}
            </>)}

            {(prev.tipo === "apoyo_cambio" || (apoyoApoyo && modo === "libra_dia")) && (<>
              <div style={{ fontFamily: F, fontSize: 13.5, fontWeight: 700, color: C.char }}>¿Qué día de esa semana libras a cambio?</div>
              {(prev.opciones || []).length === 0 && <div style={{ fontFamily: F, fontSize: 13, color: C.red }}>{apoyoApoyo ? "No tienes esa semana ningún apoyo que puedas librar (tiene que ser igual o más corto). Puedes cogerlo como horas complementarias." : "No tienes días de apoyo esa semana para cambiar."}</div>}
              {(prev.opciones || []).map(op => {
                const on = elegido === op.fecha;
                return (
                  <button key={op.fecha} onClick={() => setElegido(op.fecha)} aria-pressed={on} style={{ minHeight: 48, padding: "0 14px", borderRadius: 14, display: "flex", alignItems: "center", gap: 12, cursor: "pointer", background: on ? "#FFF8E6" : "#fff", border: on ? `2px solid ${C.gold}` : `1.5px solid ${C.brd}` }}>
                    <span style={{ width: 18, height: 18, borderRadius: "50%", boxSizing: "border-box", flexShrink: 0, border: on ? `6px solid ${C.char}` : "2px solid #C9C0B0" }} />
                    <span style={{ flex: 1, textAlign: "left", fontFamily: F, fontSize: 14.5, fontWeight: 600, color: C.char }}>{fechaLarga(op.fecha)}</span>
                    <ShiftChip turno={op.turno} />
                    <span style={{ fontFamily: F, fontSize: 12.5, color: C.mut }}>+{op.extra} h</span>
                  </button>
                );
              })}
              {opcion && (
                <div style={{ background: C.cream, borderRadius: 14, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
                  <Fila etiqueta="Tus días libres">Los mismos, solo cambia cuál</Fila>
                  <Fila etiqueta="Horas extra">+{opcion.extra} h en {mesLargo(sel.fecha)}</Fila>
                  <Fila etiqueta={`Tu ${opcion.turno}`}>Pasa a la bolsa</Fila>
                </div>
              )}
            </>)}

            {prev.tipo === "principal_extra" && (<>
              <div style={{ background: C.cream, borderRadius: 14, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
                <Fila etiqueta="En tu horario">Descanso → {sel.turno}</Fila>
                <Fila etiqueta="Horas extra">+{prev.horas} h en {mesLargo(sel.fecha)}</Fila>
              </div>
              {prev.descanso && prev.descanso.necesario && (prev.descanso.fecha ? (
                <div style={{ background: "#FFFBF0", border: "1.5px dashed #E0B94A", borderRadius: 14, padding: "12px 14px", fontFamily: F, fontSize: 13, lineHeight: 1.5, color: "#6A4A08" }}>
                  <strong>Esa semana te quedas sin tu descanso.</strong> Te proponemos descansar el <strong>{fechaLarga(prev.descanso.fecha)}</strong>. Tu {prev.descanso.turno} de ese día sale a la bolsa y <strong>sigues trabajándolo hasta que alguien lo coja</strong>.
                </div>
              ) : (
                <div style={{ background: "#FBF0DA", borderRadius: 14, padding: "12px 14px", fontFamily: F, fontSize: 13, lineHeight: 1.5, color: "#6A4A08" }}>
                  <strong>Esa semana te quedas sin tu descanso</strong> y no hemos encontrado un día para compensarlo. Dirección te lo organizará.
                </div>
              ))}
            </>)}

            <button onClick={confirmar} disabled={busy || (necesitaDia && !elegido) || faltaOpcion} style={{ ...btnDark, fontSize: 17, opacity: busy || (necesitaDia && !elegido) || faltaOpcion ? 0.45 : 1 }}>{busy ? "Guardando…" : mismoDia ? "Confirmar" : necesitaDia ? "Sí, hago el cambio" : "Sí, lo cubro"}</button>
            <button onClick={cerrar} style={btnTexto}>Ahora no</button>
          </>)}

          {fase === "ok" && (<>
            <span style={{ width: 62, height: 62, borderRadius: "50%", background: C.gold, display: "flex", alignItems: "center", justifyContent: "center", alignSelf: "center" }}><IcoCheck size={32} color={C.goldDark} sw={2.6} /></span>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontFamily: SF, fontSize: 24, color: C.char }}>¡Gracias, {(user.nombre || "").split(" ")[0]}!</div>
              <div style={{ fontFamily: F, fontSize: 14, color: C.mut, lineHeight: 1.5, marginTop: 6 }}>
                {mismoDia ? `Ya está en tu horario: el ${fechaCorta(sel.fecha)} haces ${sel.turno} en vez de tu ${prev.apoyo.turno}. +${prev.extra} h apuntadas.` : necesitaDia && opcion ? `Ya está en tu horario: el ${fechaCorta(sel.fecha)} haces ${sel.turno} y el ${fechaCorta(opcion.fecha)} descansas. +${opcion.extra} h apuntadas.` : apoyoApoyo ? `Ya está en tu horario. +${horasDe(sel.turno, sel.fecha)} h complementarias apuntadas.` : `Ya está en tu horario. +${horasDe(sel.turno, sel.fecha)} h extra apuntadas.`}
              </div>
            </div>
            <button onClick={cerrar} style={{ ...btnDark, fontSize: 17 }}>Hecho</button>
          </>)}

          {fase === "soltar" && (<>
            <div style={{ fontFamily: SF, fontSize: 23, color: C.char }}>¿Sueltas este turno?</div>
            <div style={{ fontFamily: F, fontSize: 13.5, color: C.mut, lineHeight: 1.5 }}>Todo vuelve a como estaba: el turno regresa a la bolsa{sel.cogido_como === "apoyo_cambio" && sel.cambio_fecha ? (sel.cambio_fecha === sel.fecha ? `, vuelves a tu ${sel.cambio_turno} de ese día` : `, recuperas tu ${sel.cambio_turno} del ${fechaCorta(sel.cambio_fecha)}`) : ""} y se quitan las horas extra.</div>
            <button onClick={soltar} disabled={busy} style={{ ...btnDark, fontSize: 17, opacity: busy ? 0.6 : 1 }}>{busy ? "Soltando…" : "Sí, lo suelto"}</button>
            <button onClick={cerrar} style={btnTexto}>No, me lo quedo</button>
          </>)}

          {fase === "motivo" && mot && (<>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontFamily: SF, fontSize: 24, color: C.char }}>{mot.titulo}</div>
              <div style={{ fontFamily: F, fontSize: 13.5, color: C.mut, lineHeight: 1.5, marginTop: 6 }}>{mot.texto}</div>
            </div>
            <a href={`tel:${tel}`} style={{ fontFamily: F, fontSize: 14, fontWeight: 700, color: C.goldSub, textAlign: "center" }}>Llamar a dirección · {TELEFONO_DIRECCION}</a>
            <button onClick={cerrar} style={{ ...btnDark, fontSize: 17 }}>Volver</button>
          </>)}
        </Hoja>
      )}
    </div>
  );
}
