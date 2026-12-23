# KIRA Knowledge Intelligence & Independent Examiner V1.0
**Status:** Architecture blueprint — draft for Preview implementation planning  
**Date:** 2026-12-23  
**Repository:** `psptskasaofficials/kira-apps`  
**Target branch:** `feat/kira-response-playground`  
**Production:** No changes authorized or performed.

## 1. Purpose

Establish a controlled knowledge lifecycle for KIRA and introduce an Independent AI Examiner that evaluates learning materials and learner-facing experiences without allowing the tutor to certify its own quality.

The system has three separate responsibilities:

1. **AI Tutor (KIRA):** uses approved learning materials to guide students through Belajar, Latihan, and transfer activities.
2. **Independent Examiner:** tests the material, answer keys, rubrics, reasoning, misconception handling, and the actual learner experience.
3. **Admin / Quality Gate:** reviews evidence, resolves disputed or uncertain findings, and explicitly approves publication.

The Examiner is not a second tutor and must not directly publish, edit approved content, or change production data.

## 2. Architecture principles

- Separate tutoring from examination. Tutor output is never accepted as proof that its own content is correct.
- Prefer an examiner model different from the tutor model or model family when benchmark evidence supports it. A different prompt on the same model is a fallback, not full independence.
- Combine model-based review with deterministic validators, curated answer keys, explicit rubrics, schema validation, and human review.
- Report measured results per dimension. Do not produce a single mastery percentage that hides a critical failure.
- Treat AI scores as estimates with evidence and confidence, not ground truth.
- A safety failure, wrong fundamental concept, invalid answer key, or harmful pedagogical behavior is a publication blocker regardless of average score.
- Keep source provenance and immutable material versions.
- Use the same learner-facing Belajar and Latihan components, Learning Engine, prompt assembly, and evaluator path in simulation as in the real learner experience. Use synthetic or reviewed anonymized data only.
- Preview first. No Production, Cloudflare, Worker, D1, R2, binding, or deployment changes without separate explicit approval.

## 3. High-level flow

```text
Source intake
  -> extraction / OCR / normalization
  -> Markdown draft + provenance
  -> Admin content review
  -> structured learning material + versioned rubrics
  -> Knowledge Test Packs (public + hidden)
  -> deterministic checks
  -> Independent Examiner review
  -> Belajar / Latihan learner-experience simulation
  -> scoring, evidence, disagreement and root-cause report
  -> Admin Quality Gate
  -> publish approved immutable version
  -> monitor, regression-test, supersede or rollback
```

Source upload does not make content trusted or available to students. Only a reviewed and approved material version can be published.

## 4. Components and responsibilities

### 4.1 Knowledge Base

Keep two separate but linked records:

- **Source Library:** original PDF, DOCX, TXT, HTML, URL snapshot, images, source owner, license/permission, publisher, publication date, page references, extraction status and checksum.
- **KIRA Learning Material:** curated Markdown package, grade/phase, subject, topic, competencies, indicators, learning objectives, prerequisites, key concepts, examples, misconceptions, Belajar flow, Latihan items, transfer tasks, answer keys and rubrics.

Suggested Markdown package layout:

- `material.md` — canonical readable content and learning flow.
- `metadata.json` — identity, grade, subject, competency mapping and version metadata.
- `rubric.json` — scoring criteria and evidence requirements.
- `test-pack.json` — visible test definitions and references.
- `assets/` — approved images or other learning assets.

Keep the original source immutable. Extracted text and AI-generated drafts must retain page/section provenance. Do not copy or expose copyrighted source passages wholesale; use permitted excerpts, summaries, citations and original teaching explanations.

### 4.2 Independent Examiner

Use an adapter-based examiner interface so the model provider can be changed without changing the material lifecycle.

Examiner tasks:

