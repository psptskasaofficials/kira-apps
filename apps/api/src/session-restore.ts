type RestoreSession = {
  id: string;
  child_id: string;
  subject: string;
  competency_id: string;
  stage: string;
  summary_text: string | null;
};

export function buildSessionRestorePayload(session: RestoreSession, turns: { role: string; content: string }[], evidence: any[], competency: any) {
  const childTurns = turns.filter((turn) => turn.role === "child");
  const kiraTurns = turns.filter((turn) => turn.role === "kira");
  if (childTurns.length !== kiraTurns.length) {
    return { recoverable: false, reason: "Jawaban terakhir belum memiliki respons KIRA yang tersimpan. Mulai sesi baru agar urutan latihan tidak keliru." };
  }
  if (childTurns.length !== evidence.length) {
    return { recoverable: false, reason: "Catatan penilaian sesi belum lengkap. Mulai sesi baru agar progres tidak dipulihkan secara keliru." };
  }

  const mode = session.stage === "practice" ? "practice" : "learn";
  const learnSteps: any[] = competency.learn_flow?.steps || [];
  const stimulus = learnSteps.find((step) => step.type === "stimulus");
  const modeling = learnSteps.find((step) => step.type === "modeling");
  const guided = learnSteps.find((step) => step.type === "guided_question");
  const check = learnSteps.find((step) => step.type === "check_understanding");
  const learn_content = mode === "learn" ? {
    objective: competency.learn_flow?.objective || competency.title,
    stimulus: stimulus?.text || null,
    visual: stimulus?.visual || null,
    media: stimulus?.media || null,
    modeling: modeling?.text || null,
  } : null;

  let current_activity: any = null;
  if (session.stage === "practice") {
    const items: any[] = competency.practice_items || competency.practice_flow?.items || [];
    // Only a correct response advances to the next practice item. Incorrect and
    // partial responses are retries, so child-turn count alone would skip items.
    const activeIndex = evidence.filter((item) => item.answer_result === "correct").length;
    const item = items[activeIndex];
    current_activity = item?.activity
      ? { ...item.activity, activity_id: item.id, indicator_id: item.indicator_id || item.activity.indicator_id || null, context: item.prompt || null }
      : item?.prompt
        ? { type: "free_response", activity_id: item.id, indicator_id: item.indicator_id || null, prompt: item.prompt, ask_reason: true, reason_prompt: "Jelaskan alasanmu atau tunjukkan bukti dari soal/teks." }
        : null;
  } else if (session.stage === "learn" || session.stage === "diagnose") {
    const guidedWasPassed = evidence.some((item) => item.answer_result === "correct");
    const useCheck = childTurns.length > 0 && guidedWasPassed && !!check?.activity;
    current_activity = useCheck
      ? { ...check.activity, activity_id: check.id || "learn_check" }
      : guided
        ? { type: "guided_prompt", activity_id: guided.id || "learn_guided", prompt: guided.prompt, expected: guided.expected || null, indicator_id: guided.indicator_id || "I1", context: stimulus?.text || null }
        : (competency.diagnosis?.activity || null);
  }

  const lastChildText = childTurns[childTurns.length - 1]?.content || "";
  const support = competency.support_material;
  const support_material = support && Array.isArray(support.trigger) &&
    support.trigger.some((word: string) => lastChildText.toLocaleLowerCase("id").includes(String(word).toLocaleLowerCase("id")))
    ? { explanation: support.explanation || null, example: support.example || null, visual: support.visual || null, media: support.media || null, prompt_hint: support.prompt_hint || null }
    : null;

  const opening = mode === "practice"
    ? "Mode Latihan. Coba kerjakan soal ini dulu sendiri ya. Kalau butuh bantuan, bilang saja."
    : "Mode Belajar. " + (competency.learn_flow?.objective || ("Ayo pahami " + String(competency.title || "topik ini").toLocaleLowerCase("id") + " pelan-pelan."));
  const messages = turns.map((turn) => ({ role: turn.role === "child" ? "child" : "kira", text: turn.content }));
  if (!messages.length) messages.push({ role: "kira", text: opening });

  return {
    recoverable: true,
    session: { id: session.id, competency_id: session.competency_id, subject: session.subject, stage: session.stage },
    mode,
    messages,
    current_activity,
    learn_content,
    support_material,
    summary: null,
  };
}

