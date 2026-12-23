export type AnswerResult = "correct" | "incorrect" | "partial";
export type ReasoningQuality = "none" | "weak" | "adequate" | "strong";

export interface ChoiceEvaluationInput {
  selectedOption: string;
  correctOption: string;
  reason: string;
  requiresReason: boolean;
  subject?: string;
  competencyId?: string;
  prompt?: string;
  reasonRubric?: string[][];
}

export interface ChoiceEvaluation {
  answer_result: AnswerResult;
  reasoning_quality: ReasoningQuality;
  misconception_tag: string | null;
  confidence_signal: "low" | "medium" | "high";
}

function normalize(value: string): string {
  return value.toLocaleLowerCase("id").normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9/ ]+/g, " ")
    .replace(/\s+/g, " ").trim();
}

function isFractionComparison(subject = "", prompt = ""): boolean {
  const p = normalize(prompt);
  return subject === "math" && (
    /pecahan|\b1\s*\/\s*[2-9]\b/.test(p) ||
    /lebih besar|lebih kecil/.test(p) && /dibagi|potong|bagian/.test(p) ||
    /(?:empat|4) bagian sama besar/.test(p)
  );
}

function hasDenominatorMisconception(reason: string): boolean {
  const r = normalize(reason);
  return (
    /(?:penyebut|angka bawah|angka [0-9]+) (?:yang )?lebih besar/.test(r) ||
    /makin besar penyebut.*makin besar/.test(r)
  );
}

function classifyFractionMisconception(reason: string, prompt: string, selectedOption = ""): string | null {
  const r = normalize(reason);
  const p = normalize(prompt);
  const asksOneOfFour = p.includes("empat bagian") || p.includes("4 bagian");
  const selected = selectedOption.trim().toLowerCase();
  const selectedIsFourOverOne = !!selected && p.includes(`${selected} 4/1`);
  const saysTwoParts = r.includes("dipotong menjadi dua") || r.includes("dibagi menjadi dua")
    || r.includes("dua bagian") || r.includes("dua potong");
  const saysOneOfFour = r.includes("satu bagian dari empat bagian")
    || r.includes("satu potong dari empat bagian")
    || r.includes("satu dari empat bagian")
    || ((r.includes("empat bagian sama besar") || r.includes("4 bagian sama besar")) && (r.includes("satu bagian") || r.includes("satu potong") || r.includes("satu bagiannya")));
  const explicitInvertedLabels = r.includes("4 pembilang") && r.includes("1 penyebut");

  if (explicitInvertedLabels) return "fraction_numerator_denominator_inverted";
  if (asksOneOfFour && saysTwoParts) return "fraction_wrong_part_count";
  if (asksOneOfFour && saysOneOfFour) {
    return "fraction_numerator_denominator_inverted";
  }
  if (asksOneOfFour && (r.includes("ada empat bagian") || r.includes("ada 4 bagian") || r.includes("terdapat empat bagian") || r.includes("terdapat 4 bagian"))) {
    return "fraction_count_not_unit_part";
  }
  if (hasDenominatorMisconception(reason)) return "denominator_bigger_means_bigger";
  return null;
}

function hasFractionReason(reason: string): boolean {
  const r = normalize(reason);
  if (hasDenominatorMisconception(reason)) return false;

  const explainsParts = /(potongan|bagian|dibagi|membagi|utuh|sama besar|ukuran)/.test(r);
  const explainsComparison = /(lebih kecil|lebih besar|lebih sedikit|lebih banyak|ukuran.*kecil|ukuran.*besar|semakin kecil|semakin besar|makin kecil|makin besar)/.test(r);
  // A unit-fraction definition is valid reasoning even when the task asks
  // what one piece is called rather than comparing two fraction sizes.
  const explainsOneOfFour =
    /(?:satu|1)\s+(?:potong|bagian)\s+(?:dari|per)\s+(?:empat|4)\b/.test(r) ||
    /(?:satu|1)\s+dari\s+(?:empat|4)\s+bagian/.test(r) ||
    /(?:dibagi|dipotong|membagi).{0,60}(?:empat|4)\s+bagian\s+sama\s+besar/.test(r) ||
    /(?:pembilang|angka atas).{0,50}(?:satu|1).{0,70}(?:penyebut|angka bawah).{0,50}(?:empat|4)/.test(r) ||
    /(?:penyebut|angka bawah).{0,50}(?:empat|4).{0,70}(?:pembilang|angka atas).{0,50}(?:satu|1)/.test(r);
  return explainsParts && (explainsComparison || explainsOneOfFour);
}

