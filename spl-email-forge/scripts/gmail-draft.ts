// spl-email-forge: Bun twin of gmail_draft.py : run with: bun gmail-draft.ts <to> <subject>
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");

// Mail headers are ASCII only: encode any other subject in short UTF-8 pieces.
function encodeSubject(s: string) {
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const chars = [...s], words: string[] = [];
  for (let i = 0; i < chars.length; i += 10) {
    words.push(`=?UTF-8?B?${Buffer.from(chars.slice(i, i + 10).join(""), "utf8").toString("base64")}?=`);
  }
  return words.join("\r\n ");
}

function buildMime(opts: {to:string; subject:string; text:string; html:string}) {
  const b = "forge_" + crypto.randomUUID();
  return [
    `To: ${opts.to}`,
    `Subject: ${encodeSubject(opts.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${b}"`,
    "",
    `--${b}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64(opts.text),
    "",
    `--${b}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64(opts.html),
    "",
    `--${b}--`,
    "",
  ].join("\r\n");
}

function base64url(s: string) {
  return Buffer.from(s, "utf8").toString("base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

if (!Bun.argv[2] || !Bun.argv[3] || /[\r\n]/.test(Bun.argv[2] + Bun.argv[3])) {
  console.error("usage: bun gmail-draft.ts <to> <subject>   (no line breaks in either)");
  process.exit(2);
}
if (!process.env.GMAIL_OAUTH_TOKEN) {
  console.error("GMAIL_OAUTH_TOKEN not set");
  process.exit(2);
}

const checked = Bun.spawnSync(["python3", `${import.meta.dir}/validate.py`, "email.html", "email.txt"]);
if (checked.exitCode !== 0) {
  console.error("Stopped. The email failed the check:\n" + checked.stdout.toString() + checked.stderr.toString());
  process.exit(1);
}

const raw = base64url(buildMime({
  to: Bun.argv[2],
  subject: Bun.argv[3],
  text: await Bun.file("email.txt").text(),
  html: await Bun.file("email.html").text(),
}));

const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/drafts", {
  method: "POST",
  headers: { Authorization: `Bearer ${process.env.GMAIL_OAUTH_TOKEN}`,
             "Content-Type": "application/json" },
  body: JSON.stringify({ message: { raw } }),
});
console.log(res.status, await res.text());
if (!res.ok) process.exit(1);
