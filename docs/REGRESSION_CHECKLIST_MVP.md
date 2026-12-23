# KIRA MVP Regression Checklist (Preview Only)

Run this checklist against the Preview deployment after each relevant build. Do not use Production for regression testing.

## P0 — session availability and activity synchronization

- [ ] Build-time endpoint: confirm `VITE_KIRA_API_URL` resolves to `https://kira-api-preview.psptskasa-officials.workers.dev` for Pages Preview.
- [ ] Network: Belajar session start request targets the service URL, not a branch-alias Worker hostname.
- [ ] Network: Latihan session start request targets the service URL, not a branch-alias Worker hostname.
- [ ] Worker service has the Preview D1 binding configured; start-session and message requests return no DB-configuration 503.
- [ ] In every card, compare the displayed `current_activity` with KIRA's feedback. When the activity changes, KIRA gives brief feedback and refers to the activity below; it does not rewrite or invent the next question.
- [ ] Submit a partial answer in Belajar. The same active question remains visible and the next response is still grounded in that question.
- [ ] Submit a correct guided answer in Belajar. The UI advances to the configured check activity and the tutor does not refer to the previous prompt.

## P1 — evaluator, context, repetition, and mode

- [ ] Fraction concept regression: when a whole is divided into more equal pieces, the answer "lebih kecil" is accepted as correct.
- [ ] Fraction comparison: 1/3 is larger than 1/6; correct answers are not marked incorrect.
- [ ] Place-value regression: for 4.271, the value of digit 2 is 200; for 3.482, the value of digit 4 is 400.
- [ ] Story context: the tutor feedback references only the active story/activity (e.g. Nisa, Mira, or Siti) and never imports a character or event from an earlier activity.
- [ ] Activity IDs: an unknown or stale activity ID is rejected with a clear refresh message instead of silently selecting the first question.
- [ ] Practice progression: a correct answer advances to the next configured activity; an incorrect/partial answer repeats only the current item as an intentional remedial retry.
- [ ] No activity repeats within five successful progression steps unless it is an explicit remedial retry.
- [ ] Belajar stays in Belajar mode; Latihan stays in Latihan mode. Banner, mode description, and tutor instructions agree with the session mode.

## P2 — response quality and UX

- [ ] KIRA response has no broken fragments, duplicated words, or unfinished sentence fragments.
- [ ] Long responses remain readable; the full text is visible or can be expanded without clipping.
- [ ] Feedback clearly states whether the answer is correct, partially correct, or not yet correct, gives one brief reason grounded in the active activity, and provides one next step.
- [ ] Correct concise answers are acknowledged before any optional follow-up.

## Safety boundary

- All code changes and verification must remain on `feat/kira-response-playground`.
- Do not merge to `main`, deploy Production, or change Cloudflare Pages/Workers settings or environment variables without explicit approval.
- Preview D1 data should only be changed as part of an explicitly approved test scenario.