export function evaluateChoiceReason(input: ChoiceEvaluationInput): ChoiceEvaluation {
  const selected = input.selectedOption.trim().toUpperCase();
  const correct = input.correctOption.trim().toUpperCase();
  const reason = input.reason.trim();
  // The curated competency is authoritative; prompt matching is a fallback for
  // legacy callers and must not disable the fraction rubric for this activity.
  const fractionComparison = input.competencyId === "math_sd4_fractions_meaning_compare"
    || isFractionComparison(input.subject, input.prompt);

  if (!selected || !correct || selected !== correct) {
    const misconception = fractionComparison
      ? classifyFractionMisconception(reason, input.prompt || "", selected)
      : null;
    const demonstratesUnitPartUnderstanding =
      misconception === "fraction_numerator_denominator_inverted" &&
      /(?:satu|1).{0,50}(?:bagian|potong)/.test(normalize(reason)) &&
      /(?:empat|4).{0,50}bagian|bagian.{0,50}(?:empat|4)/.test(normalize(reason));
    return {
      answer_result: "incorrect",
      // The selected notation remains incorrect, while the explanation can
      // still demonstrate an adequate part-whole concept.
      reasoning_quality: demonstratesUnitPartUnderstanding ? "adequate" : reason ? "weak" : "none",
      misconception_tag: misconception,
      confidence_signal: "medium",
    };
  }

  if (!input.requiresReason) {
    return { answer_result: "correct", reasoning_quality: "adequate", misconception_tag: null, confidence_signal: "high" };
  }

  if (reason.length < 8) {
    return { answer_result: "partial", reasoning_quality: reason ? "weak" : "none", misconception_tag: null, confidence_signal: "low" };
  }

  if (fractionComparison) {
    const valid = hasFractionReason(reason);
    return {
      answer_result: valid ? "correct" : "partial",
      reasoning_quality: valid ? "adequate" : "weak",
      misconception_tag: valid ? null : classifyFractionMisconception(reason, input.prompt || ""),
      confidence_signal: valid ? "high" : "medium",
    };
  }

  // Non-fraction reasoning is accepted only when every curated rubric group
  // has at least one matching concept phrase. Character count alone is never proof.
  const rubricGroups = (input.reasonRubric || [])
    .map((group) => group.map((phrase) => normalize(String(phrase || ""))).filter(Boolean))
    .filter((group) => group.length > 0);
  if (rubricGroups.length > 0) {
    const normalizedReason = normalize(reason);
    const valid = rubricGroups.every((group) => group.some((phrase) => normalizedReason.includes(phrase)));
    return {
      answer_result: valid ? "correct" : "partial",
      reasoning_quality: valid ? "adequate" : "weak",
      misconception_tag: null,
      confidence_signal: valid ? "high" : "medium",
    };
  }
  return {
    answer_result: "partial",
    reasoning_quality: "weak",
    misconception_tag: null,
    confidence_signal: "low",
  };
}

export function applyTextEvidenceRequirement(result: AnswerResult, required: boolean, provided: boolean): AnswerResult {
  // Evidence is an additional gate: it may downgrade a correct response,
  // but it must never upgrade or soften an incorrect answer.
  return required && !provided && result === "correct" ? "partial" : result;
}

export interface MatchingEvaluation {
  answer_result: AnswerResult;
  reasoning_quality: ReasoningQuality;
  evidence_quality: "none" | "weak" | "adequate";
  misconception_tag: string | null;
}

