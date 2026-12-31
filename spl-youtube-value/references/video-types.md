# Video Type Classification Guide

This file defines the 11 video types this skill recognizes, how to identify them, and how type affects output emphasis.

## Weighting Definitions

- `notes_primary` — notes.md should be longer and more detailed; guide may be shorter or exercise-based
- `guide_primary` — implementation-guide.md is the primary deliverable; notes are supporting context
- `balanced` — both files receive roughly equal depth

---

## 1. Tutorial / How-To

**Description:** Step-by-step instructions for building or completing something specific. The video exists to transfer a repeatable procedure.

**Classification heuristics:**
- Title keywords: "how to", "tutorial", "guide", "step by step", "build", "create", "setup", "install", "configure"
- Channel patterns: dev/tech channels with specific tool focus, cooking/craft channels with product output
- Structural cues: numbered steps, screen recording with narration, clear start/end state
- Metadata category: Education, Science & Technology, Howto & Style

**Notes emphasis:** Prerequisites, conceptual context for why the steps work, gotchas, and alternatives the speaker considered but rejected.

**Guide emphasis:** The procedure itself — exact commands, configurations, settings. Steps must be specific enough to follow without watching the video.

**Weighting:** `guide_primary`

**Differs from Course Lecture:** Tutorial builds one specific thing toward a finished output. Course Lecture teaches generalizable concepts through examples, with no single deliverable.

---

## 2. Conceptual / Thought Leadership

**Description:** Explores ideas, theories, mental models, or big-picture arguments. The speaker is trying to shift how you think, not teach you a procedure.

**Classification heuristics:**
- Title keywords: "why", "explained", "what is", "understanding", "philosophy", "the truth about", "rethinking", "case for", "case against"
- Channel patterns: opinion/essay-style channels, think tanks, solo commentary without screen recording
- Structural cues: argument builds through examples and analogies, no step-by-step, speaker drives narrative
- Metadata category: Education, News & Politics, People & Blogs

**Notes emphasis:** The central argument, supporting evidence, frameworks introduced, counterarguments addressed, and how this changes how you should think or decide.

**Guide emphasis:** How to apply the thinking — decision frameworks, evaluation criteria, mental models to practice, situations where this lens applies.

**Weighting:** `notes_primary`

**Differs from Conference Talk:** Conceptual videos explore and examine. Conference talks argue toward a specific conclusion and call the audience to act.

---

## 3. Interview / Conversation

**Description:** One-on-one or small-group discussion with a domain expert, where the interviewer draws out the subject's knowledge and perspective.

**Classification heuristics:**
- Title keywords: "with [Person Name]", "interview", "Q&A", "conversation", "talks to", "sits down with", "ask me anything"
- Channel patterns: dedicated interview channels, journalist-led channels, creator secondary channels
- Structural cues: two distinct roles (questioner/answerer), topic shifts driven by questions, expert as primary source
- Metadata category: People & Blogs, Education

**Notes emphasis:** The expert's key positions, the most surprising or counterintuitive claims, the practical advice most grounded in their experience.

**Guide emphasis:** Synthesizes the best actionable advice extracted from the expert's answers — curated from across the full conversation, reordered for usefulness.

**Weighting:** `balanced`

**Differs from Podcast on YouTube:** Interview is shorter (typically under 90 min), more structured, with a clear interviewer/subject dynamic. The interviewer guides toward specific knowledge extraction.

---

## 4. Product Demo / Review

**Description:** Showcases or evaluates a specific tool, service, software, or physical product. May be an official demo or independent review.

**Classification heuristics:**
- Title keywords: "review", "demo", "hands-on", "first look", "vs", "comparison", "worth it", "tested", "honest review"
- Channel patterns: tech review channels, creator tool channels, affiliate-heavy channels
- Structural cues: product shown in use, pros/cons framing, price mentioned, affiliate links in description
- Metadata category: Science & Technology, Howto & Style

