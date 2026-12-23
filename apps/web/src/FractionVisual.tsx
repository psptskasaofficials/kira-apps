import { useState } from "react";

type Props = { competencyId: string | null };

function Pizza({ parts, filled, label, color }: { parts: number; filled: number; label: string; color: string }) {
  const r = 54;
  const cx = 60;
  const cy = 60;
  const slices = Array.from({ length: parts }, (_, i) => {
    const a0 = (Math.PI * 2 * i) / parts - Math.PI / 2;
    const a1 = (Math.PI * 2 * (i + 1)) / parts - Math.PI / 2;
    const x0 = cx + r * Math.cos(a0);
    const y0 = cy + r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy + r * Math.sin(a1);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const d = `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`;
    const isFilled = i < filled;
    return <path key={i} d={d} fill={isFilled ? color : "#fff7e6"} stroke="#8a5a2b" strokeWidth="2" />;
  });
  return (
    <div style={{ textAlign: "center" }}>
      <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label={`${label}: ${filled} dari ${parts} bagian sama besar`}>
        <circle cx={cx} cy={cy} r={r} fill="#fff7e6" stroke="#8a5a2b" strokeWidth="2" />
        {slices}
        <circle cx={cx} cy={cy} r="3" fill="#8a5a2b" />
      </svg>
      <div style={{ fontWeight: 700, fontSize: 18, marginTop: 4 }}>{label}</div>
      <div style={{ fontSize: 12, color: "#665" }}>{filled} dari {parts} bagian sama besar</div>
    </div>
  );
}

export default function FractionVisual({ competencyId }: Props) {
  const [show, setShow] = useState(true);
  if (competencyId !== "math_sd4_fractions_meaning_compare") return null;
  return (
    <div style={{ background: "#fffaf0", border: "1px solid #f0e0b8", borderRadius: 14, padding: "12px 14px", margin: "10px 0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <strong style={{ fontSize: 14, color: "#6b4a1e" }}>Ilustrasi pecahan (1 pizza utuh)</strong>
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          style={{ background: "none", border: "none", color: "#2f7dd6", cursor: "pointer", fontSize: 13, padding: 0 }}
        >
          {show ? "Sembunyikan" : "Lihat ilustrasi"}
        </button>
      </div>
      {show && (
        <>
          <p style={{ margin: "8px 0 10px", fontSize: 13, color: "#5a4a3a" }}>
            Dua pizza ukurannya sama. Masing-masing dipotong sama besar. Bagian berwarna adalah 1 potong yang diambil.
          </p>
          <div style={{ display: "flex", gap: 24, justifyContent: "center", flexWrap: "wrap", alignItems: "flex-start" }}>
            <Pizza parts={2} filled={1} label="1/2" color="#f2a93b" />
            <Pizza parts={4} filled={1} label="1/4" color="#7ec8e3" />
          </div>
          <p style={{ margin: "10px 0 0", fontSize: 12, color: "#665", textAlign: "center" }}>
            Coba bandingkan: potongan mana yang lebih besar?
          </p>
        </>
      )}
    </div>
  );
}