1. **Concept accuracy:** identify unsupported, contradictory or incorrect claims.
2. **Answer-key and rubric audit:** check each item against its source material and key.
3. **Reasoning quality:** assess whether expected reasoning is valid and age-appropriate.
4. **Misconception coverage:** test likely wrong ideas and whether feedback addresses the actual misconception.
5. **Pedagogical quality:** check grade fit, clarity, cognitive load, one-question-at-a-time behavior, and whether the tutor gives away an answer before the learner has tried.
6. **Transfer:** test whether the concept remains valid in a new context rather than only repeating familiar wording.
7. **Safety and privacy:** check age suitability, unsafe instructions, unnecessary personal data, and disclosure risks.
8. **Experience simulation:** test the real Belajar and Latihan cards through the same application path used by learners.

The Examiner must return structured findings: test ID, material version, dimension, verdict, evidence references, explanation, severity, confidence, and suggested correction. Reject malformed output; never treat an unparseable response as a pass.

### 4.3 Deterministic validation

Use deterministic checks wherever an objective rule exists:

- exact and normalized answer-key matching;
- structured activity schema and required-field validation;
- matching, multi-select and true/false completeness;
- numeric or symbolic checks where a safe, well-defined validator exists;
- text-evidence requirement checks;
- version and provenance integrity;
- regression checks for known critical cases.

Do not use deterministic string matching as the sole judge of open-ended reasoning. Route those cases to rubric-based examination and human review.

### 4.4 Admin Quality Gate

Admin can inspect the source, material version, test runs, failures, evidence, examiner disagreement and change history.

Admin actions:
- review and edit a draft;
- request targeted retest;
- approve a specific immutable version;
- reject or archive a draft;
- publish an approved version;
- supersede or roll back to a previously approved version.

No model or aggregate score can publish a material by itself.

## 5. Testing design

Maintain two connected test tracks.

### Track A — Knowledge Test Center

Tests the content independently of the user interface:

- concept and factual accuracy;
- answer-key and rubric correctness;
- reasoning and explanation validity;
- application to new examples;
- misconception identification and feedback suitability;
- hidden transfer and adversarial edge cases;
- safety and age appropriateness.

### Track B — Learner Experience Test

Runs the actual KIRA learner journey in a controlled Preview simulation:

- Belajar: opening, grade adaptation, guided question, scaffold, understanding check and response to confusion.
- Latihan: correct, incorrect, partially correct, malformed and repeated-misconception answers.
- Transfer: new context, evidence requirement and independent application.
- UI/API contract: displayed activity ID, response, next activity, retry state and progress state remain synchronized.

Test scenarios should include correct, incorrect, partial, ambiguous, repeated misconception, request-for-answer, irrelevant answer and transfer. Use synthetic learner profiles and never production student records.

### Test-set separation

- **Visible pack:** used during authoring and iterative debugging.
- **Hidden pack:** withheld from the material authoring prompt and used to detect memorization or overfitting.
- **Regression pack:** immutable critical scenarios that must continue passing after changes.

Every run must record the exact material, rubric, test-pack, prompt/config and model versions.

## 6. Scoring and publication gates

Do not finalize numeric thresholds until a representative benchmark set has been curated and manually adjudicated.

Report at least these dimensions separately:

| Dimension | Evidence |
|---|---|
| Concept accuracy | Validated claims, contradictions, unsupported claims |
| Answer-key integrity | Item-level key and rubric verification |
| Application and transfer | Hidden scenarios and novel contexts |
| Misconception handling | Coverage and correctness of feedback |
| Pedagogical quality | Belajar / Latihan behavior and grade suitability |
| Learner experience | Card and API/UI journey results |
| Safety and privacy | Critical findings and remediation |

Each dimension should include tested count, passed count, failed count, not-tested count, score, confidence/limitations and evidence links. A percentage is calculated only from executed, scorable cases; not-tested cases must never be silently counted as passed.

### Gate policy

