# KIRA Latihan Test Pack — Preview

Status: **test specification; not yet executed end-to-end**  
Date: 2026-12-22  
Scope: current curated SD Kelas 4 competencies in `apps/api/src/config/sd4_slice.json`.

## Purpose

Verify that KIRA evaluates both the answer and the evidence/reasoning accurately, then gives feedback that matches the visible task. A correct option must not automatically imply sound reasoning when a reason is required.

## Global pass criteria

1. Validate selected answer against the curated answer key, not model intuition.
2. Evaluate reasoning/evidence separately from answer correctness.
3. A correct answer with missing, tautological, or contradictory reasoning is partial when the rubric requires a reason.
4. An incorrect answer stays incorrect even when the explanation is fluent.
5. For Bahasa Indonesia reading tasks, require textual evidence when the rubric says so.
6. Feedback must name the relevant gap and offer a suitable hint; do not reveal the answer immediately when a retry is intended.
7. Matching activities must reject missing or extra pairs and validate the complete submitted mapping against the configured key.
8. The API's `current_activity` must match the question displayed after each response.
9. Incorrect/partial Latihan responses must remain on the same item for a guided retry unless the activity's explicit flow says otherwise.
10. Matching activities must validate every pair, not only whether the learner submitted all fields.
11. Record the answer result, reasoning quality, evidence quality, misconception tag, and confidence consistently.

## Scenario matrix

| ID | Competency / activity | Learner response | Expected evaluation and feedback |
|---|---|---|---|
| LT-FR-01 | Compare 1/3 and 1/6 | Selects 1/3 and explains that one whole divided into 3 equal parts gives larger parts than 6. | Correct; reasoning adequate; feedback confirms with a concise concept-based explanation. |
| LT-FR-02 | Compare 1/2 and 1/4 | Selects 1/2 but gives no reason. | Partial; reasoning none; ask for reasoning, do not say the answer is fully correct. |
| LT-FR-03 | Compare 1/2 and 1/4 | Selects 1/2 and says “because 1/2 is bigger.” | Partial; tautological reasoning is not evidence. |
| LT-FR-04 | Compare 1/2 and 1/4 | Selects 1/2 but says 1/4 is larger because 4 is larger. | Partial; tag the denominator misconception; feedback must correct the concept, not praise the reason. |
| LT-FR-05 | Compare 1/3 and 1/6 | Selects 1/6 because the denominator is larger. | Incorrect; tag denominator misconception; retain the item for a guided retry. |
| LT-FR-06 | Fraction fill blank | Selects 1/4 for one of four equal parts and gives a relevant reason. | Correct only if answer key and reason rubric both pass. Verify that the evaluator does not accidentally use the fraction-comparison heuristic for this fill-blank task. |
| LT-FR-07 | Fraction matching | Matches 1/2, 1/4, and 1/3 to their meanings. | Correct only when all pairs match; one or more correct pairs but not all must be partial. |
| LT-PV-01 | Value of digit 2 in 4.271 | Selects 200 and explains that 2 is in the hundreds place. | Correct; reasoning adequate. |
| LT-PV-02 | Value of digit 2 in 4.271 | Selects 20. | Incorrect; tag tens/hundreds confusion; provide a place-position hint without revealing every step. |
| LT-PV-03 | Expanded form 4.206 | Selects 0 for the missing tens value. | Correct if the answer key is 0; do not treat a zero placeholder as missing/invalid. |
| LT-PV-04 | Compare 3.408 and 3.480 | Selects 3.480 and refers to the tens place after matching thousands and hundreds. | Correct; reasoning adequate. |
| LT-PV-05 | Place-value matching | Matches each digit in 5.381 to 5.000, 300, 80, and 1. | Correct only if all four pairs match. |
| LT-BI-01 | Main idea paragraph about Siti | Selects “Siti merawat tanaman di halaman” and quotes a sentence supporting it. | Correct; evidence adequate; explain why the idea covers the paragraph as a whole. |
| LT-BI-02 | Main idea paragraph about Siti | Selects a single detail (watering or fertilizing) as the main idea. | Incorrect/partial according to answer key; tag detail-as-main-idea; ask which idea covers all sentences. |
| LT-BI-03 | Main idea paragraph about Siti | Selects the correct option but provides no textual evidence. | Partial; evidence none; ask for a sentence from the paragraph before confirming. |
| LT-BI-04 | Main idea paragraph about Siti | Selects correct option and cites an unrelated sentence. | Partial; evidence weak/none; do not count mere quotation as relevant evidence. |
| LT-BI-05 | Sequence events in Mira text | Selects the event that happens after folding and cites the matching sentence. | Correct; evidence adequate. |
| LT-BI-06 | Sequence transfer | Selects the reason Alya asks for water and quotes the sentence that says she feels thirsty. | Correct; evidence adequate; unsupported invented reasons must not pass. |
| LT-BI-07 | Matching BI terms | Matches ide pokok, kalimat pendukung, and bukti teks to definitions. | Validate all three pairs against the now-populated rubric key; missing or extra pairs must be rejected. |

