export type AnswerResult = "correct" | "incorrect" | "partial";
export type ReasoningQuality = "none" | "weak" | "adequate" | "strong" | "unknown";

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

export function normalize(value: string): string {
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
    /(?:penyebut(?:nya)?|angka bawah(?:nya)?|angka [0-9]+) (?:yang |nya )?(?:lebih besar|makin besar|semakin besar)/.test(r) ||
    /makin besar penyebut.*makin besar/.test(r) ||
    /penyebut(?:nya)?\s+lebih besar/.test(r)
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

  // Tautology/echo: repeats answer only ("karena 1/4", "karena 1/2 lebih besar").
  const isTautology = /^(karena|jawabannya|jawaban|hasilnya|ya|itu|menurut saya)?\s*(1\s*\/\s*[2-9]|satu per (dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)|seper(dua|tiga|empat|lima|enam|tujuh|delapan))\s*(lebih besar|lebih kecil|saja|kok)?\s*$/.test(r)
    || /^(karena\s+)?(1\s*\/\s*[2-9]\s*)+(lebih besar|lebih kecil)?\s*$/.test(r);
  if (isTautology) return false;

  const hasPartWord = /(potong|bagian|dibagi|membagi|utuh|sama besar|sama rata|ukurannya sama|ukuran sama|setara)/.test(r);
  const hasEqualParts = /(sama besar|sama rata|sama banyak|ukurannya sama|ukuran sama)/.test(r) || /(dibagi|dipotong|membagi).{0,40}(bagian|potong)/.test(r);
  const hasCountParts = /([2-9]|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\s*(potong|bagian)/.test(r)
    || /(potong|bagian).{0,15}([2-9]|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)/.test(r)
    || /jumlah.{0,15}(potong|bagian)/.test(r);
  const hasTakenPart = /(diambil|ambil|dipakai|dimakan|dapat|diberi|dipilih|satu bagian|satu potong|1 bagian|1 potong|sepotong)/.test(r);

  // Comparison reasoning: explains inverse relation (more/fewer pieces => smaller/bigger) or size difference grounded in partitioning.
  const hasMoreFewer = /(lebih banyak|makin banyak|semakin banyak|lebih sedikit|makin sedikit|semakin sedikit|lebih banyak potong|lebih sedikit potong|lebih banyak bagian|lebih sedikit bagian)/.test(r);
  const hasSize = /(lebih kecil|lebih besar|makin kecil|makin besar|semakin kecil|semakin besar|lebih gede|lebih kecil ukur|lebih besar ukur|ukurannya lebih|ukuran lebih|lebih kecil potongannya|lebih besar potongannya)/.test(r);
  const hasInverseRelation = (hasMoreFewer && hasSize)
    || (hasMoreFewer && hasPartWord)
    || (hasSize && hasEqualParts && hasCountParts)
    || (hasSize && hasPartWord && hasEqualParts);

  // Unit/part meaning: one out of N equal parts, or numerator/denominator meaning.
  const hasOneOfN = /(?:satu|1|se)\s*(?:dari|per|\/)\s*(?:[2-9]|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\b/.test(r)
    || /(?:satu|1)\s+(?:bagian|potong)\s+(?:dari|per)\s+(?:[2-9]|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\b/.test(r);
  const hasNumeratorMeaning = /(pembilang|angka atas).{0,50}(bagian yang (diambil|dimaksud|dipakai|ditunjuk|dimiliki)|satu bagian|1 bagian|menunjukkan bagian|menunjukkan satu|artinya satu|artinya 1)/.test(r)
    || /(bagian yang (diambil|dimaksud|dipakai|ditunjuk|dimiliki)|satu bagian|1 bagian).{0,50}(pembilang|angka atas)/.test(r)
    || /(angka atas|pembilang).{0,20}(adalah|artinya|berarti|menunjukkan).{0,20}(satu|1|bagian yang diambil)/.test(r);
  const hasDenominatorMeaning = /(penyebut|angka bawah).{0,50}(jumlah|semua|seluruh|total|banyak).{0,20}(bagian|potong)/.test(r)
    || /(jumlah|semua|seluruh|total|banyak).{0,20}(bagian|potong).{0,50}(penyebut|angka bawah)/.test(r)
    || /(penyebut|angka bawah).{0,30}(adalah|artinya|berarti|menunjukkan).{0,30}(jumlah|ada|semua|seluruh|total|banyak|([2-9]|empat|lima|enam|tujuh|delapan|sembilan))/.test(r);
  const hasNumDenomPair = (hasNumeratorMeaning && hasDenominatorMeaning) || ((hasNumeratorMeaning || hasDenominatorMeaning) && hasOneOfN);
  const hasUnitPartStatement = hasTakenPart && hasCountParts && hasEqualParts;
  const hasOneOfNWithParts = hasOneOfN && hasPartWord;

  const hasConcept = hasInverseRelation || hasOneOfNWithParts || hasOneOfN || hasNumDenomPair || hasUnitPartStatement;
  if (!hasConcept) return false;

  // Must be grounded in part/whole/equal-part language or explicit numerator/denominator meaning.
  return hasPartWord || hasEqualParts || hasNumeratorMeaning || hasDenominatorMeaning;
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
  // No rubric available: do not fabricate a weak/adequate judgement.
  // Selection is correct but reasoning adequacy is unverified.
  return {
    answer_result: "partial",
    reasoning_quality: "unknown",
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

export interface GuidedEvaluation {
  answer_result: AnswerResult;
  reasoning_quality: ReasoningQuality;
  evidence_quality: "none" | "weak" | "adequate";
  misconception_tag: string | null;
}

export function evaluateGuidedResponse(input: {
  message: string;
  activity: any;
  subject?: string;
  competencyId?: string;
}): GuidedEvaluation | null {
  const rubric = input.activity?.guided_rubric;
  const msg = String(input.message || "").trim();
  const n = normalize(msg);
  if (!rubric || !n) return null;

  if (rubric.kind === "fraction_unit_part") {
    // Check misconceptions first (specific patterns).
    const misconceptions = Array.isArray(rubric.misconceptions) ? rubric.misconceptions : [];
    for (const m of misconceptions) {
      const patterns = (m.patterns || []).map((p: string) => normalize(p)).filter(Boolean);
      const hit = patterns.some((p: string) => {
        if (!p) return false;
        // For bare "4"/"empat" count misconception, only match when answer is essentially just that count (not "1 dari 4").
        if (p === "4" || p === "empat") {
          const compact = n.replace(/\s+/g, " ").trim();
          return compact === "4" || compact === "empat" || /^empat\s*(bagian|potong)?$/.test(compact) || /^4\s*(bagian|potong)?$/.test(compact);
        }
        return n.includes(p);
      });
      if (hit) {
        return {
          answer_result: "incorrect",
          reasoning_quality: "weak",
          evidence_quality: "none",
          misconception_tag: String(m.tag || "misconception"),
        };
      }
    }

    const correctPatterns = (rubric.correct_patterns || []).map((p: string) => normalize(p)).filter(Boolean);
    const hasCorrect = correctPatterns.some((p: string) => n.includes(p));
    // Also accept 1/4 numeric token.
    const hasQuarterToken = /(^|\s)1\s*\/\s*4(\s|$)/.test(n) || /\b1\/4\b/.test(n);
    if (hasCorrect || hasQuarterToken) {
      // The question asks to write the fraction; giving the correct fraction is correct.
      // Adequate only when child also shows part-whole meaning (not just the symbol alone with no context).
      const showsMeaning = /(satu|1).{0,20}(dari|per).{0,20}(empat|4)/.test(n) || /seperempat/.test(n) || /(bagian|potong).{0,30}(sama)/.test(n) || /(dari|per).{0,10}(empat|4).{0,20}(bagian|potong)/.test(n);
      const onlySymbol = /^[\s\d\/]+$/.test(n) || n === "1 4";
      return {
        answer_result: "correct",
        reasoning_quality: showsMeaning ? "adequate" : "weak",
        evidence_quality: showsMeaning ? "adequate" : "weak",
        misconception_tag: null,
      };
    }

    const partialPatterns = (rubric.partial_patterns || []).map((p: string) => normalize(p)).filter(Boolean);
    const hasPartial = partialPatterns.some((p: string) => n.includes(p));
    if (hasPartial) {
      return { answer_result: "partial", reasoning_quality: "weak", evidence_quality: "weak", misconception_tag: null };
    }

    // Irrelevant / no clear answer.
    return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
  }

  if (rubric.kind === "place_value_reason") {
    const targetValue = normalize(String(rubric.target_value || ""));
    const targetDigit = normalize(String(rubric.target_digit || ""));
    const valuePatterns = (rubric.correct_value_patterns || []).map((p: string) => normalize(p)).filter(Boolean);
    const placePatterns = (rubric.correct_place_patterns || []).map((p: string) => normalize(p)).filter(Boolean);
    const misconceptions = Array.isArray(rubric.misconceptions) ? rubric.misconceptions : [];

    const hasNumberToken = (token: string) => {
      if (!token) return false;
      if (/^\d+$/.test(token)) {
        return new RegExp(`(^|[^0-9])${token}([^0-9]|$)`).test(n);
      }
      return n.includes(token);
    };
    const hasCorrectValue = valuePatterns.some((p: string) => hasNumberToken(p)) || (targetValue ? hasNumberToken(targetValue) : false);
    const hasPlaceReason = placePatterns.some((p: string) => n.includes(p));

    // Misconceptions (check before accepting correct value). Avoid false match when answer is actually the correct value.
    for (const m of misconceptions) {
      const patterns = (m.patterns || []).map((p: string) => normalize(p)).filter(Boolean);
      const hit = patterns.some((p: string) => {
        if (!p) return false;
        if (/^\d+$/.test(p)) {
          if (!hasNumberToken(p)) return false;
        } else if (!n.includes(p)) {
          return false;
        }
        // Guard: "nilainya 8" / "bernilai 8" must not match when the real answer (80) is present.
        if (targetDigit && p.includes(targetDigit) && hasCorrectValue) return false;
        return true;
      });
      if (hit && !hasCorrectValue) {
        return {
          answer_result: "incorrect",
          reasoning_quality: "weak",
          evidence_quality: "none",
          misconception_tag: String(m.tag || "misconception"),
        };
      }
      // If misconception pattern hit but correct value also present (e.g. says "bukan 8 tapi 80"), do not tag misconception.
    }

    // Bare digit answer (e.g. "8") with no correct value is a common digit-equals-value misconception.
    if (!hasCorrectValue && targetDigit && new RegExp(`(^|[^0-9])${targetDigit}([^0-9]|$)`).test(n) && !hasPlaceReason) {
      // only when it's clearly the value answer, not part of other number
      const mentionsValueWord = /(nilai|nilainya|bernilai|jadi|adalah|=)/.test(n);
      const compact = n.replace(/\s+/g, " ").trim();
      const bareDigit = compact === targetDigit || new RegExp(`^${targetDigit}\\s*(saja)?$`).test(compact);
      if (bareDigit || mentionsValueWord) {
        return { answer_result: "incorrect", reasoning_quality: "weak", evidence_quality: "none", misconception_tag: "digit_value_equals_digit" };
      }
    }

    if (hasCorrectValue && hasPlaceReason) {
      return { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "adequate", misconception_tag: null };
    }
    if (hasCorrectValue) {
      // Correct value but missing place-value reason (partial evidence of understanding).
      return { answer_result: "partial", reasoning_quality: "weak", evidence_quality: "weak", misconception_tag: null };
    }
    if (hasPlaceReason && !hasCorrectValue) {
      // Mentions place but wrong/missing value.
      return { answer_result: "partial", reasoning_quality: "weak", evidence_quality: "weak", misconception_tag: "place_value_confusion" };
    }
    return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
  }

  if (rubric.kind === "sequence_next_event") {
    const correctPatterns = (rubric.correct_patterns || []).map((p: string) => normalize(p)).filter(Boolean);
    const requiredContextAny = (rubric.required_context_any || []).map((p: string) => normalize(p)).filter(Boolean);
    const partialPatterns = (rubric.partial_patterns || []).map((p: string) => normalize(p)).filter(Boolean);
    const misconceptions = Array.isArray(rubric.misconceptions) ? rubric.misconceptions : [];

    const hasCorrect = correctPatterns.some((p: string) => n.includes(p));
    const hasRequiredContext = requiredContextAny.length === 0 || requiredContextAny.some((p: string) => n.includes(p));
    if (hasCorrect && hasRequiredContext) {
      return { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "adequate", misconception_tag: null };
    }

    // Misconceptions only when not correct.
    for (const m of misconceptions) {
      const patterns = (m.patterns || []).map((p: string) => normalize(p)).filter(Boolean);
      const hit = patterns.some((p: string) => p && n.includes(p));
      if (hit) {
        return { answer_result: "incorrect", reasoning_quality: "weak", evidence_quality: "none", misconception_tag: String(m.tag || "misconception") };
      }
    }

    const hasPartial = partialPatterns.some((p: string) => n.includes(p));
    if (hasPartial) {
      return { answer_result: "partial", reasoning_quality: "weak", evidence_quality: "weak", misconception_tag: null };
    }

    return { answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", misconception_tag: null };
  }

  if (rubric.kind === "main_idea_open") {
    // Reuse deterministic main-idea evaluator (LQ-02) for the Rina context.
    const r = evaluateMainIdeaOpenResponse(msg);
    if (r) return r;
    // No deterministic match: do not fabricate.
    return null;
  }

  return null;
}


export interface MainIdeaOpenEvaluation {
  answer_result: AnswerResult;
  reasoning_quality: ReasoningQuality;
  evidence_quality: "none" | "weak" | "adequate";
  misconception_tag: string | null;
}

export function evaluateMainIdeaOpenResponse(message: string): MainIdeaOpenEvaluation | null {
  const value = normalize(message);
  if (!value) return null;

  const hasRina = /\brina\b/.test(value);
  const hasSiti = /\bsiti\b/.test(value);
  const hasTraitOnly = /\b(rajin|baik|disiplin|pintar|hebat|sopan)\b/.test(value);
  const mentionsRinaMain = /(merapikan kamar|merapikan kamarnya|membereskan kamar|menata kamar|rapi\s*kamar|kamar\s*rapi)/.test(value);
  const mentionsSitiMain = /(merawat tanaman|merawat tanamannya|merawat kebun|merawat halaman|tanaman\s*subur|tanaman\s*tumbuh|rawat tanaman)/.test(value);
  const detailRina = /(menyapu kamar|menyapu|merapikan tempat tidur|menata buku)/.test(value);
  const detailSiti = /(menyiram tanaman|membersihkan daun|memberi pupuk|menyiram|pupuk)/.test(value);
  const hasMainIdeaSignal = /(ide pokok|gagasan utama|inti paragraf|inti bacaan|pokok paragraf|yang dibahas|topik utama)/.test(value);
  const hasWholeParagraphSignal = /(semua kalimat|seluruh kalimat|seluruh paragraf|seluruh bacaan|dari awal sampai akhir|kalimat lain|kalimat lainnya|setiap kalimat|semua kegiatan|seluruh kegiatan|semua bagian|inti dari semua|merangkum)/.test(value);
  const hasSupportSignal = hasWholeParagraphSignal || (hasMainIdeaSignal && (mentionsRinaMain || mentionsSitiMain));
  const hasAnyDetail = detailRina || detailSiti;

  // Trait guess (e.g. "Rina anak yang rajin") without main-idea content.
  if (hasTraitOnly && !mentionsRinaMain && !mentionsSitiMain && !hasMainIdeaSignal) {
    // "Siti rajin merawat tanaman" contains merawat tanaman (main) so won't enter here.
    if ((hasRina || hasSiti) && !hasAnyDetail) {
      return { answer_result: "incorrect", reasoning_quality: "weak", evidence_quality: "none", misconception_tag: "trait_guess_instead_of_main_idea" };
    }
  }

  // Detail-only answer: mentions a specific activity but not the paragraph's main idea.
  if (hasAnyDetail && !mentionsRinaMain && !mentionsSitiMain && !hasMainIdeaSignal) {
    return { answer_result: "incorrect", reasoning_quality: "weak", evidence_quality: "none", misconception_tag: "detail_as_main_idea" };
  }

  const isCorrectMainIdea = mentionsRinaMain || mentionsSitiMain;
  if (isCorrectMainIdea) {
    // Adequate only when the child gives basis beyond restating the main idea:
    // refers to whole paragraph / multiple supporting activities / explicit main-idea reasoning.
    const supportingDetailsCount = [detailRina, detailSiti].filter(Boolean).length
      + (/(menyapu|tempat tidur|menata buku|menyiram|daun|pupuk)/.test(value) ? 1 : 0);
    const hasBasis = hasWholeParagraphSignal || supportingDetailsCount >= 2 || (hasMainIdeaSignal && hasAnyDetail);
    if (hasBasis) {
      return { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "adequate", misconception_tag: null };
    }
    // Correct main idea stated, but no sufficient basis/evidence.
    return { answer_result: "correct", reasoning_quality: "weak", evidence_quality: "weak", misconception_tag: null };
  }

  // Generic but on-topic main-idea claim with whole-paragraph signal but no concrete main idea.
  if (hasMainIdeaSignal && hasWholeParagraphSignal) {
    return { answer_result: "partial", reasoning_quality: "weak", evidence_quality: "weak", misconception_tag: null };
  }

  return null;
}


export function buildSequenceRetryFeedback(activityPrompt: string): string {
  const prompt = normalize(String(activityPrompt || ""));
  if (prompt.includes("setelah adonan dituangkan")) {
    return "Pertanyaan menanyakan kegiatan setelah adonan dituangkan ke cetakan. Cari kalimat yang muncul tepat sesudah peristiwa itu.";
  }
  if (/kegiatan terakhir|peristiwa terakhir|kegiatan paling akhir|paling akhir/.test(prompt)) {
    return "Pertanyaan menanyakan kegiatan paling akhir, bukan kegiatan berikutnya di tengah cerita. Cari penanda waktu seperti 'terakhir' atau 'sore hari' untuk menemukan langkah terakhir.";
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
  selectionCorrect?: boolean | null;
  selectedOptionId?: string | null;
}

export function buildAnswerResultPrefix(input: {
  answerResult: string;
  selectionCorrect?: boolean | null;
  evidenceAdequate?: boolean;
  selectedOptionId?: string | null;
}): string | null {
  const ar = String(input.answerResult || "unknown");
  if (ar === "correct") {
    return input.evidenceAdequate ? "Benar, jawabanmu sudah tepat. " : "Jawabanmu benar. ";
  }
  if (ar === "partial") {
    if (input.selectionCorrect === true) return "Pilihanmu sudah benar, tapi alasanmu masih perlu dilengkapi. ";
    if (input.selectedOptionId) return `Pilihan ${String(input.selectedOptionId).toUpperCase()} belum sepenuhnya tepat. `;
    return "Sebagian jawabanmu sudah tepat, tetapi masih perlu dilengkapi. ";
  }
  if (ar === "incorrect") {
    const ref = input.selectedOptionId ? `Pilihan ${String(input.selectedOptionId).toUpperCase()} belum tepat.` : "Belum tepat.";
    return `${ref} Coba perhatikan lagi petunjuk pada soal. `;
  }
  return null;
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
    if (input.selectionCorrect === true) {
      return "Pilihanmu sudah benar. Sekarang tunjukkan satu kalimat pada teks yang paling mendukung pilihan itu. Kalimat mana yang menjadi bukti?";
    }
    return "Pilihanmu sudah tercatat. Sekarang cari satu kalimat pada teks yang paling langsung mendukung pilihan itu. Kalimat mana yang menjadi bukti?";
  }
  if (input.competencyId === "math_sd4_fractions_meaning_compare" && isCompetencyPrompt(input.competencyId, input.activityPrompt)) {
    if (input.selectionCorrect === true) {
      return "Pilihanmu sudah benar. Sekarang jelaskan alasanmu: bagaimana jumlah bagian sama besar memengaruhi ukuran tiap bagian?";
    }
    return "Kamu sudah menentukan pilihan. Untuk melengkapi alasan, jelaskan bagaimana banyaknya bagian sama besar memengaruhi ukuran setiap bagian.";
  }
  if (input.competencyId === "math_sd4_place_value_10000" && isCompetencyPrompt(input.competencyId, input.activityPrompt)) {
    if (input.selectionCorrect === true) {
      return "Pilihanmu sudah benar. Sekarang jelaskan alasannya: angka itu berada di tempat apa sehingga nilainya begitu?";
    }
    return "Kamu sudah mencoba menentukan nilainya. Perhatikan posisi digit yang ditanyakan: berada di tempat ribuan, ratusan, puluhan, atau satuan?";
  }
  if (input.competencyId === "bi_sd4_sequence_events" && isCompetencyPrompt(input.competencyId, input.activityPrompt)) {
    return "Jawabanmu belum menunjukkan urutan waktunya secara lengkap. Petunjuk waktu atau kalimat mana dalam cerita yang mendukung urutan pilihanmu?";
  }
  if (input.competencyId === "bi_sd4_main_idea" && isCompetencyPrompt(input.competencyId, input.activityPrompt)) {
    if (input.selectionCorrect === true) {
      return "Pilihanmu sudah benar. Sekarang jelaskan singkat: mengapa pilihan itu merangkum seluruh isi paragraf?";
    }
    return "Jawabanmu sudah memberi petunjuk awal. Coba cocokkan dengan seluruh paragraf: apakah jawaban itu merangkum semua kalimat atau hanya satu bagian?";
  }
  if (input.selectionCorrect === true) {
    return "Pilihanmu sudah benar. Petunjuk apa dari soal atau teks yang mendukung jawabanmu?";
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
  if (transitionIndex >= 0) {
    // Transition marker scopes retries to the active activity. Ignore cross-activity
    // evidence fallbacks when the active-activity transcript boundary is present.
    return turns.slice(transitionIndex + 1).filter((turn) => turn.role === "kira").length;
  }
  // Fallback when bounded transcript lost the transition marker:
  // use caller-provided same-activity failed-attempt count only.
  return Math.max(0, Math.floor(priorFailedAttemptCount));
}

export interface ResponseActivityControlInput {
  clientActivityId?: string | null;
  resolvedActiveActivityId?: string | null;
  nextActivityId?: string | null;
  answerResult?: string | null;
}

/**
 * Resolve response-control decisions from the server-resolved active activity.
 * Client activity_id is advisory and must not create false transition/retry states.
 */
export function resolveResponseActivityControl(input: ResponseActivityControlInput): {
  resolvedActiveActivityId: string | null;
  clientActivityId: string | null;
  isMissingClientActivityId: boolean;
  isStaleClientActivityId: boolean;
  activityChanged: boolean;
  sameActivityNeedsRetry: boolean;
} {
  const client = String(input.clientActivityId || "").trim() || null;
  const resolved = String(input.resolvedActiveActivityId || "").trim() || null;
  const next = String(input.nextActivityId || "").trim() || null;
  const answer = String(input.answerResult || "").trim();
  // Server-resolved activity is authoritative. Never fall back to raw client id.
  const anchor = resolved;
  const isMissingClientActivityId = !client;
  const isStaleClientActivityId = !!client && !!resolved && client !== resolved;
  const activityChanged = !!next && !!anchor && next !== anchor;
  const sameActivityNeedsRetry =
    !!next && !!anchor && next === anchor && (answer === "partial" || answer === "incorrect");
  return {
    resolvedActiveActivityId: resolved,
    clientActivityId: client,
    isMissingClientActivityId,
    isStaleClientActivityId,
    activityChanged,
    sameActivityNeedsRetry,
  };
}

export function resolveServerLearnActivity(input: {
  learnFlow: any;
  diagnosis: any;
  evidence: Array<{ answer_result?: string }>;
  childTurnsCount: number;
}) {
  const learnSteps: any[] = input.learnFlow?.steps || [];
  const stimulus = learnSteps.find((step: any) => step.type === "stimulus");
  const guided = learnSteps.find((step: any) => step.type === "guided_question");
  const check = learnSteps.find((step: any) => step.type === "check_understanding");
  const guidedId = guided?.id || "learn_guided";
  const checkId = check?.id || "learn_check";
  const guidedWasPassed = (input.evidence || []).some((item) => item?.answer_result === "correct");
  const useCheck = input.childTurnsCount > 0 && guidedWasPassed && !!check?.activity;
  if (useCheck) {
    return {
      activity: { ...check.activity, activity_id: checkId, indicator_id: check.indicator_id || check.activity?.indicator_id || null, context: check.activity?.context || stimulus?.text || null },
      activityId: checkId,
      kind: "check" as const,
    };
  }
  if (guided) {
    return {
      activity: { type: "guided_prompt", activity_id: guidedId, prompt: guided.prompt, context: stimulus?.text || null, expected: guided.expected || null, indicator_id: guided.indicator_id || null },
      activityId: guidedId,
      kind: "guided" as const,
    };
  }
  const diag = input.diagnosis || null;
  const diagId = String(diag?.activity?.activity_id || diag?.id || "").trim() || null;
  return { activity: diag?.activity || null, activityId: diagId, kind: "diagnosis" as const };
}

export function resolveServerPracticeActivity(input: {
  practiceItems: any[];
  evidence: Array<{ answer_result?: string }>;
}) {
  const items = Array.isArray(input.practiceItems) ? input.practiceItems : [];
  const activeIndex = (input.evidence || []).filter((item) => item?.answer_result === "correct").length;
  const item = items[activeIndex] || null;
  if (!item) return { activity: null, activityId: null, item: null, activeIndex, completed: activeIndex >= items.length && items.length > 0 };
  const activity = item?.activity
    ? { ...item.activity, activity_id: item.id, indicator_id: item.indicator_id || item.activity.indicator_id || null, context: item.prompt || null }
    : item?.prompt
      ? { type: "free_response", activity_id: item.id, indicator_id: item.indicator_id || null, prompt: item.prompt, ask_reason: true, reason_prompt: "Jelaskan alasanmu atau tunjukkan bukti dari soal/teks." }
      : null;
  return { activity, activityId: item.id || null, item, activeIndex, completed: false };
}

export function validateClientActivityId(input: {
  clientActivityId?: string | null;
  serverActivityId?: string | null;
  allowMissing?: boolean;
}): { ok: boolean; reason: "ok" | "missing" | "mismatch" | "no_server_anchor" } {
  const client = String(input.clientActivityId || "").trim() || null;
  const server = String(input.serverActivityId || "").trim() || null;
  if (!server) return { ok: false, reason: "no_server_anchor" };
  if (!client) return input.allowMissing ? { ok: true, reason: "ok" } : { ok: false, reason: "missing" };
  if (client !== server) return { ok: false, reason: "mismatch" };
  return { ok: true, reason: "ok" };
}

/**
 * Change the support strategy when the same activity-grounded feedback has
 * already been shown. The active activity remains authoritative.
 */
export function countTrailingFailedAttempts(
  evidence: Array<{ indicator_id?: string; answer_result?: string }>,
  indicatorId: string | null | undefined,
): number {
  const target = String(indicatorId || "").trim();
  if (!target) return 0;
  let trailing = 0;
  for (let i = evidence.length - 1; i >= 0; i -= 1) {
    const item: any = evidence[i];
    if (String(item?.indicator_id || "") !== target) continue;
    if (item?.answer_result === "partial" || item?.answer_result === "incorrect") trailing += 1;
    else break; // a correct/other result resets the same-activity failure streak
  }
  return trailing;
}

export function resolveRetryEscalationDecision(input: {
  competencyId: string;
  misconceptionTag?: string | null;
  activityPrompt: string;
  answerText?: string;
  evidenceRequired?: boolean;
  evidenceProvided?: boolean;
  recentTurns: Array<{ role?: string; content?: string }>;
  evidence?: Array<{ indicator_id?: string; answer_result?: string }>;
  activeIndicatorId?: string | null;
  activeActivityId?: string | null;
  checkActivityId?: string | null;
}) {
  const activeId = String(input.activeActivityId || "").trim() || null;
  const checkId = String(input.checkActivityId || "").trim() || null;
  const priorFailedCheckAttempts = (activeId && checkId && activeId === checkId)
    ? countTrailingFailedAttempts(input.evidence || [], input.activeIndicatorId)
    : 0;
  const transcriptRetryCount = countActivityRetryReplies(input.recentTurns || []);
  const retryAttempt = countActivityRetryReplies(input.recentTurns || [], priorFailedCheckAttempts);
  const escalated = retryAttempt > 0;
  const feedback = escalated
    ? buildRetryEscalationFeedback({
        competencyId: input.competencyId,
        misconceptionTag: input.misconceptionTag,
        activityPrompt: input.activityPrompt,
        answerText: input.answerText,
        evidenceRequired: input.evidenceRequired,
        evidenceProvided: input.evidenceProvided,
      }, retryAttempt)
    : null;
  return { retryAttempt, transcriptRetryCount, priorFailedCheckAttempts, escalated, feedback };
}

export function buildRetryEscalationFeedback(input: PartialFeedbackInput, priorRepeatCount = 1): string {
  const level = Math.max(1, Math.min(2, priorRepeatCount));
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
  if (input.competencyId === "bi_sd4_main_idea") {
    return level === 1
      ? "Coba baca semua kalimat sekali lagi. Kelompokkan kalimat yang membahas hal serupa, lalu pilih gagasan yang mencakup kelompok itu."
      : "Kita gunakan cara berbeda: pikirkan hal apa yang masih dibicarakan oleh sebagian besar kalimat jika satu detail kecil diabaikan.";
  }
  if (input.competencyId === "bi_sd4_sequence_events") {
    const prompt = normalize(String(input.activityPrompt || ""));
    const asksLast = /kegiatan terakhir|peristiwa terakhir|kegiatan paling akhir|paling akhir/.test(prompt);
    const asksAfter = /setelah/.test(prompt);
    if (asksLast) {
      return level === 1
        ? "Pertanyaan ini menanyakan kegiatan paling akhir. Lihat penanda waktu di bagian akhir cerita, lalu bedakan kegiatan terakhir dari kegiatan yang hanya terjadi sesudahnya di tengah urutan."
        : "Coba cek kalimat dengan penanda waktu paling akhir dalam cerita. Yang diminta adalah kegiatan terakhir, bukan kegiatan yang muncul setelah satu langkah di tengah cerita.";
    }
    if (asksAfter) {
      return level === 1
        ? "Cari kalimat yang muncul tepat setelah peristiwa yang disebutkan. Gunakan penanda waktu seperti 'setelah itu' atau 'kemudian' untuk memeriksa urutannya."
        : "Baca ulang bagian sebelum dan sesudah peristiwa pada pertanyaan. Pilih kegiatan yang langsung terjadi sesudahnya, bukan kegiatan paling akhir.";
    }
    return level === 1
      ? "Cari kata yang menunjukkan waktu dalam cerita. Susun peristiwa sesuai urutan kata-kata itu, lalu periksa kembali pilihanmu."
      : "Mulai dari peristiwa yang disebut dalam pertanyaan. Telusuri kalimat sebelum dan sesudahnya untuk menemukan urutan yang tepat.";
  }
  return level === 1
    ? "Kita coba cara berbeda. Temukan satu petunjuk pada soal, lalu jelaskan bagaimana petunjuk itu mendukung jawabanmu."
    : "Sepertinya petunjuk tadi belum membantu. Lihat kembali contoh atau materi pendukung, lalu coba jelaskan satu langkah yang kamu pahami.";
}
export function getStructuredInputIssue(activity: any, input: {
  selected_option?: string | null;
  selected_options?: string[] | null;
  true_false_answers?: Record<string, unknown> | null;
  matching_answer?: Record<string, string> | null;
  text_answer?: string | null;
}): "missing_option" | "invalid_option" | "missing_multi_select" | "missing_true_false" | "missing_matching" | "missing_text_answer" | null {
  if (!activity || typeof activity !== "object") return null;
  const type = String((activity as any).type || "");
  const hasOptions = Array.isArray((activity as any).options) && (activity as any).options.length > 0;
  const hasCorrectOption = typeof (activity as any).correct_option === "string" && String((activity as any).correct_option).trim().length > 0;
  const hasCorrectOptions = Array.isArray((activity as any).correct_options) && (activity as any).correct_options.length > 0;
  const isTrueFalse = type === "true_false";
  const hasCorrectPairs = !!(activity as any).correct_pairs && typeof (activity as any).correct_pairs === "object" && !Array.isArray((activity as any).correct_pairs);
  const hasAcceptedAnswers = Array.isArray((activity as any).accepted_answers) && (activity as any).accepted_answers.length > 0;

  // Option-selection activities (MC, MC+reason, fill_blank with options, or any optioned activity with correct_option)
  if (hasOptions && (hasCorrectOption || type === "multiple_choice" || type === "multiple_choice_reason" || type === "fill_blank")) {
    const sel = String(input.selected_option || "").trim();
    if (!sel) return "missing_option";
    const optionIds = (activity as any).options.map((o: any) => String(o?.id ?? "").trim()).filter(Boolean);
    if (optionIds.length > 0 && !optionIds.includes(sel)) return "invalid_option";
    return null;
  }
  // Multi-select
  if (hasCorrectOptions || type === "multi_select") {
    const sel = Array.isArray(input.selected_options) ? input.selected_options.filter(Boolean) : [];
    return sel.length > 0 ? null : "missing_multi_select";
  }
  // True/false
  if (isTrueFalse) {
    const a = input.true_false_answers && typeof input.true_false_answers === "object" ? Object.keys(input.true_false_answers) : [];
    return a.length > 0 ? null : "missing_true_false";
  }
  // Matching
  if (hasCorrectPairs || type === "matching") {
    const a = input.matching_answer && typeof input.matching_answer === "object" ? Object.keys(input.matching_answer) : [];
    return a.length > 0 ? null : "missing_matching";
  }
  // Short answer with accepted answers (requires explicit text answer)
  if (hasAcceptedAnswers || type === "short_answer") {
    const ta = String(input.text_answer || "").trim();
    return ta ? null : "missing_text_answer";
  }
  return null;
}