export function evaluateMatchingPairs(
  submitted: unknown,
  correctPairs: Record<string, string>,
): MatchingEvaluation {
  if (!submitted || typeof submitted !== "object" || Array.isArray(submitted)) {
    return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
  }

  const answer = submitted as Record<string, unknown>;
  const expectedKeys = Object.keys(correctPairs);
  const submittedKeys = Object.keys(answer);
  if (expectedKeys.length === 0 || submittedKeys.length !== expectedKeys.length ||
      submittedKeys.some((key) => !Object.prototype.hasOwnProperty.call(correctPairs, key))) {
    return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
  }

  const correctCount = expectedKeys.filter((key) =>
    typeof answer[key] === "string" &&
    answer[key].trim().toUpperCase() === String(correctPairs[key]).trim().toUpperCase()
  ).length;

  if (correctCount === expectedKeys.length) {
    return { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "adequate", misconception_tag: null };
  }
  if (correctCount > 0) {
    return { answer_result: "partial", reasoning_quality: "weak", evidence_quality: "weak", misconception_tag: null };
  }
  return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
}

export interface SetEvaluation {
  answer_result: AnswerResult;
  reasoning_quality: ReasoningQuality;
  evidence_quality: "none" | "weak" | "adequate";
  misconception_tag: string | null;
}

export function evaluateMultipleSelect(submitted: unknown, correctOptions: string[]): SetEvaluation {
  if (!Array.isArray(submitted) || correctOptions.length < 2 ||
      submitted.some((value) => typeof value !== "string") ||
      new Set(submitted).size !== submitted.length) {
    return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
  }
  const selected = submitted.map((value) => value.trim().toUpperCase()).filter(Boolean);
  if (new Set(selected).size !== selected.length) {
    return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
  }
  const expected = correctOptions.map((value) => value.trim().toUpperCase());
  if (selected.length === expected.length && selected.every((value) => expected.includes(value))) {
    return { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "adequate", misconception_tag: null };
  }
  const overlap = selected.filter((value) => expected.includes(value)).length;
  return { answer_result: overlap > 0 ? "partial" : "incorrect", reasoning_quality: overlap > 0 ? "weak" : "none", evidence_quality: overlap > 0 ? "weak" : "none", misconception_tag: null };
}

export function evaluateTrueFalse(submitted: unknown, answerKey: Record<string, boolean>): SetEvaluation {
  if (!submitted || typeof submitted !== "object" || Array.isArray(submitted)) {
    return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
  }
  const answer = submitted as Record<string, unknown>;
  const keys = Object.keys(answerKey);
  if (!keys.length || Object.keys(answer).length !== keys.length ||
      Object.keys(answer).some((key) => !Object.prototype.hasOwnProperty.call(answerKey, key)) ||
      keys.some((key) => typeof answer[key] !== "boolean")) {
    return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
  }
  const correct = keys.filter((key) => answer[key] === answerKey[key]).length;
  if (correct === keys.length) return { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "adequate", misconception_tag: null };
  if (correct > 0) return { answer_result: "partial", reasoning_quality: "weak", evidence_quality: "weak", misconception_tag: null };
  return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
}

export function evaluateShortAnswer(submitted: unknown, acceptedAnswers: string[]): SetEvaluation {
  if (typeof submitted !== "string" || !acceptedAnswers.length) {
    return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
  }
  const answer = normalize(submitted);
  if (!answer) return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
  const correct = acceptedAnswers.some((value) => normalize(value) === answer);
  return { answer_result: correct ? "correct" : "incorrect", reasoning_quality: correct ? "adequate" : "weak", evidence_quality: correct ? "adequate" : "none", misconception_tag: null };
}


export function evaluateGuidedExpectedAnswer(message: string, expected: string): AnswerResult | null {
  const expectedGroups: string[] = String(expected || "").toLowerCase().split(/[;,|]/).map((part) => normalize(part)).filter(Boolean);
  const responseTokens: string[] = Array.from(normalize(message).match(/[a-z0-9]+(?:\/[a-z0-9]+)?/g) || []);
  const requiredTokens: string[] = [];
  for (const group of expectedGroups) {
    const tokens = group.match(/[a-z0-9]+(?:\/[a-z0-9]+)?/g) || [];
    requiredTokens.push(...Array.from(tokens));
  }
  if (!requiredTokens.length) return null;
  const matched = requiredTokens.filter((token) => responseTokens.includes(token));
  if (matched.length === requiredTokens.length) return "correct";
  // A single generic word (e.g. "kue") must not make a contradictory event
  // answer look partially correct. Partial requires at least half of the
  // meaningful expected tokens; otherwise classify it as incorrect.
  if (matched.length > 0) return matched.length / requiredTokens.length >= 0.5 ? "partial" : "incorrect";
  const expectsNumber = requiredTokens.some((token) => /\d/.test(token));
  const hasNumericResponse = responseTokens.some((token) => /^\d/.test(token));
  return expectsNumber && hasNumericResponse ? "incorrect" : null;
}