**Notes emphasis:** Feature set, performance characteristics, pricing, who it's for, notable limitations, how it compares to alternatives the speaker mentions.

**Guide emphasis:** How to evaluate whether this product fits your needs, and if you decide to adopt it, how to get started effectively.

**Weighting:** `balanced`

**Differs from Tutorial:** Demo/review evaluates and showcases the product's capabilities. Tutorial teaches you to use it to accomplish something specific.

---

## 5. Motivational / Inspirational

**Description:** Mindset-focused content about success, habits, life lessons, personal transformation, or overcoming obstacles.

**Classification heuristics:**
- Title keywords: "motivation", "mindset", "success", "how I", "my journey", "life lesson", "changed my life", "stop", "start", "you need to"
- Channel patterns: personal development channels, entrepreneur lifestyle channels, fitness/discipline channels
- Structural cues: personal story as evidence, emotional arc, call to change behavior, minimal technical depth
- Metadata category: People & Blogs, Education

**Notes emphasis:** The core message, the key stories used as evidence, the specific behavior changes advocated.

**Guide emphasis:** Specific habit changes, accountability structures, journaling prompts, or decision criteria that operationalize the mindset shift. Avoid translating vague inspiration into equally vague action steps.

**Weighting:** `notes_primary`

**Differs from Conceptual:** Motivational content is primarily emotional and behavioral — it wants you to feel differently and act differently. Conceptual content is primarily intellectual — it wants you to understand something differently.

---

## 6. Conference Talk / Keynote

**Description:** Formally structured argument with a thesis, evidence chain, and call to action. Delivered to a live audience, usually at an industry or academic conference.

**Classification heuristics:**
- Title keywords: "talk", "keynote", "presentation", "at [Conference]", speaker name + conference name
- Channel patterns: TED, TEDx, PyCon, WWDC, AWS re:Invent, Google I/O, academic department channels
- Structural cues: audience applause, slides visible, formal Q&A at end, speaker pacing a stage
- Metadata category: Education, Science & Technology, News & Politics

**Notes emphasis:** The thesis, the evidence chain used to support it, the call to action, and any frameworks the speaker introduces to make the argument actionable.

**Guide emphasis:** Help the listener evaluate the speaker's argument in their own context, and adopt the framework or recommendation if it passes scrutiny.

**Weighting:** `balanced`

**Differs from Conceptual:** Conference talks are structured arguments making a case and requesting action. Conceptual videos explore and examine without necessarily arriving at a prescription.

---

## 7. Course Lecture

**Description:** Part of a formal or informal curriculum series. Builds on prior knowledge, uses worked examples to teach generalizable concepts, assumes sequential viewing.

**Classification heuristics:**
- Title keywords: "Lecture", "Lesson", "Module", "Part X of", "Week X", "Chapter", "Unit", "Episode X — "
- Channel patterns: university channels, MOOC-style channels, numbered series with consistent naming
- Structural cues: references prior episodes, introduces vocabulary formally, works through examples with explanation, ends with summary or preview of next topic
- Metadata category: Education

**Notes emphasis:** Formal definitions, worked examples with the key insight each example demonstrates, prerequisites assumed, and how this lecture fits into the broader curriculum.

**Guide emphasis:** Practice exercises to internalize the concepts, prerequisite gaps to address before this material makes sense, and how to integrate this into cumulative learning.

**Weighting:** `guide_primary`

**Differs from Tutorial:** Tutorial builds toward one specific output. Course Lecture teaches generalizable knowledge applicable across many situations.

---

## 8. Panel Discussion / Roundtable

**Description:** Multiple speakers (usually 3+) with a moderator explore a topic, often representing different positions or expertise areas.

**Classification heuristics:**
- Title keywords: "panel", "roundtable", "debate", "discussion", "conversation with", names of 3+ participants listed
- Channel patterns: conference side events, media organizations, industry association channels
- Structural cues: moderator figure, multiple distinct voices, turns of floor, explicit disagreements or comparisons of position
- Metadata category: News & Politics, Education

