import React from "react";
import { MONO, SANS } from "../fonts";
import { easeInOut, fit, lerp, rollValue, type Resolved } from "./engine";

// The object library for the shot engine. Each object has a natural size (natural()) and draws
// itself at that size; ShotsExplainer fits it into its tweened slot box, so a slot move morphs
// position AND size. Everything reads the resolved state (cur / prev / p / since / span).

export const C = { TEXT: "#0f172a", SUB: "#64748b", FAINT: "#a3adbd", BORDER: "#cfd8e3", A: "#2563eb", BG: "#ffffff" };
const MONO_ADV = 0.6;
type Obj = Resolved["obj"];
const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export const Chip: React.FC<{ text: string; solid?: boolean; style?: React.CSSProperties }> = ({ text, solid, style }) => (
  <div
    style={{
      position: "absolute", fontFamily: MONO, fontWeight: 700, fontSize: 22, letterSpacing: 1.5, padding: "5px 14px", borderRadius: 8, whiteSpace: "nowrap",
      color: solid ? "#fff" : C.A, background: solid ? C.A : "#fff", border: `2px solid ${solid ? C.A : C.BORDER}`, ...style,
    }}
  >
    {text}
  </div>
);
const Badge: React.FC<{ bad?: boolean; s: number }> = ({ bad, s }) => (
  <div style={{ position: "absolute", right: -20, top: -20, width: 48, height: 48, borderRadius: 24, background: C.A, color: "#fff", fontFamily: SANS, fontWeight: 900, fontSize: 30,
    display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${s})`, boxShadow: "0 0 0 6px #fff" }}>{bad ? "×" : "✓"}</div>
);
const card: React.CSSProperties = { position: "absolute", background: "#fff", border: `2px solid ${C.BORDER}`, borderRadius: 18, boxShadow: "0 24px 60px #0f172a14" };

// ---------- table
const TBL = { head: 68, row: 70, font: 30, pad: 28 };
const tableCols = (o: Obj) => {
  const cols = arr<string>(o.columns), rows = arr<string[]>(o.rows);
  return cols.map((c, i) => Math.max(c.length, ...rows.map((r) => String(r[i] ?? "").length)) * TBL.font * MONO_ADV + 2 * TBL.pad + 10);
};
const tableSize = (o: Obj) => ({ w: tableCols(o).reduce((a, b) => a + b, 0), h: TBL.head + TBL.row * arr(o.rows).length });

const Table: React.FC<{ r: Resolved }> = ({ r }) => {
  const o = r.obj, cols = arr<string>(o.columns), rows = arr<string[]>(o.rows), colW = tableCols(o);
  const { w, h } = tableSize(o);
  const t = Math.min(1, r.since / r.span);
  const scanRow = r.cur.scan ? t * rows.length : -1;
  const focus = typeof r.cur.focus === "number" ? r.cur.focus : null;
  const focusP = focus !== null ? (r.prev.focus === focus ? 1 : r.p) : r.prev.focus !== null && r.prev.focus !== undefined ? 1 - r.p : 0;
  const lift = typeof r.cur.lift === "number" ? r.cur.lift : null;
  const liftP = lift !== null ? (r.prev.lift === lift ? 1 : r.p) : 0;
  const splitP = r.cur.split ? (r.prev.split ? 1 : r.p) : 0;
  // stream: rows pour in, accelerating; ids climb, the scrollbar thumb shrinks to a sliver
  const streamT = r.cur.stream ? easeInOut(t) : 0;
  const poured = r.cur.stream ? Math.pow(streamT, 2.2) * 400 : 0;
  const shift = poured % 1;
  const firstId = 1 + Math.floor(poured * (1 + streamT * 60));
  const labels = arr<string>(o.cellLabels);
  return (
    <div style={{ ...card, left: 0, top: 0, width: w, height: h, overflow: "visible" }}>
      <div style={{ display: "flex", height: TBL.head, alignItems: "center", borderBottom: `2px solid ${C.BORDER}`, background: "#f8fafc", borderRadius: "18px 18px 0 0" }}>
        {cols.map((c, i) => <div key={i} style={{ width: colW[i], paddingLeft: TBL.pad, fontFamily: MONO, fontSize: 25, color: C.SUB }}>{c}</div>)}
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: TBL.head, bottom: 0, overflow: "hidden" }}>
        {rows.map((row, ri) => {
          const isScan = scanRow >= 0 && Math.floor(scanRow) === ri;
          const done = scanRow < 0 || ri < scanRow;
          const isFocus = ri === focus || ri === lift;
          const dim = isFocus ? 0 : Math.max(0.78 * focusP, 0.85 * liftP);
          const y = (ri - shift) * TBL.row;
          const cells = r.cur.stream ? [String(firstId + ri), ...row.slice(1)] : row;
          return (
            <div key={ri} style={{ position: "absolute", top: y, left: 0, right: 0, height: TBL.row, display: "flex", alignItems: "center",
              opacity: (ri === lift ? 1 - liftP : 1) * (1 - dim),
              background: isScan || (isFocus && focusP > 0) ? `${C.A}14` : "transparent",
              outline: isScan || (ri === focus && focusP > 0.5) ? `3px solid ${C.A}` : "none", outlineOffset: -3, borderRadius: 6 }}>
              {cells.map((v, i) => <div key={i} style={{ width: colW[i], paddingLeft: TBL.pad, fontFamily: MONO, fontSize: TBL.font, color: done ? C.TEXT : C.FAINT, fontWeight: isFocus && i === 1 ? 700 : 400 }}>{v}</div>)}
            </div>
          );
        })}
      </div>
      {r.cur.stream ? (
        <div style={{ position: "absolute", right: 10, top: TBL.head + 10, bottom: 10, width: 10, borderRadius: 5, background: `${C.A}14` }}>
          <div style={{ position: "absolute", left: 0, right: 0, top: `${streamT * 96}%`, height: `${lerp(60, 2, streamT)}%`, minHeight: 6, borderRadius: 5, background: C.A }} />
        </div>
      ) : null}
      {scanRow >= 0 && scanRow < rows.length ? <Chip text="every row" solid style={{ left: -170, top: TBL.head + Math.floor(scanRow) * TBL.row + 16 }} /> : null}
      {/* the lifted row: one strip, then its cells with labels */}
      {lift !== null && liftP > 0 ? (() => {
        const n = Math.min(3, cols.length), gap = 60 * splitP;
        // the cells always fit inside the table (narrow tables shrink them)
        const raw = colW.slice(0, n).map((x) => x + 60);
        const room = w * 0.94 - gap * (n - 1);
        const k0 = Math.min(1, room / raw.reduce((a, b) => a + b, 0));
        const cw = raw.map((x) => x * k0);
        const total = cw.reduce((a, b) => a + b, 0) + gap * (n - 1);
        const y = lerp(TBL.head + lift * TBL.row, h / 2 - 48, liftP);
        let x = (w - total) / 2;
        return cw.map((cwi, k) => {
          const left = x;
          x += cwi + gap;
          return (
            <div key={k} style={{ position: "absolute", left, top: y, width: cwi, height: 96, background: "#fff", border: `3px solid ${C.A}`, borderRadius: lerp(6, 16, splitP),
              display: "flex", alignItems: "center", paddingLeft: 30, fontFamily: MONO, fontSize: 40, fontWeight: 700, color: k === 1 ? C.A : C.TEXT, boxShadow: "0 20px 50px #0f172a1a", opacity: liftP }}>
              {rows[lift][k]}
              {splitP > 0.05 ? <Chip text={labels[k] ?? cols[k]} solid={k === 1} style={{ top: -26, left: 18, opacity: splitP, transform: `scale(${0.8 + 0.2 * splitP})`, transformOrigin: "0 100%" }} /> : null}
            </div>
          );
        });
      })() : null}
    </div>
  );
};

// ---------- query (types itself)
const querySize = (o: Obj) => ({ w: Math.max(520, str(o.text).length * 30 * MONO_ADV + 90), h: 150 });
const Query: React.FC<{ r: Resolved }> = ({ r }) => {
  const text = str(r.obj.text), { w } = querySize(r.obj);
  const n = Math.round(Math.min(1, r.since / Math.max(12, Math.min(r.span * 0.7, text.length * 1.6))) * text.length);
  // types itself on its first appearance; after that (a later move) it stays whole
  const typed = r.prev.at === undefined ? text.slice(0, n) : text;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: w, height: 150 }}>
      <Chip text={str(r.obj.title, "query")} style={{ position: "relative", display: "inline-block", marginBottom: 12 }} />
      <div style={{ ...card, position: "relative", fontFamily: MONO, fontSize: 30, color: C.TEXT, padding: "22px 26px", borderRadius: 14, whiteSpace: "pre" }}>
        {typed}<span style={{ color: C.A }}>▌</span>
      </div>
    </div>
  );
};

// ---------- metric (measured time / number card)
const Metric: React.FC<{ r: Resolved }> = ({ r }) => {
  const bad = r.cur.state === "bad";
  const a = typeof r.prev.value === "number" ? r.prev.value : 0, b = typeof r.cur.value === "number" ? r.cur.value : Number(r.obj.value ?? 0);
  const v = rollValue(a || b, b, Math.min(1, r.since / 18));
  const dec = Number(r.obj.decimals ?? (b < 10 ? 2 : 0));
  const label = str(r.cur.label, str(r.obj.label));
  return (
    <div style={{ ...card, left: 0, top: 0, width: 440, height: 210, background: bad ? C.A : "#fff", border: `3px solid ${C.A}`, padding: "20px 30px", boxSizing: "border-box" }}>
      <div style={{ fontFamily: MONO, fontSize: 21, letterSpacing: 2, color: bad ? "#dbe7ff" : C.SUB }}>{(bad ? "× " : "◷ ") + label.toUpperCase()}</div>
      <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 82, color: bad ? "#fff" : C.A, lineHeight: 1.1 }}>
        {v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}
        <span style={{ fontSize: 36 }}> {str(r.obj.unit)}</span>
      </div>
      <div style={{ height: 8, borderRadius: 4, background: bad ? "#ffffff44" : `${C.A}22`, marginTop: 6 }}>
        <div style={{ height: 8, borderRadius: 4, width: `${bad ? 100 : 8}%`, background: bad ? "#fff" : C.A }} />
      </div>
    </div>
  );
};

// ---------- counter (big running number + unit)
const counterSize = (o: Obj) => ({ w: (String(Math.round(Number(o.max ?? o.value ?? 0)).toLocaleString("en-US")).length * 0.6 + 0.5 + str(o.unit).length * 0.26) * 88 + 20, h: 110 });
const Counter: React.FC<{ r: Resolved }> = ({ r }) => {
  const a = typeof r.prev.value === "number" ? r.prev.value : Number(r.obj.value ?? 0);
  const b = typeof r.cur.value === "number" ? r.cur.value : Number(r.obj.value ?? 0);
  const v = Math.round(rollValue(a, b, easeInOut(Math.min(1, r.since / Math.max(20, r.span * 0.8)))));
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: counterSize(r.obj).w, height: 110, textAlign: "right", whiteSpace: "nowrap", fontFamily: MONO, fontWeight: 700, fontSize: 88, color: C.TEXT, lineHeight: 1.2 }}>
      {v.toLocaleString("en-US")}
      <span style={{ fontSize: 40, color: C.SUB, fontWeight: 400 }}> {str(r.obj.unit)}</span>
    </div>
  );
};

// ---------- server (a rack device; busy = lights run, bad = × badge)
const Server: React.FC<{ r: Resolved; frame: number }> = ({ r, frame }) => {
  const busy = r.cur.state === "busy";
  return (
    <div style={{ ...card, left: 0, top: 0, width: 640, height: 380, padding: 26, boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, height: 54, borderBottom: `2px solid ${C.BORDER}`, marginBottom: 22 }}>
        <div style={{ width: 22, height: 22, borderRadius: 6, background: C.A }} />
        <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 30, color: C.TEXT }}>{str(r.obj.label, "server")}</div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {[0, 1, 2].map((i) => <div key={i} style={{ width: 12, height: 12, borderRadius: 6, background: busy && (Math.floor(frame / 4) + i) % 3 === 0 ? C.A : C.BORDER }} />)}
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 12 }}>
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} style={{ height: 106, borderRadius: 10, border: `2px solid ${C.BORDER}`, background: "#f8fafc", position: "relative" }}>
            <div style={{ position: "absolute", left: 10, right: 10, bottom: 10, height: 6, borderRadius: 3, background: busy && (Math.floor(frame / 3) + i) % 5 === 0 ? C.A : `${C.A}30` }} />
          </div>
        ))}
      </div>
      {r.cur.state === "bad" || r.cur.state === "ok" ? <Badge bad={r.cur.state === "bad"} s={r.prev.state === r.cur.state ? 1 : r.p} /> : null}
    </div>
  );
};

// ---------- phone (app screen; loading = spinner)
const Phone: React.FC<{ r: Resolved; frame: number }> = ({ r, frame }) => {
  const rows = arr<string>(r.obj.rows);
  const loading = r.cur.state === "loading";
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 380, height: 740, borderRadius: 54, background: "#1e293b", padding: 14, boxSizing: "border-box", boxShadow: "0 30px 70px #0f172a26" }}>
      <div style={{ width: "100%", height: "100%", borderRadius: 42, background: "#f8fafc", overflow: "hidden", position: "relative" }}>
        <div style={{ height: 120, display: "flex", alignItems: "flex-end", padding: "0 26px 18px", fontFamily: SANS, fontWeight: 800, fontSize: 34, color: C.TEXT, borderBottom: `2px solid ${C.BORDER}`, background: "#fff" }}>
          {str(r.obj.title, "App")}
        </div>
        {loading ? (
          <div style={{ position: "absolute", left: "50%", top: "52%", width: 64, height: 64, marginLeft: -32, borderRadius: 32, border: `7px solid ${C.A}22`, borderTopColor: C.A, transform: `rotate(${frame * 12}deg)` }} />
        ) : (
          rows.map((t, i) => (
            <div key={i} style={{ margin: "18px 20px 0", height: 74, borderRadius: 16, background: "#fff", border: `2px solid ${C.BORDER}`, display: "flex", alignItems: "center", padding: "0 20px", fontFamily: MONO, fontSize: 24, color: C.TEXT }}>{t}</div>
          ))
        )}
      </div>
      {r.cur.state === "bad" || r.cur.state === "ok" ? <Badge bad={r.cur.state === "bad"} s={r.prev.state === r.cur.state ? 1 : r.p} /> : null}
    </div>
  );
};

// ---------- avatar (our own cast: initials, no photos)
const Avatar: React.FC<{ r: Resolved }> = ({ r }) => {
  const name = str(r.obj.name, "?");
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 240, height: 290 }}>
      <div style={{ width: 220, height: 220, margin: "0 10px", borderRadius: 110, background: `${C.A}14`, border: `4px solid ${C.A}`, display: "flex", alignItems: "center", justifyContent: "center",
        fontFamily: SANS, fontWeight: 900, fontSize: 88, color: C.A }}>{name.slice(0, 1).toUpperCase()}</div>
      <Chip text={name} solid style={{ left: "50%", top: 236, transform: "translateX(-50%)" }} />
    </div>
  );
};

// ---------- note (a short message card: an error, a rule, a quote)
const noteSize = (o: Obj) => ({ w: Math.min(760, Math.max(420, str(o.text).length * 21 + 80)), h: 200 });
const Note: React.FC<{ r: Resolved }> = ({ r }) => {
  const bad = r.cur.state === "bad", { w, h } = noteSize(r.obj);
  return (
    <div style={{ ...card, left: 0, top: 0, width: w, height: h, padding: "30px 36px", boxSizing: "border-box", background: bad ? C.A : "#fff", border: `3px solid ${bad ? C.A : C.BORDER}`,
      fontFamily: SANS, fontWeight: 700, fontSize: 40, lineHeight: 1.2, color: bad ? "#fff" : C.TEXT, display: "flex", alignItems: "center" }}>
      {str(r.cur.label, str(r.obj.text))}
    </div>
  );
};

export const OBJECT_TYPES = ["table", "query", "metric", "counter", "server", "phone", "avatar", "note"];
export function natural(o: Obj): { w: number; h: number } {
  switch (o.type) {
    case "table": return tableSize(o);
    case "query": return querySize(o);
    case "metric": return { w: 440, h: 210 };
    case "counter": return counterSize(o);
    case "server": return { w: 640, h: 380 };
    case "phone": return { w: 380, h: 740 };
    case "avatar": return { w: 240, h: 290 };
    case "note": return noteSize(o);
    default: return { w: 400, h: 200 };
  }
}

// one object, fitted into its tweened box, with its edge tabs
export const ShotObjectView: React.FC<{ r: Resolved; frame: number; pulse?: number }> = ({ r, frame, pulse = 0 }) => {
  if (!r.visible) return null;
  const n = natural(r.obj);
  // tables may grow to fill their slot (a 5-row table should fill the screen, like a real view)
  const f = fit(r.box, n.w, n.h, r.obj.type === "counter" ? 1 : r.obj.type === "table" ? 1.8 : 1.35);
  const enter = r.prev.at === undefined ? r.p : 1;
  const body =
    r.obj.type === "table" ? <Table r={r} /> :
    r.obj.type === "query" ? <Query r={r} /> :
    r.obj.type === "metric" ? <Metric r={r} /> :
    r.obj.type === "counter" ? <Counter r={r} /> :
    r.obj.type === "server" ? <Server r={r} frame={frame} /> :
    r.obj.type === "phone" ? <Phone r={r} frame={frame} /> :
    r.obj.type === "avatar" ? <Avatar r={r} /> :
    <Note r={r} />;
  const tabs = arr<string>(r.obj.tabs);
  // pulse (0..1): named by the narrator — a small pop about the centre and an accent glow
  const pop = 1 + 0.035 * pulse;
  return (
    <div style={{ position: "absolute", left: f.x, top: f.y, width: n.w, height: n.h, transformOrigin: "0 0", opacity: r.opacity,
      transform: `translate(${(n.w * f.s * (1 - pop)) / 2}px, ${(n.h * f.s * (1 - pop)) / 2}px) scale(${f.s * (0.94 + 0.06 * enter) * pop})`,
      filter: pulse > 0.01 ? `drop-shadow(0 0 ${18 * pulse}px ${C.A}55)` : undefined }}>
      {body}
      {tabs.map((t, i) => <Chip key={i} text={t} solid={i === tabs.length - 1} style={{ top: -22, left: 28 + tabs.slice(0, i).reduce((a, x) => a + x.length * 14 + 46, 0) }} />)}
    </div>
  );
};