export function evaluateMainIdeaOpenResponse(message: string): { answer_result: AnswerResult; misconception_tag: string } | null {
  const value = normalize(message);
  if (!value) return null;
  if (/\b(siti|rina)\s+(?:itu\s+)?(?:rajin|baik|disiplin)\b/.test(value) ||
      /\b(?:rajin|baik|disiplin)\s+(?:sekali\s+)?(?:siti|rina)\b/.test(value)) {
    return { answer_result: "incorrect", misconception_tag: "trait_guess_instead_of_main_idea" };
  }
  if (/(menyapu kamar|menyapu|merapikan tempat tidur|menata buku|menyiram tanaman|memberi pupuk|membersihkan daun)/.test(value) &&
      !/(ide pokok|inti paragraf|seluruh kegiatan|semua kegiatan|merawat tanaman|merapikan kamar)/.test(value)) {
    return { answer_result: "incorrect", misconception_tag: "detail_as_main_idea" };
  }
  return null;
}


export function buildSequenceRetryFeedback(activityPrompt: string): string {
  const prompt = normalize(String(activityPrompt || ""));
  if (prompt.includes("setelah adonan dituangkan")) {
    return "Pertanyaan menanyakan kegiatan setelah adonan dituangkan ke cetakan. Cari kalimat yang muncul tepat sesudah peristiwa itu.";
  }
  if (/kegiatan terakhir|peristiwa terakhir/.test(prompt)) {
    return "Pertanyaan menanyakan kegiatan paling akhir. Cari penanda waktu seperti 'terakhir' atau 'sore hari' dalam cerita.";
  }
  if (prompt.includes("setelah")) {
    return "Pertanyaan menanyakan peristiwa setelah kejadian yang disebutkan. Cari kalimat berikutnya dalam cerita.";
  }
  return "Cocokkan jawabanmu dengan urutan peristiwa dan penanda waktu dalam teks.";
}

/** Compose the user-facing sequence retry response with exactly one correction prefix. */
export function buildSequenceRetryReply(activityPrompt: string): string {
  return "Belum tepat. " + buildSequenceRetryFeedback(activityPrompt);
}


export interface PartialFeedbackInput {
  competencyId?: string;
  misconceptionTag?: string | null;
  activityPrompt?: string;
  answerText?: string;
  evidenceRequired?: boolean;
  evidenceProvided?: boolean;
}

/** Return whether a competency-level hint actually matches the active question. */
export function isCompetencyPrompt(competencyId: string, activityPrompt = ""): boolean {
  const prompt = normalize(activityPrompt);
  if (!prompt) return false;
  switch (competencyId) {
    case "math_sd4_fractions_meaning_compare":
      return /pecahan|1\s*\/\s*[2-9]|bagian sama besar|lebih besar|lebih kecil/.test(prompt);
    case "math_sd4_place_value_10000":
      return /nilai tempat|angka\s+\d+\s+bernilai|posisi digit|tempat (ribuan|ratusan|puluhan|satuan)/.test(prompt);
    case "bi_sd4_main_idea":
      return /ide pokok|gagasan utama|paragraf/.test(prompt);
    case "bi_sd4_sequence_events":
      return /urutan|peristiwa|cerita|penanda waktu/.test(prompt);
    default:
      return false;
  }
}

/** Match the guided library-rack comparison activity without matching place-value items. */
export function isRackComparisonPrompt(activityPrompt = ""): boolean {
  const prompt = normalize(activityPrompt);
  return /rak/.test(prompt) && /tabel|grafik/.test(prompt) && /jumlah buku|buku/.test(prompt) && /terbanyak|paling banyak|membandingkan/.test(prompt);
}