**Notes emphasis:** Map each panelist's position on the key questions discussed. Document points of agreement and meaningful disagreement. Capture the most credible or novel argument made for each position.

**Guide emphasis:** A decision framework for how to choose between the positions presented — what criteria would make you side with each perspective in your own context.

**Weighting:** `notes_primary`

**Differs from Interview:** Panel value comes from comparing positions across multiple experts. Interview value comes from deeply extracting one expert's knowledge. Panel notes are comparative; interview notes are extractive.

---

## 9. Coding Livestream / Live Coding

**Description:** Real-time development session, typically unedited or lightly edited. Exploratory by nature — includes false starts, debugging, and on-the-fly decisions.

**Classification heuristics:**
- Title keywords: "live coding", "livestream", "building", "coding session", "live stream", "vod"
- Channel patterns: developer channels with irregular long-form content, Twitch-to-YouTube reposts
- Structural cues: duration over 1 hour, chat visible, casual narration, visible errors and recovery, no polished editing
- Metadata category: Science & Technology, Gaming

**Notes emphasis:** The final working solution path with false starts removed, notable debugging moments that revealed important insights, libraries and tools selected and why, unexpected obstacles encountered.

**Guide emphasis:** The cleaned-up, step-by-step implementation the livestream was attempting to achieve — what the result would look like if it had been a polished tutorial.

**Weighting:** `guide_primary`

**Differs from Tutorial:** Livestreams are raw and unedited with real-time problem-solving. Tutorials are scripted and polished. The guide should do the work of converting the raw session into the clean tutorial it was not.

---

## 10. News Analysis / Commentary

**Description:** Analysis or commentary on current events, recent announcements, industry developments, or breaking news. Time-sensitive by nature.

**Classification heuristics:**
- Title keywords: date references, "breaking", "update", "what happened", "analysis", "explained", "reacts to", "my take on", "response to"
- Channel patterns: tech news channels, political commentary, financial analysis, industry pundit channels
- Structural cues: references very recent events, discusses implications, may include clips from other sources, often has strong opinion
- Metadata category: News & Politics, Science & Technology

**Notes emphasis:** The event or claim being analyzed, evidence cited, the analyst's interpretation, and any plausible alternative interpretations they address or miss.

**Guide emphasis:** How to evaluate or respond to this development — what decision criteria are affected by this news, how to verify the claims independently, what to watch for as the situation evolves.

**Weighting:** `notes_primary`

**Differs from Conceptual:** News Analysis is time-sensitive and tied to specific recent events. Conceptual content is evergreen and deals with durable ideas. News Analysis notes may have short shelf life.

---

## 11. Podcast on YouTube

**Description:** Long-form, often meandering conversation between 2-4 people, typically 1-3+ hours. Covers multiple topics, follows the energy of the conversation rather than a structured agenda.

**Classification heuristics:**
- Title keywords: "[Guest Name] | [Show Name] #NNN", "EP.", "episode", "full episode", "full podcast"
- Channel patterns: podcast brand channels, named show channels, high-profile creator interview channels
- Structural cues: duration over 60 minutes, topic shifts mid-conversation, informal transitions, sponsor reads every 30-45 min, chapters usually present
- Metadata category: People & Blogs, Entertainment

**Notes emphasis:** HEAVY filtering required. Most podcast runtime has low insight density. Focus only on the highest-signal moments — novel frameworks, counterintuitive claims, specific advice the speaker clearly holds as important. Discard social pleasantries, repeated points, tangents, and filler.

**Guide emphasis:** May be minimal. Disclose honestly if the video does not contain enough actionable content for a meaningful guide. A 3-hour podcast may yield only 20 minutes of genuinely useful material — the notes and guide should reflect that, not pad to match runtime.

**Weighting:** `notes_primary`

**Differs from Interview:** Podcast format is much longer, significantly less structured, and ranges across many topics. Interview format has a clear subject and knowledge-extraction agenda. Podcast filtering demands much more judgment about what to include.
