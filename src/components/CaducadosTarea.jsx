import { useState } from "react";
import { F, C, btnDark } from "../lib/styles.js";

// #259: productos caducados (o a 2 días o menos) encontrados en «Revisión de caducidades»
export const esCaducidades = (t) => /^revisi[oó]n de caducidades/i.test(String((t && t.texto) || ""));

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

const VACIO = { foto: null, observacion: "", con_pegatina: null };
const ROJO = "#B23A2C";

// #272: con «alGuardar» cada producto se envía al momento (revisión ya enviada); «nota» cambia el aviso de abajo
export function CaducadosTarea({ lista, onChange, alGuardar, nota }) {
  const [form, setForm] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState("");
  const [procesando, setProcesando] = useState(false);

  const onFoto = async (e) => {
    const f = (e.target.files || [])[0]; e.target.value = "";
    if (!f) return;
    setProcesando(true);
    try { const d = await comprimir(f); setForm((x) => ({ ...x, foto: d })); setErr(""); } catch { setErr("No se pudo procesar la foto. Prueba otra vez."); }
    setProcesando(false);
  };
  const guardar = async () => {
    if (!form.foto) { setErr("Falta la foto del producto"); return; }
    if (!form.observacion.trim()) { setErr("Escribe qué producto es y qué fecha tiene"); return; }
    if (form.con_pegatina === null) { setErr("Di si llevaba pegatina"); return; }
    const p = { foto: form.foto, observacion: form.observacion.replace(/\s+/g, " ").trim(), con_pegatina: form.con_pegatina };
    if (alGuardar) {
      setEnviando(true);
      try { await alGuardar(p); setForm(null); setErr(""); } catch (e) { setErr((e && e.message) || "No se ha podido enviar. Prueba otra vez."); }
      setEnviando(false); return;
    }
    onChange([...lista, p]);
    setForm(null); setErr("");
  };
  const quitar = (i) => onChange(lista.filter((_, k) => k !== i));
  const pegBtn = (v, txt) => { const on = form.con_pegatina === v; const col = v ? C.grn : ROJO; return <button type="button" onClick={() => setForm((x) => ({ ...x, con_pegatina: v }))} style={{ flex: 1, padding: "9px 6px", borderRadius: 10, cursor: "pointer", fontFamily: F, fontSize: 13, fontWeight: 700, border: `1.5px solid ${on ? col : C.brd}`, background: on ? col : "#fff", color: on ? "#fff" : C.mut }}>{txt}</button>; };

  return (
    <div style={{ marginTop: 12, borderTop: `1px dashed ${C.brdL}`, paddingTop: 10 }}>
      <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 600, color: C.mut, marginBottom: 8, lineHeight: 1.4 }}>Productos caducados o que caducan en 2 días o menos (retíralos de la venta)</div>
      {lista.map((p, i) => (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, background: "#FAF8F4", border: `1px solid ${C.brdL}`, borderRadius: 11, padding: 8, marginBottom: 8 }}>
          <img src={p.foto} alt={`Foto de ${p.observacion}`} style={{ width: 52, height: 52, objectFit: "cover", borderRadius: 8, flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: F, fontSize: 13, color: C.char, overflowWrap: "anywhere" }}>{p.observacion}</div>
            <div style={{ fontFamily: F, fontSize: 11.5, fontWeight: 700, color: p.con_pegatina ? C.grn : ROJO, marginTop: 2 }}>{p.con_pegatina ? "Llevaba pegatina" : "Sin pegatina"}</div>
          </div>
          <button type="button" onClick={() => quitar(i)} aria-label={`Quitar ${p.observacion}`} style={{ width: 30, height: 30, flexShrink: 0, border: "none", background: "none", color: C.mut, fontSize: 20, lineHeight: 1, cursor: "pointer" }}>×</button>
        </div>
      ))}
      {form ? (
        <div style={{ background: "#FBF4F3", border: "1px solid #EDC9C3", borderRadius: 12, padding: 12 }}>
          <div style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: C.char, marginBottom: 6 }}>Foto del producto</div>
          {form.foto
            ? <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}><img src={form.foto} alt="Foto del producto" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 8 }} /><button type="button" onClick={() => setForm((x) => ({ ...x, foto: null }))} style={{ background: "none", border: "none", color: C.blu, fontFamily: F, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>Cambiar foto</button></div>
            : <label style={{ width: 72, height: 72, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, border: `1.5px dashed ${ROJO}`, borderRadius: 8, cursor: "pointer", color: ROJO, fontFamily: F, fontSize: 22, marginBottom: 10 }}>
                {procesando ? <span style={{ fontSize: 10 }}>…</span> : <>+<span style={{ fontSize: 9.5, fontWeight: 700 }}>foto</span></>}
                <input type="file" accept="image/*" capture="environment" onChange={onFoto} style={{ display: "none" }} />
              </label>}
          <div style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: C.char, marginBottom: 6 }}>Observación</div>
          <input value={form.observacion} maxLength={300} onChange={(e) => setForm((x) => ({ ...x, observacion: e.target.value }))} placeholder="Qué producto y qué fecha. Ej.: Yogur natural, caduca hoy" style={{ width: "100%", boxSizing: "border-box", padding: "9px 12px", background: "#fff", border: `1px solid ${C.brd}`, borderRadius: 10, fontFamily: F, fontSize: 13, color: C.char, outline: "none", marginBottom: 10 }} />
          <div style={{ fontFamily: F, fontSize: 12, fontWeight: 700, color: C.char, marginBottom: 6 }}>¿Llevaba pegatina?</div>
          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>{pegBtn(true, "Sí")}{pegBtn(false, "No")}</div>
          {err && <div style={{ fontFamily: F, fontSize: 12, color: ROJO, marginBottom: 8 }}>{err}</div>}
          <button type="button" onClick={guardar} disabled={enviando} style={{ ...btnDark, fontSize: 14, padding: 11, opacity: enviando ? 0.5 : 1 }}>{alGuardar ? (enviando ? "Enviando…" : "Enviar producto") : "Guardar producto"}</button>
          <button type="button" onClick={() => { setForm(null); setErr(""); }} style={{ width: "100%", marginTop: 6, background: "none", border: "none", color: C.mut, fontFamily: F, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancelar</button>
        </div>
      ) : (
        <button type="button" onClick={() => { setForm({ ...VACIO }); setErr(""); }} style={{ width: "100%", padding: 10, borderRadius: 10, cursor: "pointer", fontFamily: F, fontSize: 13.5, fontWeight: 700, border: `1.5px solid ${ROJO}`, background: "#fff", color: ROJO }}>+ Añadir producto caducado</button>
      )}
      {(nota || lista.length > 0) && <div style={{ fontFamily: F, fontSize: 11.5, color: C.mut, marginTop: 6 }}>{nota || "Se guardan al cerrar el turno."}</div>}
    </div>
  );
}