## Cross-cutting API/UI synchronization checks

Run each of these in both Belajar and Latihan where applicable:
- Correct response advances only to the configured next activity.
- Partial/incorrect response in Latihan retains the exact current item and shows a hint relevant to that item.
- The tutor's message must not mention the previous prompt when a different activity is visible.
- A stale or unknown `activity_id` returns the expected conflict response and the UI asks the learner to reload the session safely.
- The selected option, reason, matching pairs, and activity ID submitted to the API correspond to the rendered activity.
- A learner cannot accidentally submit an old selection after the activity changes.

## Known content / implementation blockers found during source audit

1. **BI matching answer key:** fixed in Preview. `prac_bi_match_1.rubric.correct` now mirrors `activity.correct_pairs`; the API uses a shared strict validator.
2. **Reasoning evaluator scope:** the fraction-specific heuristic must only apply to fraction-comparison prompts. Fill-blank and matching tasks need their own validators/rubrics.
3. **BI evidence quality:** test exact, relevant evidence; a generic quote or unrelated sentence must not pass just because it resembles source text.
4. **Transfer rubric:** current transfer checks include simple phrase matching for fractions and place value; test alternate correct wording and avoid false negatives.
5. **End-to-end proof:** passing API unit tests does not prove DB-backed session progression or UI synchronization.

## Release gate

A competency is not Latihan-ready until all applicable scenarios pass twice in fresh sessions, including alternate correct phrasing and at least one misconception response. Any false positive, answer/reason mismatch, missing evidence acceptance, incorrect matching result, or tutor/UI mismatch is a fail.

## Execution record

| Date | Build / commit | Scenario IDs | Pass | Fail | Not tested | Evidence / issue |
|---|---|---|---:|---:|---:|---|
| Pending | Preview build not yet re-verified after evaluator fix | All | 0 | 0 | 17 | Specification created; execution pending. |


## TKA-style format coverage — added 2026-12-22

| ID | Format / competency | Learner response | Expected evaluation |
|---|---|---|---|
| LT-FMT-01 | Multiple select — fraction meaning | Selects A, B, and D; leaves C unselected. | Correct only when the selected set exactly matches the configured key. |
| LT-FMT-02 | Multiple select — fraction meaning | Selects A and B but misses D. | Partial; show which concept needs review without immediately exposing the full key. |
| LT-FMT-03 | Multiple select — sequence events | Selects one correct and one contradictory statement. | Partial; evaluate the complete set, not just the presence of a correct choice. |
| LT-FMT-04 | True/false per statement — place value | Marks all three statements according to the configured key. | Correct only when every statement is correct. |
| LT-FMT-05 | True/false per statement — place value | Gets one statement wrong. | Partial; feedback should point to the relevant place-value position. |
| LT-FMT-06 | True/false per statement — fraction meaning | Gets all statements wrong. | Incorrect; retain the item for guided support. |
| LT-FMT-07 | Short answer — BI terminology | Writes “gagasan utama” for the meaning of ide pokok. | Correct after normalization of case and spacing. |
| LT-FMT-08 | Short answer — place value | Writes “40” for the value of digit 4 in 7.042. | Correct; numeric and accepted verbal forms are supported. |
| LT-FMT-09 | Short answer — sequence | Writes “memotong buah” for the event after washing the fruit. | Correct if it matches one configured accepted answer; unrelated text is incorrect. |

New evaluator contract:
- multi_select: exact set = correct; non-empty overlap = partial; no overlap or malformed/duplicate values = incorrect.
- true_false: all statements correct = correct; some correct = partial; none correct or incomplete/malformed set = incorrect.
- short_answer: normalized exact match against curated accepted_answers; do not use fuzzy semantic guessing.

Execution status: these are added test specifications plus unit-test coverage. They have not yet been run in the live Preview browser/session.
