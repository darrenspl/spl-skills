# Output Templates for YouTube Notes Skill

This file defines the structure and quality bar for the two output files this skill produces.

## File 1: notes.md — Structured Video Notes

The notes file captures the essence of the video in a way that's useful for future reference. Think of it as what an expert note-taker would produce — someone who understands the domain and knows what matters.

### Structure

```markdown
# [Video Title]

**Source:** [YouTube URL]
**Channel:** [Channel Name]
**Duration:** [Duration]
**Captions:** [Made by machine, so names may be wrong, or uploaded, and the language]
**Date Noted:** [Today's Date]

---

## Overview

[2-3 sentence executive summary — what is this video about and why does it matter?]

## Core Thesis

[The single most important argument or idea from the video, stated clearly]

## Key Concepts

### [Concept 1 Name]

[Explanation in your own words. Not a transcript excerpt — a synthesized understanding.]

### [Concept 2 Name]

[Continue for each major concept covered]

## On Screen

[Only when visuals are some or high. What was shown that the words do not say: code, commands, settings, diagrams, results. Each with its time and the still's file name]

## Notable Quotes & Moments

[Any particularly impactful statements, with approximate timestamps if available]

## Frameworks & Models Introduced

[If the speaker introduces any mental models, frameworks, methodologies, or systems — capture them here with enough detail to reconstruct them]

## Tools, Resources & References Mentioned

[Any specific tools, books, websites, people, or resources the speaker references]

## Connections & Related Ideas

[How does this connect to other things the user might know? What broader patterns does this fit into?]

## My Takeaways

[3-5 bullet points: the most actionable or memorable insights from this video]
```

### Quality Guidelines for Notes

The notes should be dense with insight, not padded with fluff. Every section should earn its place. If the video doesn't introduce frameworks, skip that section. If there are no notable quotes, skip that section. The goal is utility, not completeness-for-its-own-sake.

Write in a way that would make sense to someone who hasn't seen the video but has domain familiarity. Avoid vague summaries like "the speaker talked about productivity" — instead capture WHAT they said about it and WHY it matters.

---

## File 2: implementation-guide.md — Actionable Implementation Guide

This is the high-value deliverable. The implementation guide transforms passive knowledge from the video into a concrete action plan. It answers the question: "OK, I watched/learned this — now what exactly do I DO?"

### Structure

```markdown
# Implementation Guide: [Descriptive Title Based on Video's Core Teaching]

**Based on:** [Video Title] by [Channel Name]
**Source:** [YouTube URL]
**Guide Created:** [Today's Date]

---

## What You'll Achieve

[Clear statement of the outcome. What does "done" look like after following this guide?]

## Prerequisites

[What does someone need before starting? Knowledge, tools, accounts, resources, time commitment, etc.]

## Phase 1: [Foundation / Setup / Understanding]

### Step 1.1: [Specific Action]

**What:** [What exactly to do]
**Why:** [Why this step matters — connects back to the video's teaching]
**How:**
[Detailed, specific instructions. Not "set up your environment" but actual commands, clicks, configurations. Be prescriptive.]

**Checkpoint:** [How do you know this step is done correctly?]

### Step 1.2: [Next Action]
[Continue pattern...]

## Phase 2: [Core Implementation / Building / Execution]

### Step 2.1: [Specific Action]
[Same pattern as above]

## Phase 3: [Refinement / Optimization / Advanced]

### Step 3.1: [Specific Action]
[Same pattern as above]

## Validation Checklist

[A checklist of observable outcomes that confirm the implementation was successful]

## Common Pitfalls & Troubleshooting

[What typically goes wrong? What does the video warn about? What gotchas would a practitioner encounter?]

## Suggested Timeline

[Realistic timeline for implementation — when should each phase be done?]

## Next Steps & Going Deeper

[Where to go after this implementation is complete. Advanced topics, follow-up resources, iteration opportunities.]
```

### Quality Guidelines for Implementation Guide

The implementation guide must be specific enough that someone could follow it without watching the video. Vague instructions like "optimize your workflow" are worthless — instead provide "open your terminal and run `command x` to verify your setup."

