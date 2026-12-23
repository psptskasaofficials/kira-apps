type CompetencyFocus = { title?: string | null };
type WeakSubcompetency = { title?: string | null; level?: string | null } | null | undefined;

/**
 * Build a next step from the active competency and its weakest subcompetency.
 * Keep this helper free of curriculum imports so it can be tested directly.
 */
export function buildCompetencyNextStep(
  competency: CompetencyFocus,
  weak: WeakSubcompetency,
): string {
  const topic = String(competency?.title || "topik ini").trim().toLowerCase();
  const focus = String(weak?.title || "").trim().toLowerCase();

  if (!weak || !focus) {
    return `Kamu bisa melanjutkan ke materi berikutnya setelah meninjau kembali ${topic}.`;
  }

  if (weak.level === "belum_cukup_bukti" || weak.level === "pengenalan") {
    return `Mari pahami kembali ${focus} pada topik ${topic} melalui contoh konkret, lalu coba satu pertanyaan sederhana.`;
  }

  if (weak.level === "berkembang") {
    return `Coba satu soal baru tentang ${focus} pada topik ${topic}, lalu jelaskan alasanmu.`;
  }

  return `Coba aktivitas penerapan tentang ${focus} pada topik ${topic} dengan bantuan sesedikit mungkin.`;
}