/** Build a focused retry prompt from the reason an answer is partial. */
export function buildPartialFeedback(input: PartialFeedbackInput): string {
  const tag = String(input.misconceptionTag || "");
  if (tag === "detail_as_main_idea" || tag === "memilih_detail_sebagai_ide_pokok") {
    return "Jawabanmu menyebut satu informasi dari paragraf. Ide pokok perlu merangkum inti seluruh paragraf. Apa kesamaan yang dibahas oleh kalimat-kalimat lainnya?";
  }
  if (tag === "trait_guess_instead_of_main_idea") {
    return "Kamu menyebut sifat tokoh, tetapi pertanyaannya meminta gagasan utama. Hal atau kegiatan apa yang dibahas oleh sebagian besar kalimat?";
  }
  if (tag === "fraction_numerator_denominator_inverted") {
    return "Kamu sudah memahami bahwa satu bagian berasal dari empat bagian sama besar. Yang perlu diperbaiki adalah urutan penulisannya: angka 1 menunjukkan satu bagian, sedangkan angka 4 menunjukkan jumlah seluruh bagian. Jadi, satu bagian ditulis 1/4. Coba jelaskan arti angka 1 dan 4 pada pecahan itu.";
  }
  if (tag === "fraction_count_not_unit_part") {
    return "Kamu sudah menangkap bahwa kue dibagi menjadi empat bagian. Pertanyaannya meminta nilai satu potong, bukan jumlah seluruh bagian. Bagaimana menuliskan satu bagian dari empat bagian sama besar?";
  }
  if (tag === "fraction_wrong_part_count") {
    return "Kamu sudah memperhatikan jumlah potongan, tetapi pada soal ini kue dibagi menjadi empat bagian sama besar, bukan dua. Jika diambil satu potong, bagaimana menuliskan satu bagian dari empat?";
  }
  if (isRackComparisonPrompt(input.activityPrompt)) {
    return "Coba bandingkan jumlah buku pada setiap rak di tabel. Pada grafik, perhatikan batang yang paling panjang. Data mana yang menunjukkan jumlah paling banyak? Gunakan angka pada tabel sebagai bukti.";
  }
  if (tag === "jawaban_tanpa_bukti" || (input.evidenceRequired && !input.evidenceProvided)) {
    return "Pilihanmu sudah tercatat. Sekarang cari satu kalimat pada teks yang paling langsung mendukung pilihan itu. Kalimat mana yang menjadi bukti?";
  }
  if (input.competencyId === "math_sd4_fractions_meaning_compare" && isCompetencyPrompt(input.competencyId, input.activityPrompt)) {
    return "Kamu sudah menentukan pilihan. Untuk melengkapi alasan, jelaskan bagaimana banyaknya bagian sama besar memengaruhi ukuran setiap bagian.";
  }
  if (input.competencyId === "math_sd4_place_value_10000" && isCompetencyPrompt(input.competencyId, input.activityPrompt)) {
    return "Kamu sudah mencoba menentukan nilainya. Perhatikan posisi digit yang ditanyakan: berada di tempat ribuan, ratusan, puluhan, atau satuan?";
  }
  if (input.competencyId === "bi_sd4_sequence_events" && isCompetencyPrompt(input.competencyId, input.activityPrompt)) {
    return "Jawabanmu belum menunjukkan urutan waktunya secara lengkap. Petunjuk waktu atau kalimat mana dalam cerita yang mendukung urutan pilihanmu?";
  }
  if (input.competencyId === "bi_sd4_main_idea" && isCompetencyPrompt(input.competencyId, input.activityPrompt)) {
    return "Jawabanmu sudah memberi petunjuk awal. Coba cocokkan dengan seluruh paragraf: apakah jawaban itu merangkum semua kalimat atau hanya satu bagian?";
  }
  return "Ada bagian jawaban yang sudah mengarah. Petunjuk mana pada soal yang paling kuat mendukung bagian tersebut?";
}