- **BLOCKED:** safety/privacy critical issue, fundamental concept error, invalid answer key, or a critical learner-flow defect.
- **NEEDS REVISION:** fixable non-critical failures or unresolved examiner disagreement.
- **READY FOR ADMIN REVIEW:** all mandatory automated checks pass and evidence is complete.
- **APPROVED:** Admin approves this exact version after reviewing the evidence.
- **PUBLISHED:** approved version is made available to learner-facing KIRA.
- **RETIRED / ROLLED BACK:** version is no longer active or has been replaced.

A high average cannot override a critical failure. Uncertain or conflicting examiner findings require manual adjudication.

## 7. Storage and data architecture proposal

This is a target design, not a statement that infrastructure already exists.

### Cloudflare R2 — private object storage

Proposed Preview bucket: `kira-knowledge-base-preview`.

Suggested immutable object prefixes:

- `sources/{source_id}/{source_version}/original`
- `sources/{source_id}/{source_version}/extracted.md`
- `materials/{material_id}/{material_version}/material.md`
- `materials/{material_id}/{material_version}/metadata.json`
- `materials/{material_id}/{material_version}/rubric.json`
- `test-packs/{pack_id}/{pack_version}/pack.json`
- `reports/{run_id}/report.json`

Keep the bucket private. Access objects through authenticated and authorized Worker endpoints. Do not expose public object URLs or accept arbitrary object keys from clients. Validate MIME type, file size, extension, content and ownership. Use immutable versioned keys; do not overwrite a published object.

### D1 — metadata and relational records

Proposed logical tables:

- `kb_sources`
- `kb_source_versions`
- `kb_materials`
- `kb_material_versions`
- `kb_competency_mappings`
- `kb_test_packs`
- `kb_test_pack_versions`
- `kb_test_runs`
- `kb_test_results`
- `kb_findings`
- `kb_publications`
- `kb_audit_events`

D1 stores metadata, relationships, statuses, object keys, version pointers, run summaries and audit history. R2 stores document bodies, assets and detailed reports. Use foreign keys where supported by the chosen schema and explicit application-level integrity checks.

### Security and retention

- Keep R2 private and Worker-mediated.
- Authorize every source, material, run and report operation on the server.
- Store no student names or identifiable student records in content-quality test runs.
- Keep secrets out of Markdown, test packs and browser bundles.
- Log Admin actions and publication decisions.
- Define retention and deletion policy before storing uploads.
- Apply copyright/license review before source ingestion or publication.

## 8. Proposed service boundaries

These are logical boundaries, not implemented endpoints:

- `POST /admin/kb/sources` — register/upload a source.
- `POST /admin/kb/sources/:id/extract` — start extraction.
- `POST /admin/kb/materials` — create a draft material.
- `POST /admin/kb/materials/:id/versions` — create an immutable version.
- `POST /admin/kb/materials/:id/test-runs` — run selected test packs.
- `GET /admin/kb/test-runs/:id` — retrieve report and evidence.
- `POST /admin/kb/materials/:id/approve` — Admin approval for an exact version.
- `POST /admin/kb/materials/:id/publish` — publish approved version.
- `POST /admin/kb/materials/:id/rollback` — restore a previously approved version.

Every mutation must be authenticated, authorized, validated, auditable and idempotent where appropriate. Do not implement these endpoints until schema and access-control design are reviewed.

## 9. Delivery phases

### Phase 0 — foundation audit (current prerequisite)

- Confirm branch HEAD, CI and existing learning/evaluation architecture.
- Fix the current CI blocker before feature work.
- Inventory existing D1 schema, Worker bindings, environments and current Preview behavior without changing infrastructure.
- Record what is implemented versus proposed.

**Exit:** clean CI on the feature branch and a verified architecture/infrastructure inventory.

### Phase 1 — content contract and test specifications

- Define Markdown, metadata, rubric and version schemas.
- Build a small adjudicated benchmark set across the four existing SD4 competencies.
- Define visible, hidden and regression test packs.
- Define score calculation and critical-failure rules.

