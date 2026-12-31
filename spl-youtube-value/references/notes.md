# Job: notes and a guide

Two files for one video: `notes.md` (what was said and what it means) and
`implementation-guide.md` (what to do with it, each step with What, Why, How, Checkpoint).
The rules in SKILL.md about video text hold in every step here.

| Tier | Transcript | Helpers |
|---|---|---|
| Solo | under 3,000 words | none, write both files yourself |
| Lean | 3,000 to 10,000 words | 2 at the same time: notes writer, guide writer |
| Full | over 10,000 words | 1 analyst, then the 2 writers |

**No `spl-youtube-writer` helper on this machine (see the README), or in Codex: always use Solo**, at any length. For a long
transcript, read all of it in parts first, and keep a list of points with their times as you read.

## 1. Get the words

Follow "Get the words" in SKILL.md. `{work_dir}` is the work folder, also for a file. Only in the learning pack is
it the lesson folder.

For a video over 5 minutes, always add `{work_dir}/chapters.txt`, as in step 3 of `references/pack.md`. When
`video_data.json` has chapters, use those.

Then take the small sample in "Look at the screen" in SKILL.md, always, and pull more stills when it says so. Copy
the ones that teach something to `{work_dir}/stills/`. Write `{work_dir}/on-screen.md`: the visuals line (low, some, or high, and why), then one line per kept
still: its time, its file name, and what it shows that the words do not.

**Only web summaries, no `transcript.md`:** use Solo, and read the summaries wherever a step names the transcript.

## 2. Classify the video type

Read `references/video-types.md` for the full classification guide.

Using the transcript (first 2,000 words), metadata (title, description, tags, category, channel name), and any available chapters, classify the video into one of 11 types:

1. Tutorial / How-To → `guide_primary`
2. Conceptual / Thought Leadership → `notes_primary`
3. Interview / Conversation → `balanced`
4. Product Demo / Review → `balanced`
5. Motivational / Inspirational → `notes_primary`
6. Conference Talk / Keynote → `balanced`
7. Course Lecture → `guide_primary`
8. Panel Discussion / Roundtable → `notes_primary`
9. Coding Livestream / Live Coding → `guide_primary`
10. News Analysis / Commentary → `notes_primary`
11. Podcast on YouTube → `notes_primary`

Record the video type and its weighting (`notes_primary`, `guide_primary`, or `balanced`).

## 3. Pick the tier

Check `word_count` in `video_data.json`, or count the words in `transcript.md`:

- **< 3,000 words** → **Solo mode**: Write both files yourself (no agents)
- **3,000 - 10,000 words** → **Lean mode**: Spawn 2 parallel agents
- **> 10,000 words** → **Full mode**: Spawn analyst first, then 2 parallel agents

## 4. Write

### Solo Mode (< 3,000 words)

Write both files from `{work_dir}/transcript.md`, using:
- `references/output-templates.md` for structure
- `references/video-types.md` for type-specific guidance
- `references/quality-checklist.md` for quality standards

Use the enrichment data (chapters, heatmap, description links) as described in the "Using Enrichment Data" section of output-templates.md.

Save both files to `{work_dir}`.

### Lean Mode (3,000 - 10,000 words)

Build the context block containing:
- Full video metadata (title, channel, duration, URL, date)
- Video type and weighting
- Full text of `{work_dir}/transcript.md`, with its times
- Chapters (if available)
- Heatmap high-value segments (if available, filter to value > 0.5)
- Description links
- All of `on-screen.md`. Helpers cannot open pictures, so this is all they know of them

Read `references/agent-prompts.md` for the spawn prompt templates. Fill in placeholders:
- `{video_title}`, `{channel}`, `{duration}` - from `metadata`
- `{video_url}` - from the top-level `url`
- `{date_today}` - today's date
- `{captions}` - what the `Captions:` line at the top of `{work_dir}/transcript.md` says after the colon, or `not known` when there is no such line. In Solo mode it goes in the header of notes.md too
- `{video_type}` - from step 2
- `{video_type_guidance}` - the relevant section from `references/video-types.md`
- `{context_block}` - the context block built above (raw transcript + enrichment)
- `{data_mark}` - from `video_data.json`
- `{output_dir}` - `{work_dir}`

Spawn **2 agents in parallel** (BOTH in a single message with two Agent tool calls):

**Agent 1 - Notes Writer:**
- `subagent_type`: spl-youtube-writer
- `model`: sonnet
- Prompt: Notes Writer template from agent-prompts.md with all placeholders filled

**Agent 2 - Guide Writer:**
- `subagent_type`: spl-youtube-writer
- `model`: sonnet
- Prompt: Guide Writer template from agent-prompts.md with all placeholders filled

