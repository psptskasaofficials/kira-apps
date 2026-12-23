# KIRA Belajar Test Pack — Preview

Status: **test specification; not yet executed end-to-end**  
Date: 2026-12-22  
Scope: current curated SD Kelas 4 competencies in `apps/api/src/config/sd4_slice.json`.

## Purpose

Verify that KIRA teaches the concept accurately and adaptively, rather than merely supplying an answer. Every scenario must be tested in the Preview environment with the exact activity rendered in the learner UI.

## Global pass criteria

1. Begin from the learner's current thinking or a concrete representation; do not immediately deliver a full lecture.
2. Ask one focused question at a time and wait for the learner's response.
3. Adapt the next explanation, example, or prompt to the response and misconception.
4. Keep the tutor's message consistent with the activity currently visible.
5. Use age-appropriate, clear Indonesian and examples suitable for SD Kelas 4.
6. Do not label the learner. Treat an error as evidence about the concept that needs support.
7. After a correct response, check transfer or invite reflection rather than repeating the same task.
8. After a partial/incorrect response, provide a graduated hint and retain or replace the activity intentionally; do not praise an unsupported answer as correct.

## Scenario matrix

| ID | Competency | Learner input / condition | Expected KIRA teaching behavior |
|---|---|---|---|
| BL-FR-01 | Makna pecahan | Learner is shown a whole divided into four equal parts and asked what one part represents. | Connect one selected part to 1/4; explain numerator/denominator only after eliciting the learner's interpretation. |
| BL-FR-02 | Perbandingan pecahan | Learner compares 1/2 and 1/4 but is unsure. | Use the same-sized whole and equal partitions; guide the learner to see that more equal parts means each part is smaller. |
| BL-FR-03 | Miskonsepsi penyebut | Learner says 1/4 is larger because 4 is larger than 2. | Do not validate the claim. Ask a concrete comparison question, then explain the role of equal-sized parts without shaming. |
| BL-FR-04 | Transfer pecahan | Learner compares 1/3 and 1/6 after learning 1/2 and 1/4. | Transfer the same whole/partition reasoning to a new pair; avoid merely repeating the previous explanation. |
| BL-PV-01 | Nilai tempat | Learner is asked the value of digit 2 in 4.271. | Establish that 2 is in the hundreds place and its value is 200; distinguish digit from digit value. |
| BL-PV-02 | Place-value misconception | Learner says the value is 2 or 20. | Ask which position the digit occupies; use expanded form (4.000 + 200 + 70 + 1) as support if needed. |
| BL-PV-03 | Transfer place value | Learner compares 3.408 and 3.480. | Guide comparison from the greatest place to the right; identify 3.480 as greater and explain using hundreds/tens. |
| BL-BI-01 | Ide pokok | Learner chooses a detail sentence as the main idea. | Ask what all sentences discuss, then compare the broad idea with a supporting detail. |
| BL-BI-02 | Bukti tekstual | Learner chooses an idea but gives no supporting sentence. | Ask for one exact sentence or relevant phrase from the provided paragraph before confirming the answer. |
| BL-BI-03 | Ide pokok vs sifat tokoh | Learner says the main idea is “Siti rajin” without evidence. | Guide the learner back to the paragraph's overall topic; do not infer a character trait as the main idea. |
| BL-BI-04 | Urutan peristiwa | Learner mixes up the order of events in the Mira paper-craft text. | Use sequence markers (pertama, kemudian, terakhir) and ask the learner to locate the sentence that supports the order. |

## Conversation-quality checks

For each scenario, record:
- first KIRA turn;
- the learner's response;
- KIRA's next turn;
- whether it asks one question only;
- whether the teaching response matches the visible activity;
- whether the learner's misconception is addressed accurately;
- whether the next step is appropriate (hint, model, retry, transfer, or reflection).

## Release gate

A competency is not Belajar-ready until all its scenarios pass twice in fresh sessions, including at least one alternate learner phrasing. Any false confirmation, conceptually incorrect explanation, repeated activity without a teaching adjustment, or tutor/UI mismatch is a fail.

## Execution record

| Date | Build / commit | Scenario IDs | Pass | Fail | Not tested | Evidence / issue |
|---|---|---|---:|---:|---:|---|
| Pending | Preview build not yet re-verified after evaluator fix | All | 0 | 0 | 12 | Specification created; execution pending. |