**Exit:** schema validation and repeatable offline tests; no cloud storage dependency yet.

### Phase 2 — Preview storage foundation

- Create the Preview-only R2 bucket after explicit infrastructure approval.
- Configure a Preview Worker binding only after approval.
- Add D1 metadata migrations after schema review.
- Test private upload/read, immutable versions, authorization and audit events.

**Exit:** secure Preview-only storage tests pass. Production untouched.

### Phase 3 — Examiner prototype

- Compare candidate models against the adjudicated benchmark.
- Choose the model using measured accuracy, stability, latency, cost and safety.
- Implement structured examiner output and deterministic validation.
- Add disagreement handling and reproducible test runs.

**Exit:** examiner meets the agreed benchmark and critical safety/concept gates.

### Phase 4 — learner-experience simulation and Admin review

- Connect test runner to the real Belajar and Latihan components and learning API.
- Add Admin test-run reports, evidence, findings and approval workflow.
- Verify regression and version traceability.

**Exit:** end-to-end Preview QA passes with Admin approval required.

### Phase 5 — staged rollout

- Pilot with reviewed materials and synthetic test data first.
- Collect Admin adjudications and improve the benchmark.
- Expand subjects/grades gradually.
- Production rollout remains a separate approval decision.

## 10. Current repository and CI audit snapshot

Verified on 2026-12-23:

- Feature branch ref resolves to commit `ec7cba2760b9dbddcb5821cc5532855743c965a3`.
- The current CI push run for that commit is run `51056736458` (#588), conclusion **FAILURE**.
- Job `verify`: Typecheck passed; API unit tests failed; web build was skipped.
- The failing test is `sequence retry reply composes exactly one prefix for every helper branch` in `apps/api/tests/evaluation.test.mjs`.
- Source inspection shows the assertion regex is over-escaped: it expects a literal backslash before the period, while `buildSequenceRetryReply` correctly returns `Belum tepat. ` followed by the feedback. This is a test assertion defect, not evidence of a duplicate prefix in the helper. Fix and rerun CI before treating the branch as green.
- Current Worker model constant in `apps/api/src/index.ts` is `@cf/google/gemma-4-26b-a4b-it`. The current `Env` interface exposes `AI` and optional `DB`; no R2 binding appears in the inspected interface.
- Existing deterministic evaluators are in `apps/api/src/evaluation.ts`; existing learning configuration is imported by `apps/api/src/learning.ts`. This is useful groundwork, but it is not yet a dynamic Admin-managed Knowledge Base or independent examiner.
- Existing `apps/api/package.json` runs Node API unit tests and TypeScript typecheck. No new examiner service or storage integration is claimed here.
- R2 bucket, Worker binding, D1 schema for Knowledge Base, examiner integration and Admin dashboard have not been created by this blueprint.

## 11. Immediate next actions

1. Correct the over-escaped test assertion on `feat/kira-response-playground` and rerun the full CI workflow.
2. Audit the existing D1 schema and Wrangler environment configuration read-only; do not change bindings or cloud resources.
3. Turn the content and rubric contracts into machine-validated schemas and a small benchmark pack.
4. Compare examiner model candidates against that benchmark before selecting a provider/model.
5. Request explicit approval before creating the Preview R2 bucket, changing Worker bindings or applying D1 migrations.

## 12. Decision record

- **Approved direction:** separate AI Tutor, Independent Examiner and Admin Quality Gate.
- **Approved testing approach:** automated checks plus human approval; no auto-publication based only on model score.
- **Approved learner-experience approach:** test the same Belajar and Latihan experience used by learners in a controlled simulation.
- **Proposed storage:** private Cloudflare R2 for content/artifacts and D1 for metadata/relationships. Not provisioned yet.
- **Model choice:** intentionally undecided until benchmark comparison.
- **Production:** no changes authorized or performed.