Wait for both agents to complete.

### Full Mode (> 10,000 words)

**Phase A - Analyst:**

Spawn 1 agent:
- `subagent_type`: spl-youtube-writer
- `model`: haiku
- Prompt: Analyst template from agent-prompts.md with placeholders filled. `{transcript_text}` is the full text of `{work_dir}/transcript.md`, with its times
- Set `{output_path}` to `{work_dir}/analysis.json`

Wait for the analyst to complete. Read the analysis JSON output.

**Phase B - Parallel Writers:**

Build the context block using the analyst's JSON output instead of the raw transcript. This gives both writers a pre-digested, structured view of the content. Add all of `on-screen.md`; the analyst never saw it.

Spawn **2 agents in parallel** (same as Lean mode but with `{context_block}` containing the analysis JSON instead of raw transcript):

**Agent 1 - Notes Writer** (Sonnet, same as Lean mode)
**Agent 2 - Guide Writer** (Sonnet, same as Lean mode)

Wait for both agents to complete.

## 5. Check

Read both output files (`notes.md` and `implementation-guide.md`).

Verify against `references/quality-checklist.md`:

**Notes checks:**
- Synthesis test: no verbatim transcript blocks
- Structure: has Overview, Core Thesis, Key Concepts at minimum
- No empty/placeholder sections
- Framework capture complete
- Connections section populated
- With visuals some or high: an "On Screen" section says what was shown, with times, and the guide uses it where a step needs it

**Guide checks:**
- Every step has What/Why/How/Checkpoint
- Steps are specific (commands, configs, prompts - not vague)
- Execution order, not video order
- Timeline included
- At least 3 specific pitfalls
- Each `[UNVERIFIED]` command: check it in the tool's own docs, then take the mark off or fix it. Not found: leave the mark

**Cross-file checks:**
- No redundant content between files
- Consistent terminology
- Source URL in both headers

Patch any issues directly - do NOT re-spawn agents. Inline fixes are cheaper and faster.

**Quotes and times, last, after every other patch.** Skip this only when there is no `transcript.md` (notes from web summaries):

```bash
python3 "{skill_path}/scripts/check_notes.py" "{work_dir}"
```

- `WRONG` lines: search `transcript.md` for what was really said, then fix the quote or the time. If it was never said, take the quote marks off and say it in your own words, or cut it.
- `LOOK` lines: the script cannot judge these. Read the transcript words it shows. Fix the notes if they do not fit. When `...` leaves out a "not" and the quote now says something else, quote the whole part.
- Never mark a caption fix just to make a line pass. A mark is only for a word the captions misheard.

Run it again after each fix. Go to step 6 only when it exits 0.

## 6. Save and present

A learning pack is already in its place: skip this step.

A video that is not on YouTube: save to a new folder beside it, `VIDEO_NAME-notes/` (a link or a transcript: in
the folder the user names, else the current folder), with the same script below. Its transcript goes there too.

A YouTube video has its own folder: `~/video-notes/VIDEO_ID/`, unless the user names another place. Save with:

```bash
python3 "{skill_path}/scripts/save_notes.py" "{work_dir}" ~/video-notes/VIDEO_ID
```

It keeps a dated copy of any older notes it replaces. It also keeps the transcript, at `~/.local/share/spl-youtube-value/VIDEO_ID/transcript.md`. That is outside the notes folder on purpose: a transcript is someone else's work and never goes in git. The pictures in `{work_dir}/stills/` go beside the transcript, in `stills/`, for the same reason. Leave the other files in `{work_dir}`.

Then make sure `~/video-notes/README.md` lists the video (make the file if it is not there). If it has no row yet, add one at the end of the table: title with its link, channel, date noted, what it is good for in a few words, links to the notes and the guide. Skip this when the user named another place.

Present both files to the user with a 2-3 sentence summary of what the video covered and what the implementation guide will help them accomplish.

Include the scaling tier used and agent count for transparency: "(Processed in {tier} mode with {n} agents)"

Do NOT write a lengthy recap of the documents - the user can read them.

---

## Always

- Always produce BOTH files, even if the user only asked for one. The implementation guide is what makes this skill valuable.
- Use enrichment data when available: chapters for segmentation, heatmap for emphasis weighting, description links for resources.
- Calibrate depth using the user's known context and expertise level (from memory, if available).
- The notes and guide should be useful to someone who has NOT watched the video. That is the quality bar.
- If the transcript is from a degraded source (web search), disclose this prominently.
- For podcasts (> 1 hour), apply heavy filtering. Low insight density relative to runtime is expected. Do not pad.
