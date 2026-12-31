# Quality Gate Checklist

This checklist is used by the lead agent to verify output before delivery. All items must pass or be explicitly noted as not applicable with a reason.

---

## Notes Quality Gate

- [ ] **Synthesis test**: No 3+ consecutive transcript sentences appear verbatim. Notes must be rewritten, not transcribed.
- [ ] **Structure completeness**: At minimum has Overview, Core Thesis, and Key Concepts sections.
- [ ] **Empty sections removed**: No sections with just "N/A", "None mentioned", or placeholder text. Omit empty sections entirely.
- [ ] **Insight density**: Every paragraph contains a distinct insight or piece of information. No filler.
- [ ] **Video type weighting**: If video type is `notes_primary`, notes should be longer and more detailed than the guide.
- [ ] **Framework capture**: Any framework or model introduced in the video is documented with enough detail to reconstruct it.
- [ ] **Connections made**: At least 1 connection to broader patterns or related knowledge.

---

## Implementation Guide Quality Gate

- [ ] **What/Why/How/Checkpoint**: Every step has all 4 elements.
- [ ] **Specificity test**: Steps contain concrete actions (commands, clicks, configs, specific prompts). No vague instructions like "improve your process."
- [ ] **Execution order**: Steps are in logical implementation order, NOT video presentation order.
- [ ] **Checkpoint verifiability**: Every checkpoint describes an observable, binary outcome (pass/fail).
- [ ] **20-word sentence target**: Step instructions average under 20 words per sentence.
- [ ] **Conceptual video handling**: If the video is conceptual, steps are specific reflection exercises, journaling prompts, conversation frameworks, or decision criteria — NOT vague platitudes.
- [ ] **Timeline included**: Realistic timeline with per-phase estimates.
- [ ] **Pitfalls section**: At least 3 specific, actionable pitfalls (not generic warnings).

---

## Quotes and Times

`scripts/check_notes.py` checks these in both files. It must exit 0.

- [ ] **Double quotes are only for words said in the video**, exactly as in the transcript. A question to ask yourself, a prompt to type, or a title goes in italics or backticks.
- [ ] **The time comes right after its quote**: `"exact words" (46:37, Joe)`.
- [ ] **Caption fixes are marked**: a word the captions misheard goes in square brackets, `"we use [Claude] every day"`. Three words at most, and quote at least two unmarked words for each marked one.
- [ ] **Words left out are marked** with `...`, inside one short stretch of speech, with at least three words in each part. Never leave out a "not", "never" or "can't" that way.
- [ ] **The notes header has the `Captions:` line**, so a reader knows when a machine wrote down the names.

---

## Cross-File Checks

- [ ] **No redundancy**: Notes and guide don't repeat the same content verbatim. They complement each other.
- [ ] **Consistent terminology**: Same concept uses the same term in both files.
- [ ] **Source attribution**: Video URL appears in both file headers.