Every step needs:
1. A clear action (WHAT to do)
2. Context from the video (WHY it works)
3. Specific instructions (HOW to do it)
4. A checkpoint (HOW TO VERIFY it worked)

The phasing should reflect natural implementation order, not the order topics appeared in the video. Reorganize for logical execution flow.

If the video is conceptual/philosophical rather than technical, the implementation guide should still be actionable — but the actions might be "reflection exercises," "journaling prompts," "conversation starters," "decision frameworks to apply," etc. Every video teaches something that can be acted on.

---

## Adapting to Video Type

Different videos require different emphasis:

**Tutorial / How-To videos:** Implementation guide is primary. Notes are supporting context. Steps should be extremely specific and include exact commands, settings, configurations.

**Conceptual / Thought Leadership:** Notes are primary. Implementation guide focuses on "how to apply this thinking" — decision frameworks, evaluation criteria, mental models to internalize.

**Interview / Conversation:** Notes capture multiple perspectives. Implementation guide synthesizes the best actionable advice from all speakers.

**Product Demo / Review:** Notes capture features, pros, cons, pricing. Implementation guide covers "how to evaluate if this is right for you" and "how to get started if you decide to adopt."

**Motivational / Inspirational:** Notes capture the core message and supporting stories. Implementation guide creates specific habit changes, accountability structures, or mindset exercises.

**Conference Talk / Keynote:** Notes capture the thesis, evidence chain, and call to action. Implementation guide helps apply the speaker's argument: evaluate if their claims hold in your context, adopt their framework if it passes scrutiny.

**Course Lecture:** Notes capture definitions, worked examples, and assumed prerequisites. Implementation guide becomes practice exercises, prerequisite gaps to address, and how to integrate the lecture into your cumulative learning.

**Panel Discussion / Roundtable:** Notes map each panelist's position on key questions, plus points of agreement and disagreement. Implementation guide creates a decision framework for choosing between the positions presented.

**Coding Livestream / Live Coding:** Notes capture the final working solution path with false starts removed, gotchas encountered, and libraries/tools used. Implementation guide is the cleaned-up, step-by-step implementation that the livestream was trying to achieve.

**News Analysis / Commentary:** Notes capture the event/claim, evidence cited, analyst's interpretation, and potential alternative interpretations. Implementation guide covers how to evaluate or respond to this development — decision criteria affected by this news.

**Podcast on YouTube:** Notes require HEAVY filtering — only capture highest-signal moments. Most podcasts have low insight density relative to runtime. Implementation guide may be minimal; disclose if the video doesn't contain enough actionable content for a meaningful guide.

---

## Using Enrichment Data

When the extraction script provides enrichment data, use it to improve output quality:

### Chapters
Use video chapters as section headings in notes.md where they align with meaningful topic breaks. Chapters provide the creator's own segmentation — prefer it over arbitrary grouping.

### Heatmap (Most-Replayed Segments)
High-replay segments indicate the most valuable content. Weight these segments more heavily in both files. If a segment has replay value > 0.8, it likely contains a key insight, surprising claim, or critical instruction.

### Description Links
Populate the "Tools, Resources & References Mentioned" section directly from description links. Categorize by type: GitHub repos, papers/articles, tools/products, speaker resources.

### Tags & Category
Use tags to confirm video type classification. Use category for broad content area context.

---

## Quality Standards

### Progressive Summarization
In notes.md, **bold the most important phrases** within each section. A reader skimming only the bold text should get the core message.

### 20-Word Sentence Target
In implementation-guide.md, aim for sentences under 20 words in procedural steps. Long sentences in how-to content kill readability. Break them up.

### What/Why/How/Checkpoint Pattern

Every implementation step must have all four elements:

**Good example:**
> **What:** Create the database migration file
> **Why:** The schema change from the video requires a new column for user preferences
> **How:** Run `npx prisma migrate dev --name add-user-preferences`
> **Checkpoint:** The migration file appears in `prisma/migrations/` and `npx prisma migrate status` shows no pending migrations

**Bad example:**
> Set up the database migration. This is important for the project. Follow the video's instructions to update your schema.

The bad example lacks specific commands, verifiable checkpoints, and clear rationale.
