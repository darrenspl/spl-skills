# Email rendering rules (2026 condensed)

Why the skeleton looks the way it does, and what to honor when writing the body.

## The environment you are writing for

- Gmail strips `<head>` and often the entire `<style>` block. It drops the whole
  block on any CSS error or when CSS exceeds 8,192 characters. External CSS and
  JavaScript are always removed. Only inline `style=""` is reliable.
- Gmail clips messages over ~102 KB of source behind "View entire message".
  Images do not count toward the limit. Target under 80 KB.
- Outlook desktop 2016 to 2021 renders with the Microsoft Word engine (HTML 4 /
  CSS 2 subset). It ignores max-width, margin:auto, flexbox, grid, and
  border-radius. The installed base stays significant through 2028 to 2029, so
  keep the MSO conditional patterns.
- Modern CSS is unreliable: flex partial, grid partial to absent, gap ~64%.
  Tables are the only reliable multi-column layout.
- Dark mode inverts colors and cannot be disabled by the sender. The
  color-scheme meta tags reduce unwanted full inversion; design so the email
  reads in both modes.
- Images are blocked by default in many clients. Alt text is mandatory, and the
  email must read without images.

## Writing the body (inside {{content}})

- 600px single column. Nested `role="presentation"` tables for any structure.
- Every element carries its own inline styles. Repeat font-family on each
  block; do not rely on inheritance.
- Paragraphs: `<p style="margin:0 0 16px;">`. Headings: sized spans or h-tags
  with explicit inline font-size, margin, and color.
- Links: inline color and text-decoration. Buttons: use `button.html`.
- Images: absolute `https://` src (these scripts attach no files, so no `cid:`),
  non-empty alt, explicit width and height attributes.
- No `<script>`, no `<link>`, no `@import`, no web fonts as load-bearing
  (system stack: Arial, Helvetica, sans-serif).
- Contrast: every colored band gets a solid `background-color`. A gradient may only sit
  on top of a solid, because Outlook drops gradients and white text then vanishes. Text
  and background need 4.5:1 (3:1 for large text). The validator checks this.
- Preheader: one sentence that complements the subject; it shows in the inbox
  preview line.

## The plain-text part (email.txt)

- Mirrors the message in readable prose. URLs spelled out in full.
- No markdown syntax, no HTML. Blank lines between paragraphs.
- Both parts always ship together (multipart/alternative).
