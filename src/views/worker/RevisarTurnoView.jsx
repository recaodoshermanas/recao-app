import { useState, useEffect, useCallback, useRef } from "react";
import { F, SF, C } from "../../lib/styles.js";
import { sb } from "../../lib/supabase.js";
import { MediasPartesVer, useMediasPartes } from "../../components/MediasPartes.jsx"; // #268

const DOW = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
function fmtDia(f) { if (!f) return ""; const p = f.split("-"); const d = new Date(f + "T00:00:00"); return `${DOW[d.getDay()]} ${p[2]}/${p[1]}`; }

const esRef = (f) => typeof f === "string" && f.startsWith("st:"); // #263: foto ya subida al almacén

function comprimir(file, maxSide = 1200, quality = 0.55) {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let w = img.width, h = img.height;
      if (w >= h && w > maxSide) { h = Math.round(h * maxSide / w); w = maxSide; }
      else if (h > maxSide) { w = Math.round(w * maxSide / h); h = maxSide; }
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL("image/jpeg", quality));
    };
    img.onerror = reject; img.src = url;
  });
}

export function RevisarTurnoView({ user, salidaRef }) {
  const [cierre, setCierre] = useState(null);
  const [yaVerif, setYaVerif] = useState(false);
  const [completadas, setCompletadas] = useState([]);
  const [noCompletadas, setNoCompletadas] = useState([]);
  const partesMedias = useMediasPartes(noCompletadas.filter(x => x.estado === "a_medias").map(x => x.id)); // #268: lo hecho y lo que falta
  const [noProcede, setNoProcede] = useState([]); // #201: marcadas «No procedía»
  const [reportadas, setReportadas] = useState([]);
  const [info, setInfo] = useState({});
  const [marcadas, setMarcadas] = useState({});
  const [bien, setBien] = useState({}); // #225: tareas marcadas «Bien» una a una
  const [obs, setObs] = useState({}); // #224: observaciones que dejó el turno anterior en cada tarea
  const [partes, setPartes] = useState({}); // #258: { [itemId]: [ {ok:true} | {ok:false, comentario, fotos} ] } por comprobación de la ficha
  const [excluidas, setExcluidas] = useState([]); // #258: caducidades, chacina y facturas (no se verifican aquí)
  const [avisoSalir, setAvisoSalir] = useState(null); // #258: ventana «No has enviado la verificación»
  const listo = useRef(false); // no guardar el borrador hasta haberlo recuperado
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [msg, setMsg] = useState("");
  const [verUrl, setVerUrl] = useState({}); // #263: foto subida («st:…») → imagen para la miniatura
  const [subiendo, setSubiendo] = useState(0); // #263: fotos que se están subiendo
  const [errEnvio, setErrEnvio] = useState(""); // #263: el envío falló (se queda a la vista hasta reintentar)
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 3200); };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await sb.fn("incidencias", { action: "turno_anterior" });
      setCierre(r.cierre || null);
      setYaVerif(!!r.ya_verificado);
      setCompletadas(r.completadas || []);
      setNoCompletadas(r.no_completadas || []);
      setNoProcede(r.no_procede || []);
      setReportadas(r.reportadas || []);
      setInfo({ motivo: r.motivo, ventana: r.ventana || {}, prueba: !!r.prueba });
      setMarcadas({}); setBien({}); setPartes({}); setExcluidas(r.excluidas || []);
      listo.current = false;
      // #258: si la dejó a medias (app cerrada, móvil apagado…), se recupera lo marcado y las fotos
      if (r.cierre && !r.ya_verificado) {
        try {
          const b = await sb.rpc("verif_borrador_leer", { p_cierre_id: r.cierre.id });
          if (b && typeof b === "object") {
            setMarcadas(b.marcadas || {}); setBien(b.bien || {}); setPartes(b.partes || {});
            // #263: las fotos ya subidas se piden al servidor para verlas
            const refs = [];
            Object.values(b.marcadas || {}).forEach(v => (v?.fotos || []).forEach(f => { if (esRef(f)) refs.push(f); }));
            Object.values(b.partes || {}).forEach(l => (l || []).forEach(x => (x?.fotos || []).forEach(f => { if (esRef(f)) refs.push(f); })));
            if (refs.length) sb.fn("incidencias", { action: "ver_fotos", cierre_id: r.cierre.id, refs }).then(x => setVerUrl(m => ({ ...m, ...(x.urls || {}) }))).catch(() => {});
          }
        } catch (e) { /* noop */ }
      }
      listo.current = true;
      const ids = [...(r.completadas || []), ...(r.no_completadas || []), ...(r.no_procede || [])].map(x => Number(x.id)).filter(Boolean);
      setObs({});
      if (ids.length) sb.select("cierre_observaciones", `select=cierre_item_id,texto&cierre_item_id=in.(${ids.join(",")})`).then(d => { const m = {}; (d || []).forEach(x => { m[x.cierre_item_id] = x.texto; }); setObs(m); }).catch(() => {});
    } catch (e) { /* noop */ }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  // #263: cada foto se sube al hacerla; en el borrador y en el envío solo va su referencia
  const subir = async (d) => {
    const r = await sb.fn("incidencias", { action: "subir_foto", cierre_id: cierre.id, foto: d });
    if (!r.ref) throw new Error("No se ha podido guardar la foto");
    setVerUrl(m => ({ ...m, [r.ref]: d }));
    return r.ref;
  };
  const verFoto = (f) => (esRef(f) ? (verUrl[f] || "") : f);
  const fotoError = (er) => flash(er && er.message && !/fetch|network|load failed/i.test(er.message) ? er.message : "No se ha podido guardar la foto. Revisa la conexión y vuelve a hacerla.");

  const toggle = (id) => { setBien(b => { const c = { ...b }; delete c[id]; return c; }); setMarcadas(m => { const c = { ...m }; if (c[id]) delete c[id]; else c[id] = { comentario: "", fotos: [] }; return c; }); };
  const marcarBien = (id, v) => { setMarcadas(m => { const c = { ...m }; delete c[id]; return c; }); setBien(b => { const c = { ...b }; if (v) c[id] = true; else delete c[id]; return c; }); };
  const setCom = (id, v) => setMarcadas(m => ({ ...m, [id]: { ...m[id], comentario: v } }));
  const onFoto = async (id, e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    for (const f of files) {
      setSubiendo(n => n + 1);
      try {
        let d; try { d = await comprimir(f); } catch { flash("No se pudo procesar una foto"); continue; }
        const ref = await subir(d);
        setMarcadas(m => (m[id] ? { ...m, [id]: { ...m[id], fotos: [...(m[id].fotos || []), ref] } } : m));
      } catch (er) { fotoError(er); } finally { setSubiendo(n => n - 1); }
    }
  };
  const quitarFoto = (id, i) => setMarcadas(m => ({ ...m, [id]: { ...m[id], fotos: (m[id].fotos || []).filter((_, j) => j !== i) } }));

  // #258: partes de la ficha
  const setParte = (id, i, v) => setPartes(ps => { const l = [...(ps[id] || [])]; while (l.length <= i) l.push(null); l[i] = v; return { ...ps, [id]: l }; });
  const parteCom = (id, i, v) => setPartes(ps => { const l = [...(ps[id] || [])]; l[i] = { ...l[i], comentario: v }; return { ...ps, [id]: l }; });
  const onFotoParte = async (id, i, e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    for (const f of files) {
      setSubiendo(n => n + 1);
      try {
        let d; try { d = await comprimir(f); } catch { flash("No se pudo procesar una foto"); continue; }
        const ref = await subir(d);
        setPartes(ps => { const l = [...(ps[id] || [])]; if (!l[i] || l[i].ok !== false) return ps; l[i] = { ...l[i], fotos: [...(l[i].fotos || []), ref] }; return { ...ps, [id]: l }; });
      } catch (er) { fotoError(er); } finally { setSubiendo(n => n - 1); }
    }
  };
  const quitarFotoParte = (id, i, j) => setPartes(ps => { const l = [...(ps[id] || [])]; l[i] = { ...l[i], fotos: (l[i].fotos || []).filter((_, k) => k !== j) }; return { ...ps, [id]: l }; });
  const conPartes = completadas.filter(it => it.partes && it.partes.length);
  const sinPartes = completadas.filter(it => !(it.partes && it.partes.length));
  const partesFaltan = conPartes.reduce((n, it) => n + it.partes.filter((_, i) => !(partes[it.id] || [])[i]).length, 0);
  const tareasMalPartes = conPartes.filter(it => (partes[it.id] || []).some(x => x && x.ok === false)).length;
  const marcasPartes = Object.values(partes).reduce((n, l) => n + (l || []).filter(Boolean).length, 0);

  const nMarcadas = Object.keys(marcadas).length + tareasMalPartes;
  const faltanTareas = sinPartes.filter(it => !bien[it.id] && !marcadas[it.id]).length; // #225
  const faltan = faltanTareas + partesFaltan;
  const faltaTxt = [faltanTareas ? `${faltanTareas} ${faltanTareas === 1 ? "tarea" : "tareas"}` : "", partesFaltan ? `${partesFaltan} ${partesFaltan === 1 ? "parte" : "partes"}` : ""].filter(Boolean).join(" y ");
  const nMarcas = Object.keys(marcadas).length + Object.keys(bien).length + marcasPartes;
  const pendiente = !!cierre && !yaVerif && nMarcas > 0; // empezada y sin enviar

  // #258: guardar lo marcado (y las fotos) en el servidor mientras se verifica
  useEffect(() => {
    if (!cierre || yaVerif || !listo.current) return;
    const t = setTimeout(() => { sb.rpc("verif_borrador_guardar", { p_cierre_id: cierre.id, p_datos: { marcadas, bien, partes }, p_n: nMarcas }).catch(() => {}); }, 700);
    return () => clearTimeout(t);
  }, [marcadas, bien, partes, cierre, yaVerif, nMarcas]);
  // #258: al salir de la pantalla sin enviar, preguntar
  useEffect(() => {
    if (!salidaRef) return;
    salidaRef.current = (continuar) => { if (!pendiente) return false; setAvisoSalir({ continuar }); return true; };
    return () => { if (salidaRef) salidaRef.current = null; };
  }, [salidaRef, pendiente]);
  useEffect(() => {
    if (!pendiente) return;
    const f = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [pendiente]);

  const pedirEnviar = () => {
    if (subiendo > 0) { flash("Espera a que terminen de subirse las fotos"); return; }
    if (faltan > 0) { flash(`Te ${faltan === 1 ? "queda" : "quedan"} ${faltaTxt} por marcar`); return; }
    if (Object.values(marcadas).some(v => !v.fotos || v.fotos.length === 0)) { flash("Cada tarea marcada como no conforme necesita al menos una foto"); return; }
    if (conPartes.some(it => (partes[it.id] || []).some(x => x && x.ok === false && !(x.fotos || []).length))) { flash("Cada parte marcada «No está bien» necesita su foto"); return; }
    setConfirmar(true);
  };
  const enviar = async () => {
    if (subiendo > 0) { flash("Espera a que terminen de subirse las fotos"); return; }
    setBusy(true); setErrEnvio("");
    try {
      const noconformes = Object.entries(marcadas).map(([id, v]) => ({ cierre_item_id: Number(id), comentario: (v.comentario || "").trim() || null, fotos: v.fotos }));
      const partesEnv = {}; conPartes.forEach(it => { partesEnv[it.id] = it.partes.map((_, i) => { const x = (partes[it.id] || [])[i]; return x ? (x.ok ? { ok: true } : { ok: false, comentario: (x.comentario || "").trim() || null, fotos: x.fotos || [] }) : null; }); });
      // #263: si el servidor no contesta en 90 s, se avisa en vez de quedarse colgada
      let reloj;
      const limite = new Promise((_, rej) => { reloj = setTimeout(() => rej(new Error("TIEMPO")), 90000); });
      try { await Promise.race([sb.fn("incidencias", { action: "verificar", cierre_id: cierre.id, noconformes, bien: sinPartes.filter(it => bien[it.id]).map(it => it.id), partes: partesEnv }), limite]); }
      finally { clearTimeout(reloj); }
      setConfirmar(false);
      flash("Verificación enviada. Dirección lo revisará.");
      await load();
    } catch (e) {
      setConfirmar(false);
      if (e?.data?.ya_verificado) { flash("Este turno ya estaba verificado."); await load(); }
      else {
        const m = e?.message || "";
        const txt = !m || m === "TIEMPO" || /fetch|network|load failed/i.test(m) ? "No se ha podido enviar, vuelve a intentarlo. Lo marcado y las fotos siguen guardados." : m;
        setErrEnvio(txt); flash(txt);
      }
    }
    setBusy(false);
  };

  const cab = cierre && (
    <div style={{ background: C.char, borderRadius: 16, padding: "14px 16px", marginBottom: 14 }}>
      <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: C.gold }}>Turno anterior</div>
      <div style={{ fontFamily: SF, fontSize: 18, color: "#fff", marginTop: 3, textTransform: "capitalize" }}>{cierre.turno} · {fmtDia(cierre.fecha)}</div>
      <div style={{ fontFamily: F, fontSize: 12.5, color: "#C9C0B0", marginTop: 2 }}>Cerrado por {cierre.nombre}</div>
    </div>
  );

  const seccionNoCompletadas = noCompletadas.length > 0 && (
    <div style={{ marginTop: 18 }}>
      <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: C.mutL, marginBottom: 8 }}>El turno anterior dejó sin hacer</div>
      {noCompletadas.map(it => (
        <div key={it.id} style={{ background: "#F7F4EE", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "11px 13px", marginBottom: 8 }}>
          <div style={{ fontFamily: F, fontSize: 13.5, color: C.mut }}>{it.texto}{it.estado === "a_medias" ? <b style={{ color: "#C27C0E", fontSize: 12 }}> · a medias (te llega a ti)</b> : null}</div>
          {partesMedias[it.id] ? <MediasPartesVer partes={partesMedias[it.id]} /> : it.justificacion && <div style={{ fontFamily: F, fontSize: 12, color: C.mutL, marginTop: 3, fontStyle: "italic" }}>“{it.justificacion}”</div>}
          {obs[it.id] && <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 3 }}>Observación: “{obs[it.id]}”</div>}
        </div>
      ))}
      <div style={{ fontFamily: F, fontSize: 11.5, color: C.mutL, marginTop: 2 }}>Estas ya constan como no hechas. No se verifican.</div>
    </div>
  );

  const thumbs = (mk, id) => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
      {(mk.fotos || []).map((f, i) => (
        <div key={i} style={{ position: "relative" }}>
          <img src={verFoto(f)} alt="" style={{ background: "#EEE8DD", width: 72, height: 72, objectFit: "cover", borderRadius: 8, display: "block" }} />
          <button onClick={() => quitarFoto(id, i)} style={{ position: "absolute", top: -6, right: -6, width: 20, height: 20, borderRadius: 999, background: C.red, color: "#fff", border: "2px solid #fff", fontSize: 11, fontWeight: 700, cursor: "pointer", lineHeight: 1, padding: 0 }}>×</button>
        </div>
      ))}
      <label style={{ width: 72, height: 72, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, border: `1.5px dashed ${(mk.fotos || []).length ? C.grn : C.red}`, borderRadius: 8, cursor: "pointer", color: (mk.fotos || []).length ? C.grn : C.red, fontFamily: F, fontSize: 22 }}>
        +<span style={{ fontSize: 9.5, fontWeight: 700 }}>foto</span>
        <input type="file" accept="image/*" capture="environment" multiple onChange={e => onFoto(id, e)} style={{ display: "none" }} />
      </label>
    </div>
  );

  // #258: una tarea con ficha, desplegada en sus partes; cada una «Bien» o «No está bien» (foto obligatoria)
  const tarjetaPartes = (it) => {
    const l = partes[it.id] || [];
    const mal = l.some(x => x && x.ok === false);
    const todas = it.partes.every((_, i) => l[i]);
    return (
      <div key={it.id} style={{ background: "#fff", border: `1.5px solid ${mal ? C.red : todas ? "#BFE6CC" : C.brdL}`, borderRadius: 14, padding: 14, marginBottom: 10 }}>
        <div style={{ fontFamily: F, fontSize: 14, color: C.char, lineHeight: 1.35, fontWeight: 600 }}>{it.texto}</div>
        {obs[it.id] && <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 3 }}>Observación: “{obs[it.id]}”</div>}
        {it.partes.map((txt, i) => {
          const x = l[i];
          return (
            <div key={i} style={{ borderTop: `1px solid ${C.brdL}`, marginTop: 10, paddingTop: 10 }}>
              <div style={{ fontFamily: F, fontSize: 13.5, color: C.char, lineHeight: 1.35 }}>{txt}</div>
              <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                <button onClick={() => setParte(it.id, i, x && x.ok === true ? null : { ok: true })} style={{ flex: 1, background: x && x.ok === true ? C.grn : "#E7F3EC", color: x && x.ok === true ? "#fff" : "#1E7A46", border: "none", borderRadius: 10, padding: "8px 10px", fontFamily: F, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Bien{x && x.ok === true ? " ✓" : ""}</button>
                <button onClick={() => setParte(it.id, i, x && x.ok === false ? null : { ok: false, comentario: "", fotos: [] })} style={{ flex: 1, background: x && x.ok === false ? C.red : "#FBEDE9", color: x && x.ok === false ? "#fff" : C.red, border: "none", borderRadius: 10, padding: "8px 10px", fontFamily: F, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>No está bien</button>
              </div>
              {x && x.ok === false && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                    {(x.fotos || []).map((f, j) => (
                      <div key={j} style={{ position: "relative" }}>
                        <img src={verFoto(f)} alt="" style={{ background: "#EEE8DD", width: 64, height: 64, objectFit: "cover", borderRadius: 8, display: "block" }} />
                        <button onClick={() => quitarFotoParte(it.id, i, j)} style={{ position: "absolute", top: -6, right: -6, width: 20, height: 20, borderRadius: 999, background: C.red, color: "#fff", border: "2px solid #fff", fontSize: 11, fontWeight: 700, cursor: "pointer", lineHeight: 1, padding: 0 }}>×</button>
                      </div>
                    ))}
                    <label style={{ width: 64, height: 64, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, border: `1.5px dashed ${(x.fotos || []).length ? C.grn : C.red}`, borderRadius: 8, cursor: "pointer", color: (x.fotos || []).length ? C.grn : C.red, fontFamily: F, fontSize: 20 }}>
                      +<span style={{ fontSize: 9.5, fontWeight: 700 }}>foto</span>
                      <input type="file" accept="image/*" capture="environment" multiple onChange={e => onFotoParte(it.id, i, e)} style={{ display: "none" }} />
                    </label>
                  </div>
                  {(x.fotos || []).length === 0 && <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 600, color: C.red, marginBottom: 8 }}>Foto de esta parte obligatoria</div>}
                  <textarea value={x.comentario || ""} onChange={e => parteCom(it.id, i, e.target.value)} placeholder="Observación (opcional)" rows={2} style={{ width: "100%", boxSizing: "border-box", border: `1.5px solid ${C.brd}`, borderRadius: 12, padding: "9px 12px", fontFamily: F, fontSize: 14, color: C.char, outline: "none", resize: "vertical" }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div style={{ padding: "16px", maxWidth: 540, margin: "0 auto" }}>
      {msg && <div style={{ fontFamily: F, fontSize: 13, color: C.char, background: C.gold, padding: "8px 12px", borderRadius: 10, marginBottom: 12, textAlign: "center" }}>{msg}</div>}

      {loading ? <div style={{ fontFamily: F, fontSize: 13, color: C.mut, textAlign: "center", padding: 24 }}>Cargando…</div>
        : !cierre ? <div style={{ fontFamily: F, fontSize: 14, color: C.mut, textAlign: "center", padding: 30, lineHeight: 1.5 }}>{info.motivo === "reabierto" ? "El turno anterior se cerró tras una reapertura de dirección: no hay que verificarlo." : info.motivo === "propio" ? "El turno anterior lo cerraste tú: no hay nada que verificar." : "El turno anterior todavía no ha registrado su cierre. Cuando se registre, aparecerá aquí para verificarlo."}</div>
          : yaVerif ? (
            <div>
              {cab}
              <div style={{ background: "#E7F3EC", color: "#1E7A46", fontFamily: SF, fontSize: 16, borderRadius: 14, padding: 14, marginBottom: 14, textAlign: "center" }}>Verificación enviada ✓</div>
              {reportadas.length > 0 ? (
                <div>
                  <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: C.mutL, marginBottom: 8 }}>Marcaste como no conformes</div>
                  {reportadas.map((x, i) => {
                    const t = completadas.find(c => c.id === x.cierre_item_id) || noProcede.find(c => c.id === x.cierre_item_id);
                    return (
                      <div key={i} style={{ background: "#fff", border: `1px solid ${C.brdL}`, borderRadius: 12, padding: "11px 13px", marginBottom: 8 }}>
                        <div style={{ fontFamily: F, fontSize: 13.5, color: C.char }}>{t ? t.texto : "Tarea"}</div>
                        {x.partes && x.partes.length ? x.partes.map((pp, k) => <div key={k} style={{ fontFamily: F, fontSize: 12, color: C.red, marginTop: 3 }}>✗ {pp.comprobacion}{pp.comentario ? <span style={{ color: C.mut }}> · {pp.comentario}</span> : null}</div>)
                          : x.comentario && <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 3 }}>{x.comentario}</div>}
                      </div>
                    );
                  })}
                </div>
              ) : <div style={{ fontFamily: F, fontSize: 13, color: C.mut, textAlign: "center", padding: 8 }}>No marcaste ninguna tarea como no conforme.</div>}
              {seccionNoCompletadas}
            </div>
          ) : (
            <div>
              {cab}
              {info.prueba && <div style={{ fontFamily: F, fontSize: 13, color: "#B23A2C", background: "#FBEAE7", borderRadius: 12, padding: "10px 12px", marginBottom: 12, lineHeight: 1.4 }}>Cuenta Prueba: puedes ver la pantalla, pero no enviar la verificación de un cierre real.</div>}
              {info.ventana?.vencida ? <div style={{ fontFamily: F, fontSize: 13, color: "#B23A2C", background: "#FBEAE7", borderRadius: 12, padding: "10px 12px", marginBottom: 12, lineHeight: 1.4 }}>La ventana para verificar este turno terminó a las {info.ventana.hasta}. Ya no se puede verificar.</div>
                : info.ventana?.vigente && info.ventana?.hasta ? <div style={{ fontFamily: F, fontSize: 13, color: C.char, background: "#FFF6DB", borderRadius: 12, padding: "10px 12px", marginBottom: 12, lineHeight: 1.4 }}>Tienes hasta las <b>{info.ventana.hasta}</b> para verificar el turno anterior.</div> : null}
              <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginBottom: 14, lineHeight: 1.4 }}>Estas tareas se marcaron como <b>hechas</b>. Revísalas y marca <b>cada parte</b> de su ficha: «Bien» o «No está bien» (con foto). Basta una parte mal para que la tarea cuente como no bien hecha. Lo que marques se guarda solo; cuando lo tengas todo, envía la verificación.</div>
              {completadas.length === 0 ? <div style={{ fontFamily: F, fontSize: 13, color: C.mut, textAlign: "center", padding: 16 }}>El turno anterior no marcó ninguna tarea como hecha.</div>
                : completadas.map(it => {
                  if (it.partes && it.partes.length) return tarjetaPartes(it);
                  const mk = marcadas[it.id]; const ok = !!bien[it.id];
                  return (
                    <div key={it.id} style={{ background: "#fff", border: `1.5px solid ${mk ? C.red : ok ? "#BFE6CC" : C.brdL}`, borderRadius: 14, padding: 14, marginBottom: 10 }}>
                      <div style={{ fontFamily: F, fontSize: 14, color: C.char, lineHeight: 1.35 }}>{it.texto}</div>{obs[it.id] && <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 3 }}>Observación: “{obs[it.id]}”</div>}
                      {ok ? (
                        <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 12 }}>
                          <span style={{ background: C.grn, color: "#fff", borderRadius: 10, padding: "8px 14px", fontFamily: F, fontSize: 13, fontWeight: 700 }}>Bien ✓</span>
                          <button onClick={() => marcarBien(it.id, false)} style={{ background: "none", border: "none", color: C.mut, fontFamily: F, fontSize: 12.5, fontWeight: 600, cursor: "pointer", padding: 0 }}>Quitar marca</button>
                        </div>
                      ) : !mk ? (
                        <div style={{ marginTop: 10, display: "flex", gap: 8 }}>
                          <button onClick={() => marcarBien(it.id, true)} style={{ flex: 1, background: "#E7F3EC", color: "#1E7A46", border: "none", borderRadius: 10, padding: "9px 14px", fontFamily: F, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Bien</button>
                          <button onClick={() => toggle(it.id)} style={{ flex: 1, background: "#FBEDE9", color: C.red, border: "none", borderRadius: 10, padding: "9px 14px", fontFamily: F, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>No estaba hecha</button>
                        </div>
                      ) : (
                        <div style={{ marginTop: 12 }}>
                          {thumbs(mk, it.id)}
                          {(mk.fotos || []).length === 0 && <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 600, color: C.red, marginBottom: 10, marginTop: -4 }}>Foto obligatoria (al menos una)</div>}
                          <textarea value={mk.comentario} onChange={e => setCom(it.id, e.target.value)} placeholder="Comentario (opcional)" rows={2} style={{ width: "100%", boxSizing: "border-box", border: `1.5px solid ${C.brd}`, borderRadius: 12, padding: "10px 12px", fontFamily: F, fontSize: 14, color: C.char, outline: "none", resize: "vertical", marginBottom: 8 }} />
                          <button onClick={() => toggle(it.id)} style={{ background: "none", border: "none", color: C.mut, fontFamily: F, fontSize: 12.5, fontWeight: 600, cursor: "pointer", padding: 0 }}>Quitar marca</button>
                        </div>
                      )}
                    </div>
                  );
                })}

              {noProcede.length > 0 && (
                <div style={{ marginTop: 18 }}>
                  <div style={{ fontFamily: F, fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: C.mutL, marginBottom: 8 }}>Marcadas como «No procedía»</div>
                  <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginBottom: 10, lineHeight: 1.4 }}>El turno anterior dijo que hoy no tocaban. Si alguna <b>sí tocaba</b>, márcala con foto: cuenta igual que una tarea marcada como hecha que no lo estaba.</div>
                  {noProcede.map(it => {
                    const mk = marcadas[it.id];
                    return (
                      <div key={it.id} style={{ background: "#fff", border: `1.5px solid ${mk ? C.red : C.brdL}`, borderRadius: 14, padding: 14, marginBottom: 10 }}>
                        <div style={{ fontFamily: F, fontSize: 14, color: C.char, lineHeight: 1.35 }}>{it.texto} <span style={{ color: C.mut, fontSize: 12 }}>· no procedía</span></div>{obs[it.id] && <div style={{ fontFamily: F, fontSize: 12, color: C.mut, marginTop: 3 }}>Observación: “{obs[it.id]}”</div>}
                        {!mk ? (
                          <button onClick={() => toggle(it.id)} style={{ marginTop: 10, background: "#FBEDE9", color: C.red, border: "none", borderRadius: 10, padding: "8px 14px", fontFamily: F, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Sí procedía</button>
                        ) : (
                          <div style={{ marginTop: 12 }}>
                            {thumbs(mk, it.id)}
                            {(mk.fotos || []).length === 0 && <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 600, color: C.red, marginBottom: 10, marginTop: -4 }}>Foto obligatoria (al menos una)</div>}
                            <textarea value={mk.comentario} onChange={e => setCom(it.id, e.target.value)} placeholder="¿Por qué sí tocaba? (opcional)" rows={2} style={{ width: "100%", boxSizing: "border-box", border: `1.5px solid ${C.brd}`, borderRadius: 12, padding: "10px 12px", fontFamily: F, fontSize: 14, color: C.char, outline: "none", resize: "vertical", marginBottom: 8 }} />
                            <button onClick={() => toggle(it.id)} style={{ background: "none", border: "none", color: C.mut, fontFamily: F, fontSize: 12.5, fontWeight: 600, cursor: "pointer", padding: 0 }}>Quitar marca</button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {excluidas.length > 0 && <div style={{ fontFamily: F, fontSize: 11.5, color: C.mutL, marginTop: 12, lineHeight: 1.4 }}>No se verifican aquí: {excluidas.map(x => x.texto).join(", ")} (las comprueba dirección o la app).</div>}
              {seccionNoCompletadas}

              {subiendo > 0 && <div style={{ fontFamily: F, fontSize: 12.5, color: C.mut, marginTop: 14, textAlign: "center" }}>Subiendo {subiendo === 1 ? "1 foto" : `${subiendo} fotos`}…</div>}
              {errEnvio && <div style={{ fontFamily: F, fontSize: 13, color: "#fff", background: C.red, borderRadius: 12, padding: "10px 12px", marginTop: 14, lineHeight: 1.4 }}>{errEnvio}</div>}
              <button onClick={pedirEnviar} disabled={completadas.length + noProcede.length === 0 || faltan > 0 || info.prueba || info.ventana?.vencida} style={{ width: "100%", boxSizing: "border-box", marginTop: 18, background: C.char, color: C.gold, border: "none", borderRadius: 13, padding: 15, fontFamily: SF, fontSize: 16, cursor: faltan > 0 ? "default" : "pointer", opacity: (completadas.length + noProcede.length === 0 || faltan > 0 || info.prueba || info.ventana?.vencida) ? 0.5 : 1 }}>
                {faltan > 0 ? `Te ${faltan === 1 ? "queda" : "quedan"} ${faltaTxt} por marcar` : nMarcadas > 0 ? `Enviar verificación · ${nMarcadas} no conforme${nMarcadas > 1 ? "s" : ""}` : "Enviar verificación · todo bien"}
              </button>
            </div>
          )}

      {avisoSalir && (
        <div onClick={() => setAvisoSalir(null)} style={{ position: "fixed", inset: 0, background: "rgba(30,26,20,0.5)", zIndex: 90, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div onClick={e => e.stopPropagation()} style={{ background: C.cream, width: "100%", maxWidth: 540, borderRadius: "20px 20px 0 0", padding: "18px 18px 24px" }}>
            <div style={{ width: 40, height: 4, background: C.brd, borderRadius: 999, margin: "0 auto 16px" }} />
            <div style={{ fontFamily: SF, fontSize: 20, color: C.char, marginBottom: 6 }}>No has enviado la verificación</div>
            <div style={{ fontFamily: F, fontSize: 13.5, color: C.mut, marginBottom: 16, lineHeight: 1.45 }}>¿Seguro que quieres salir? Lo que has marcado queda guardado, pero hasta que no la envíes no cuenta como verificada{info.ventana?.hasta ? ` (tienes hasta las ${info.ventana.hasta})` : ""}.</div>
            <button onClick={() => { setAvisoSalir(null); pedirEnviar(); }} style={{ width: "100%", boxSizing: "border-box", background: C.char, color: C.gold, border: "none", borderRadius: 13, padding: 15, fontFamily: SF, fontSize: 16, cursor: "pointer" }}>Enviar ahora</button>
            <button onClick={() => { const c = avisoSalir.continuar; setAvisoSalir(null); if (cierre) sb.rpc("verif_borrador_guardar", { p_cierre_id: cierre.id, p_datos: { marcadas, bien, partes }, p_n: nMarcas }).catch(() => {}); c && c(); }} style={{ width: "100%", marginTop: 10, background: "none", border: "none", color: C.red, fontFamily: F, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>Salir sin enviar</button>
          </div>
        </div>
      )}

      {confirmar && (
        <div onClick={() => setConfirmar(false)} style={{ position: "fixed", inset: 0, background: "rgba(30,26,20,0.5)", zIndex: 80, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div onClick={e => e.stopPropagation()} style={{ background: C.cream, width: "100%", maxWidth: 540, borderRadius: "20px 20px 0 0", padding: "18px 18px 24px" }}>
            <div style={{ width: 40, height: 4, background: C.brd, borderRadius: 999, margin: "0 auto 16px" }} />
            <div style={{ fontFamily: SF, fontSize: 20, color: C.char, marginBottom: 6 }}>Enviar verificación</div>
            <div style={{ fontFamily: F, fontSize: 13.5, color: C.mut, marginBottom: 16, lineHeight: 1.45 }}>
              {nMarcadas > 0
                ? `Vas a marcar ${nMarcadas} tarea${nMarcadas > 1 ? "s" : ""} como no conforme${nMarcadas > 1 ? "s" : ""}, con su foto. `
                : "No has marcado ninguna tarea como no conforme. "}
              Una vez enviada, la verificación <b>no se puede modificar</b>.
            </div>
            <button onClick={enviar} disabled={busy} style={{ width: "100%", boxSizing: "border-box", background: C.char, color: C.gold, border: "none", borderRadius: 13, padding: 15, fontFamily: SF, fontSize: 16, cursor: "pointer", opacity: busy ? 0.5 : 1 }}>{busy ? "Enviando…" : "Enviar verificación"}</button>
            <button onClick={() => setConfirmar(false)} style={{ width: "100%", marginTop: 10, background: "none", border: "none", color: C.mut, fontFamily: F, fontSize: 14, fontWeight: 600, cursor: "pointer" }}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
