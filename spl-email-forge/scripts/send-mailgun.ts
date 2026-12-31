// spl-email-forge: Bun twin of send_mailgun.py : run with: bun send-mailgun.ts <to> <subject> [--yes]
// Add --yes only after the user said yes to this exact email.
const env = process.env;
const args = Bun.argv.slice(2);
const yes = args.includes("--yes");
const [to, subject] = args.filter((a) => a !== "--yes");

function stop(message: string, code: number): never {
  console.error(message);
  process.exit(code);
}

if (!to || !subject || args.filter((a) => a !== "--yes").length !== 2 || to.startsWith("-")) stop("usage: bun send-mailgun.ts <to> <subject> [--yes]", 2);
if (/[\r\n]/.test(to + subject)) stop("A recipient or subject cannot hold a line break", 2);
const missing = ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "MAILGUN_FROM", "MAILGUN_API_BASE"].filter((n) => !env[n]);
if (missing.length) stop("Not sent. Set these environment variables first: " + missing.join(", "), 2);

const checked = Bun.spawnSync(["python3", `${import.meta.dir}/validate.py`, "email.html", "email.txt"]);
if (checked.exitCode !== 0) {
  console.error("Stopped. The email failed the check:\n" + checked.stdout.toString() + checked.stderr.toString());
  process.exit(1);
}

const form = new FormData();
form.set("from", env.MAILGUN_FROM!);
form.set("to", to);
form.set("subject", subject);
form.set("html", await Bun.file("email.html").text());
form.set("text", await Bun.file("email.txt").text());
form.set("o:tracking", "no"); // one-to-one business mail: keep it clean
if (env.MAILGUN_REPLY_TO) form.set("h:Reply-To", env.MAILGUN_REPLY_TO);

console.log(`From:    ${env.MAILGUN_FROM}\nTo:      ${to}\nSubject: ${subject}`);
if (!yes) {
  if (!process.stdin.isTTY) stop("Not sent. Ask the user, then run this again with --yes.", 3);
  if (prompt("Send this email? Type yes:")?.trim().toLowerCase() !== "yes") stop("Not sent.", 3);
}

const res = await fetch(`${env.MAILGUN_API_BASE!.replace(/\/+$/, "")}/v3/${env.MAILGUN_DOMAIN}/messages`, {
  method: "POST",
  headers: { Authorization: "Basic " + btoa(`api:${env.MAILGUN_API_KEY}`) },
  body: form,
});
console.log(res.status, await res.text());
if (!res.ok) process.exit(1);
