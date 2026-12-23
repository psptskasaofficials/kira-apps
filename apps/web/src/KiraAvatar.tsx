import type { CSSProperties } from "react";

export type KiraExpression =
  | "ceria" | "tertawa" | "berpikir" | "penasaran" | "ide"
  | "semangat" | "mendengarkan" | "mengerti" | "fokus" | "refleksi";

const expressionFiles: Record<KiraExpression, string> = {
  ceria: "kira_01_ceria.svg",
  tertawa: "kira_02_tertawa_ramah.svg",
  berpikir: "kira_03_berpikir.svg",
  penasaran: "kira_04_kaget_penasaran.svg",
  ide: "kira_05_dapat_ide.svg",
  semangat: "kira_06_bersemangat.svg",
  mendengarkan: "kira_07_mendengarkan.svg",
  mengerti: "kira_08_mengerti_wink.svg",
  fokus: "kira_09_fokus_belajar.svg",
  refleksi: "kira_10_refleksi_menyapa.svg",
};

type Props = {
  expression?: KiraExpression;
  fullBody?: "utama" | "belajar" | "selebrasi";
  alt?: string;
  className?: string;
  style?: CSSProperties;
};

const fullBodyFiles = {
  utama: "kira_full_01_pose_utama.svg",
  belajar: "kira_full_02_aksi_belajar.svg",
  selebrasi: "kira_full_03_selebrasi.svg",
};

export default function KiraAvatar({
  expression = "ceria",
  fullBody,
  alt = "Ilustrasi KIRA",
  className = "",
  style,
}: Props) {
  const src = fullBody
    ? `/assets/kira/kira_full_body/${fullBodyFiles[fullBody]}`
    : `/assets/kira/kira_ekspresi/${expressionFiles[expression]}`;

  return (
    <img
      className={`kira-avatar ${className}`.trim()}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      style={style}
    />
  );
}
