# Stimulus Manager — Preview QA

Target branch: `feat/kira-response-playground`

## Automated checks
- [ ] `pnpm typecheck`
- [ ] `pnpm build`

## Shared visual behavior
- [ ] Open the fraction competency in Belajar: the fraction illustration appears inside the learning stimulus area.
- [ ] Open the same competency in Latihan: the visual appears with the practice-oriented label.
- [ ] Switch to Bahasa Indonesia: the fraction-only illustration is not shown.
- [ ] Move between activities: a visual appears only when the active activity carries a visual/media descriptor.

## Media validation behavior
- [ ] An approved curated image with HTTPS URL, alt text, source title, source URL, license, and attribution is displayed.
- [ ] A curated image missing license or attribution is hidden.
- [ ] An approved AI image with prompt, model, reviewer, and review timestamp is displayed.
- [ ] An AI image without review metadata is hidden.
- [ ] Pending or rejected media is hidden.
- [ ] HTTP URLs and protocol-relative URLs are hidden.
- [ ] Image alt text and optional caption are accessible/readable.

## Pedagogical review
- [ ] The visual is necessary/relevant to the stated competency and indicator.
- [ ] The image does not reveal an answer that the activity is intended to assess.
- [ ] Math diagrams have correct part counts, equal divisions, labels, and proportions.
- [ ] Bahasa Indonesia questions request only information supported by the stimulus.
- [ ] The visual is appropriate for SD/SMP age bands and contains no personal data.

## Deployment verification
- [ ] Confirm the latest Pages and Worker Preview deployments correspond to the branch head.
- [ ] Test in an actual browser on desktop and mobile.
- [ ] Do not merge to `main` or deploy Production as part of this checklist.
