import type { CSSProperties } from "react";
import FractionVisual from "./FractionVisual";

type CuratedImageSource = { title: string; url: string; license: string; attribution: string };
type GeneratedImageSource = { prompt: string; model: string; reviewed_by: string; reviewed_at: string };
type DataProvenance = { origin: "synthetic_data"; data_note: string; review_status: "approved" };
type CuratedDataProvenance = { origin: "curated_data"; source: { title: string; url: string; license: string; attribution: string }; review_status: "approved" };

type ImageStimulus = {
  kind: "image";
  origin: "curated_source" | "ai_generated";
  url: string;
  alt: string;
  caption?: string;
  review_status: "pending" | "approved" | "rejected";
  source?: CuratedImageSource;
  generation?: GeneratedImageSource;
};
type TableStimulus = {
  kind: "table";
  title: string;
  alt: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  caption?: string;
  data_note?: string;
  review_status: "approved";
  origin: "synthetic_data" | "curated_data";
  source?: CuratedDataProvenance["source"];
};
type BarChartStimulus = {
  kind: "bar_chart";
  title: string;
  alt: string;
  data: Array<{ label: string; value: number }>;
  unit?: string;
  caption?: string;
  data_note?: string;
  review_status: "approved";
  origin: "synthetic_data" | "curated_data";
  source?: CuratedDataProvenance["source"];
};
export type StimulusMediaAsset = ImageStimulus | TableStimulus | BarChartStimulus;

type Props = {
  visualId?: string | null;
  media?: StimulusMediaAsset | StimulusMediaAsset[] | null;
  competencyId: string | null;
  mode: "learn" | "practice";
};

function isSafeImageUrl(value: string): boolean {
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}
function hasValidSource(source: any): boolean {
  return !!source && typeof source.title === "string" && !!source.title.trim()
    && typeof source.url === "string" && source.url.startsWith("https://")
    && typeof source.license === "string" && !!source.license.trim()
    && typeof source.attribution === "string" && !!source.attribution.trim();
}
function isApprovedMedia(value: any): value is StimulusMediaAsset {
  if (!value || typeof value !== "object" || value.review_status !== "approved" || typeof value.alt !== "string" || !value.alt.trim()) return false;
  if (value.kind === "image") {
    if (typeof value.url !== "string" || !isSafeImageUrl(value.url)) return false;
    if (value.origin === "curated_source") return hasValidSource(value.source);
    if (value.origin === "ai_generated") return typeof value.generation?.prompt === "string" && !!value.generation.prompt.trim()
      && typeof value.generation?.model === "string" && !!value.generation.model.trim()
      && typeof value.generation?.reviewed_by === "string" && !!value.generation.reviewed_by.trim()
      && typeof value.generation?.reviewed_at === "string" && !!value.generation.reviewed_at.trim();
    return false;
  }
  if (value.origin !== "synthetic_data" && !(value.origin === "curated_data" && hasValidSource(value.source))) return false;
  if (value.kind === "table") return typeof value.title === "string" && Array.isArray(value.columns) && value.columns.length > 0
    && Array.isArray(value.rows) && value.rows.length > 0
    && value.rows.every((row: any) => Array.isArray(row) && row.length === value.columns.length && row.every((cell: any) => ["string", "number"].includes(typeof cell) && String(cell).length <= 120));
  if (value.kind === "bar_chart") return typeof value.title === "string" && Array.isArray(value.data) && value.data.length > 0
    && value.data.length <= 12 && value.data.every((item: any) => typeof item.label === "string" && item.label.trim() && Number.isFinite(item.value) && item.value >= 0);
  return false;
}

