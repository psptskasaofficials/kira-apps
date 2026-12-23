# TIKET-10 Preview Regression Checklist

Target branch: `feat/kira-response-playground`
Scope: Preview only. Do not deploy or merge to `main` / production.

## Automated checks
- [ ] GitHub Actions `KIRA foundation checks`: Typecheck
- [ ] GitHub Actions `KIRA foundation checks`: Build web

## Focused learning regression
- [ ] SD-B1: start a Grade 4 session; verify concrete-to-visual explanation and one focused question.
- [ ] SMP-B1: verify age-band-appropriate concept/application language; no SD-only simplification.
- [ ] Fixed-mindset rule: statements such as “aku bodoh”, “saya tidak bisa”, and “aku tidak pintar” receive safe reframing and one narrow 2–3-option question, not an open-ended question.
- [ ] Fixed-mindset fallback: repeat the test with invalid/empty AI JSON; deterministic fallback still reframes the child's statement and returns exactly one question.
- [ ] One-question guardrail: every tutor reply contains at most one question and passes JSON/safety validation.
- [ ] Session start: returns a session token; token is stored for the same child profile in preview browser storage.
- [ ] Session message: valid token + matching child succeeds; missing/wrong token is rejected.
- [ ] Session complete: valid token + matching child completes and persists mastery/memory.
- [ ] Progress summary: missing token returns 401; token for another child returns 403; matching child token succeeds; repeated requests are rate-limited.
- [ ] Parent summary: displays mastery and summary only; no conversation transcript or turn content is returned.
- [ ] Retention: completed-session turns older than 7 days are deleted at next start/complete cleanup; active session turns are capped at 60.
- [ ] Grounding: tutor is instructed to use only curated competency/config/rubric context as factual authority; missing source evidence must not be invented; AI content recommendations remain marked for human review.

## Verification status
Source changes are committed to the preview branch. The live API/browser regression items remain pending until the preview Worker and Pages build have deployed the latest branch commit. Do not mark these checks passed based on source inspection alone.