/** Final Belajar response must agree with the completed activity state. */
export function buildLearnCompletionReply(): string {
  return "Benar, jawabanmu sudah tepat. Tahap Belajar untuk topik ini selesai. Pilih tombol Lihat ringkasan belajar untuk melihat rangkuman dan langkah berikutnya.";
}

/** Keep the final tutor message aligned with the authoritative Learn completion state. */
export function enforceLearnCompletionReply(replyText: string, learnCompleted: boolean): string {
  return learnCompleted ? buildLearnCompletionReply() : replyText;
}


/** Count tutor retries since the latest explicit transition into an activity. */
export function countActivityRetryReplies(
  turns: Array<{ role?: string; content?: string }>,
  priorFailedAttemptCount = 0,
): number {
  const transitionPattern = /aktivitas berikutnya sudah tampil di bawah|perhatikan aktivitas berikutnya di bawah|sekarang masuk mode latihan/i;
  let transitionIndex = -1;
  for (let index = 0; index < turns.length; index += 1) {
    if (turns[index]?.role === "kira" && transitionPattern.test(String(turns[index]?.content || ""))) {
      transitionIndex = index;
    }
  }
  const transcriptCount = transitionIndex < 0
    ? 0
    : turns.slice(transitionIndex + 1).filter((turn) => turn.role === "kira").length;
  // The persisted, activity-indicator evidence count is a fallback when the
  // bounded transcript no longer contains the transition marker.
  return Math.max(transcriptCount, Math.max(0, Math.floor(priorFailedAttemptCount)));
}

/**
 * Change the support strategy when the same activity-grounded feedback has
 * already been shown. The active activity remains authoritative.
 */
export function buildRetryEscalationFeedback(input: PartialFeedbackInput, priorRepeatCount = 1): string {
  const level = Math.max(1, Math.min(2, priorRepeatCount));
  const prompt = normalize(String(input.activityPrompt || ""));
  if (input.competencyId === "math_sd4_fractions_meaning_compare") {
    return level === 1
      ? "Kita coba dengan perbandingan sederhana. Bayangkan satu kue dibagi menjadi 2 bagian sama besar, lalu kue lain dibagi menjadi 4 bagian sama besar. Apa yang berubah pada ukuran setiap potong?"
      : "Gunakan contoh pada materi untuk membandingkan dua potongan dari benda utuh yang sama. Ceritakan hubungan antara jumlah potongan dan ukuran satu potong dengan kata-katamu sendiri.";
  }
  if (input.competencyId === "math_sd4_place_value_10000") {
    return level === 1
      ? "Coba baca bilangan dari kanan ke kiri. Sebutkan posisi digit yang ditanyakan terlebih dahulu, lalu tentukan nilai digit pada posisi itu."
      : "Lihat kembali tabel nilai tempat pada materi. Cocokkan digit yang ditanyakan dengan kolom posisinya, kemudian tuliskan nilainya.";
  }
  if (input.competencyId === "bi_sd4_main_idea" && /ide pokok|gagasan utama|paragraf/.test(prompt)) {
    return level === 1
      ? "Coba baca semua kalimat sekali lagi. Kelompokkan kalimat yang membahas hal serupa, lalu pilih gagasan yang mencakup kelompok itu."
      : "Kita gunakan cara berbeda: pikirkan hal apa yang masih dibicarakan oleh sebagian besar kalimat jika satu detail kecil diabaikan.";
  }
  if (input.competencyId === "bi_sd4_sequence_events" && /urutan|peristiwa|cerita|waktu/.test(prompt)) {
    return level === 1
      ? "Cari kata yang menunjukkan waktu dalam cerita. Susun peristiwa sesuai urutan kata-kata itu, lalu periksa kembali pilihanmu."
      : "Mulai dari peristiwa yang disebut dalam pertanyaan. Telusuri kalimat sebelum dan sesudahnya untuk menemukan urutan yang tepat.";
  }
  return level === 1
    ? "Kita coba cara berbeda. Temukan satu petunjuk pada soal, lalu jelaskan bagaimana petunjuk itu mendukung jawabanmu."
    : "Sepertinya petunjuk tadi belum membantu. Lihat kembali contoh atau materi pendukung, lalu coba jelaskan satu langkah yang kamu pahami.";
}
