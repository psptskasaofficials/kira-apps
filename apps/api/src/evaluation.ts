export type AnswerResult = "correct" | "incorrect" | "partial";
export type ReasoningQuality = "none" | "weak" | "adequate" | "strong";

export interface ChoiceEvaluationInput {
  selectedOption: string;
  correctOption: string;
  reason: string;
  requiresReason: boolean;
  subject?: string;
  prompt?: string;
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
    /lebih besar|lebih kecil/.test(p) && /dibagi|potong|bagian/.test(p)
  );
}

function hasFractionReason(reason: string): boolean {
  const r = normalize(reason);
  const misconception = [
    /penyebut (yang )?lebih besar.*(pecahan|nilainya|berarti)/,
    /angka (bawah|4|6|8) lebih besar.*(maka|jadi|berarti)/,
    /(karena|soalnya) (angka )?(4|6|8) lebih besar/,
    /makin besar penyebut.*makin besar/,
  ];
  if (misconception.some((pattern) => pattern.test(r))) return false;

  const explainsParts = /(potongan|bagian|dibagi|membagi|utuh|sama besar|ukuran)/.test(r);
  const explainsRelation = /(lebih kecil|lebih besar|lebih sedikit|lebih banyak|ukuran.*kecil|ukuran.*besar)/.test(r);
  return explainsParts && explainsRelation;
}

export function evaluateChoiceReason(input: ChoiceEvaluationInput): ChoiceEvaluation {
  const selected = input.selectedOption.trim().toUpperCase();
  const correct = input.correctOption.trim().toUpperCase();
  const reason = input.reason.trim();

  if (!selected || !correct || selected !== correct) {
    const normalizedReason = normalize(reason);
    const denominatorMisconception =
      /(penyebut|angka bawah)/.test(normalizedReason) &&
      /(lebih besar|angka [0-9]+ lebih besar|makin besar)/.test(normalizedReason);
    return {
      answer_result: "incorrect",
      reasoning_quality: reason ? "weak" : "none",
      misconception_tag: denominatorMisconception ? "denominator_bigger_means_bigger" : null,
      confidence_signal: "medium",
    };
  }

  if (!input.requiresReason) {
    return { answer_result: "correct", reasoning_quality: "adequate", misconception_tag: null, confidence_signal: "high" };
  }

  if (reason.length < 8) {
    return { answer_result: "partial", reasoning_quality: reason ? "weak" : "none", misconception_tag: null, confidence_signal: "low" };
  }

  if (isFractionComparison(input.subject, input.prompt)) {
    const valid = hasFractionReason(reason);
    return {
      answer_result: valid ? "correct" : "partial",
      reasoning_quality: valid ? "adequate" : "weak",
      misconception_tag: null,
      confidence_signal: valid ? "high" : "medium",
    };
  }

  return {
    answer_result: reason.length >= 12 ? "correct" : "partial",
    reasoning_quality: reason.length >= 12 ? "adequate" : "weak",
    misconception_tag: null,
    confidence_signal: reason.length >= 12 ? "medium" : "low",
  };
}
