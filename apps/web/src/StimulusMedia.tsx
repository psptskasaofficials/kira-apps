import FractionVisual from "./FractionVisual";

type CuratedImageSource = {
  title: string;
  url: string;
  license: string;
  attribution: string;
};

type GeneratedImageSource = {
  prompt: string;
  model: string;
  reviewed_by: string;
  reviewed_at: string;
};

export type StimulusMediaAsset = {
  kind: "image";
  origin: "curated_source" | "ai_generated";
  url: string;
  alt: string;
  caption?: string;
  review_status: "pending" | "approved" | "rejected";
  source?: CuratedImageSource;
  generation?: GeneratedImageSource;
};

type Props = {
  visualId?: string | null;
  media?: StimulusMediaAsset | null;
  competencyId: string | null;
  mode: "learn" | "practice";
};

function isSafeImageUrl(value: string): boolean {
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function isApprovedMedia(value: StimulusMediaAsset | null | undefined): value is StimulusMediaAsset {
  if (!value || typeof value !== "object" || value.kind !== "image" || value.review_status !== "approved") return false;
  if (typeof value.url !== "string" || typeof value.alt !== "string" || !value.alt.trim() || !isSafeImageUrl(value.url)) return false;
  if (value.origin === "curated_source") {
    return typeof value.source?.title === "string" && !!value.source.title.trim()
      && typeof value.source.url === "string" && value.source.url.startsWith("https://")
      && typeof value.source.license === "string" && !!value.source.license.trim()
      && typeof value.source.attribution === "string" && !!value.source.attribution.trim();
  }
  if (value.origin === "ai_generated") {
    return typeof value.generation?.prompt === "string" && !!value.generation.prompt.trim()
      && typeof value.generation.model === "string" && !!value.generation.model.trim()
      && typeof value.generation.reviewed_by === "string" && !!value.generation.reviewed_by.trim()
      && typeof value.generation.reviewed_at === "string" && !!value.generation.reviewed_at.trim();
  }
  return false;
}

export default function StimulusMedia({ visualId, media, competencyId, mode }: Props) {
  const modeLabel = mode === "learn" ? "Visual untuk memahami konsep" : "Visual untuk tantangan latihan";

  if (visualId === "fraction_pizza_1_2_1_4" && competencyId === "math_sd4_fractions_meaning_compare") {
    return (
      <section aria-label={modeLabel} style={{ margin: "12px 0" }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "#53657b", marginBottom: 6 }}>{modeLabel}</div>
        <FractionVisual competencyId={competencyId} />
      </section>
    );
  }

  if (!isApprovedMedia(media)) return null;

  return (
    <figure aria-label={modeLabel} style={{ margin: "12px 0", padding: 12, border: "1px solid #e5e7eb", borderRadius: 14, background: "#fff" }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: "#53657b", marginBottom: 8 }}>{modeLabel}</div>
      <img
        src={media.url}
        alt={media.alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        style={{ display: "block", width: "100%", maxHeight: 360, objectFit: "contain", borderRadius: 10, background: "#f8fafc" }}
      />
      {media.caption && <figcaption style={{ marginTop: 8, fontSize: 13, color: "#475569" }}>{media.caption}</figcaption>}
      {media.origin === "curated_source" && media.source && (
        <div style={{ marginTop: 6, fontSize: 11, color: "#64748b" }}>
          Sumber: <a href={media.source.url} target="_blank" rel="noreferrer">{media.source.title}</a>
          {" · "}{media.source.license} · {media.source.attribution}
        </div>
      )}
      {media.origin === "ai_generated" && <div style={{ marginTop: 6, fontSize: 11, color: "#64748b" }}>Ilustrasi AI KIRA · telah ditinjau</div>}
    </figure>
  );
}