function MediaCard({ media, modeLabel }: { media: StimulusMediaAsset; modeLabel: string }) {
  const frame: CSSProperties = { margin: "12px 0", padding: 12, border: "1px solid #e5e7eb", borderRadius: 14, background: "#fff" };
  const provenance = media.origin === "synthetic_data"
    ? <div style={{ marginTop: 7, fontSize: 11, color: "#64748b" }}>{media.data_note || "Data simulasi untuk latihan, bukan statistik nyata."}</div>
    : media.origin === "curated_data" || media.origin === "curated_source"
      ? media.source && <div style={{ marginTop: 7, fontSize: 11, color: "#64748b" }}>Sumber: <a href={media.source.url} target="_blank" rel="noreferrer">{media.source.title}</a> · {media.source.license} · {media.source.attribution}</div>
      : <div style={{ marginTop: 7, fontSize: 11, color: "#64748b" }}>Ilustrasi AI KIRA · telah ditinjau</div>;

  if (media.kind === "image") return (
    <figure aria-label={modeLabel} style={frame}>
      <div style={{ fontSize: 12, fontWeight: 700, color: "#53657b", marginBottom: 8 }}>{modeLabel}</div>
      <img src={media.url} alt={media.alt} loading="lazy" decoding="async" referrerPolicy="no-referrer"
        style={{ display: "block", width: "100%", maxHeight: 360, objectFit: "contain", borderRadius: 10, background: "#f8fafc" }} />
      {media.caption && <figcaption style={{ marginTop: 8, fontSize: 13, color: "#475569" }}>{media.caption}</figcaption>}
      {provenance}
    </figure>
  );
  if (media.kind === "table") return (
    <figure aria-label={media.alt} style={frame}>
      <div style={{ fontSize: 12, fontWeight: 700, color: "#53657b", marginBottom: 8 }}>{modeLabel} · Tabel data</div>
      <strong style={{ display: "block", marginBottom: 8, color: "#1f2937" }}>{media.title}</strong>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr>{media.columns.map((column, index) => <th key={index} scope="col" style={{ textAlign: "left", padding: "8px 10px", background: "#eff6ff", border: "1px solid #dbeafe" }}>{column}</th>)}</tr></thead>
          <tbody>{media.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex} style={{ padding: "8px 10px", border: "1px solid #e5e7eb" }}>{String(cell)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {media.caption && <figcaption style={{ marginTop: 8, fontSize: 13, color: "#475569" }}>{media.caption}</figcaption>}
      {provenance}
    </figure>
  );
  const maxValue = Math.max(1, ...media.data.map((item) => item.value));
  return (
    <figure aria-label={media.alt} style={frame}>
      <div style={{ fontSize: 12, fontWeight: 700, color: "#53657b", marginBottom: 8 }}>{modeLabel} · Grafik batang</div>
      <strong style={{ display: "block", marginBottom: 10, color: "#1f2937" }}>{media.title}</strong>
      <div role="img" aria-label={media.alt} style={{ display: "grid", gap: 10 }}>
        {media.data.map((item, index) => <div key={index} style={{ display: "grid", gridTemplateColumns: "minmax(78px, 0.8fr) minmax(0, 2fr) auto", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 12, color: "#334155" }}>{item.label}</span>
          <span style={{ display: "block", height: 16, background: "#e2e8f0", borderRadius: 5, overflow: "hidden" }}>
            <span style={{ display: "block", width: `${(item.value / maxValue) * 100}%`, height: "100%", background: "#3b82f6", borderRadius: 5 }} />
          </span>
          <strong style={{ fontSize: 12, fontVariantNumeric: "tabular-nums" }}>{item.value}{media.unit ? ` ${media.unit}` : ""}</strong>
        </div>)}
      </div>
      {media.caption && <figcaption style={{ marginTop: 8, fontSize: 13, color: "#475569" }}>{media.caption}</figcaption>}
      {provenance}
    </figure>
  );
}

export default function StimulusMedia({ visualId, media, competencyId, mode }: Props) {
  const modeLabel = mode === "learn" ? "Visual untuk memahami konsep" : "Visual untuk tantangan latihan";
  const approved = (Array.isArray(media) ? media : media ? [media] : []).filter(isApprovedMedia);
  const hasFractionVisual = visualId === "fraction_pizza_1_2_1_4" && competencyId === "math_sd4_fractions_meaning_compare";
  const visualRequested = Boolean(visualId) || Boolean(media);
  const unavailable = visualRequested && approved.length === 0 && !hasFractionVisual;
  return (
    <section aria-label={modeLabel} style={{ margin: "12px 0" }}>
      {visualId === "fraction_pizza_1_2_1_4" && competencyId === "math_sd4_fractions_meaning_compare" && (
        <div><div style={{ fontSize: 12, fontWeight: 700, color: "#53657b", marginBottom: 6 }}>{modeLabel}</div><FractionVisual competencyId={competencyId} /></div>
      )}
      {approved.map((item, index) => <MediaCard key={index} media={item} modeLabel={modeLabel} />)}
      {unavailable && (
        <p role="note" style={{ margin: "10px 0", padding: 12, border: "1px solid #e2e8f0", borderRadius: 10, background: "#f8fafc", color: "#475569", fontSize: 13 }}>
          Visual belum tersedia atau belum lolos pemeriksaan. KIRA tetap dapat melanjutkan penjelasan menggunakan teks.
        </p>
      )}
    </section>
  );
}
