#!/usr/bin/env python3
"""Self-check. Sends nothing: the network call is replaced. Run: python3 test_email_forge.py"""
import contextlib
import email
import email.policy
import io
import os
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

import gmail_draft
import send_mailgun
import validate

REFS = pathlib.Path(__file__).resolve().parent.parent / "references"
ENV = {"MAILGUN_API_KEY": "stub", "MAILGUN_DOMAIN": "mail.example.com",
       "MAILGUN_FROM": "My App <hello@mail.example.com>",
       "MAILGUN_API_BASE": "https://api.example.com"}


class Forge(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.html = pathlib.Path(tmp.name, "email.html")
        self.text = pathlib.Path(tmp.name, "email.txt")
        self.text.write_text("Hello")
        self.fill((REFS / "button.html").read_text())

    def fill(self, content):
        page = (REFS / "skeleton.html").read_text().replace("{{content}}", content)
        for name in ("subject", "preheader", "label"):
            page = page.replace("{{%s}}" % name, "Hi")
        self.html.write_text(page.replace("{{url}}", "https://example.com"))

    def run_script(self, script, *extra, env=ENV, subject="Hi", typed=None):
        argv = ["x", "--to", "a@example.com", "--subject", subject,
                "--html", str(self.html), "--text", str(self.text), *extra]
        out = io.StringIO()
        reply = mock.MagicMock(status=200)
        reply.__enter__.return_value = reply
        reply.read.return_value = b'{"id": "1"}'
        with mock.patch.dict(os.environ, env, clear=True), mock.patch.object(sys, "argv", argv), \
                mock.patch.object(sys, "stdin", mock.Mock(isatty=lambda: typed is not None)), \
                mock.patch("builtins.input", return_value=typed), \
                mock.patch("urllib.request.urlopen", return_value=reply) as net, \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            code = script.main()
        return code, out.getvalue(), net

    def test_no_yes_no_send(self):
        for typed in (None, "", "no"):
            code, out, net = self.run_script(send_mailgun, typed=typed)
            self.assertEqual(code, 3)
            self.assertIn("a@example.com", out)
            self.assertIn("Subject: Hi", out)
            net.assert_not_called()

    def test_yes_sends_once_to_the_named_address(self):
        for extra, typed in ((["--yes"], None), ([], "yes")):
            code, _, net = self.run_script(send_mailgun, *extra, typed=typed)
            self.assertEqual(code, 0)
            net.assert_called_once()
            request = net.call_args.args[0]
            self.assertEqual(request.full_url, "https://api.example.com/v3/mail.example.com/messages")
            self.assertIn(b'name="to"\r\n\r\na@example.com\r\n', request.data)
            self.assertNotIn(b'name="cc"', request.data)

    def test_each_missing_setting_stops(self):
        for name in ENV:
            env = {k: v for k, v in ENV.items() if k != name}
            code, out, net = self.run_script(send_mailgun, "--yes", env=env)
            self.assertEqual(code, 2)
            self.assertIn(name, out)
            net.assert_not_called()

    def test_dry_run_never_sends(self):
        code, _, net = self.run_script(send_mailgun, "--dry-run", "--yes")
        self.assertEqual(code, 0)
        net.assert_not_called()

    def test_line_break_cannot_add_a_recipient(self):
        for script in (send_mailgun, gmail_draft):
            code, _, net = self.run_script(script, subject="Hi\nBcc: b@example.com",
                                           env={**ENV, "GMAIL_OAUTH_TOKEN": "stub"})
            self.assertEqual(code, 2)
            net.assert_not_called()

    def test_draft_goes_to_drafts_only(self):
        code, _, net = self.run_script(gmail_draft, env={"GMAIL_OAUTH_TOKEN": "stub"})
        self.assertEqual(code, 0)
        self.assertTrue(net.call_args.args[0].full_url.endswith("/drafts"))
        self.assertEqual(self.run_script(gmail_draft, env={})[0], 2)

    def test_failed_check_stops_both(self):
        for bad in ("{{name}}", '<img src="cid:a" alt="a">'):
            self.fill(bad)
            for script in (send_mailgun, gmail_draft):
                extra = ["--yes"] if script is send_mailgun else []
                code, _, net = self.run_script(script, *extra, env={**ENV, "GMAIL_OAUTH_TOKEN": "stub"})
                self.assertEqual(code, 1)
                net.assert_not_called()

    def test_accented_subject_survives(self):
        mime = gmail_draft.build_mime("a@example.com", "Café réunion " * 8, "t é", "<p>h</p>")
        self.assertTrue(mime.isascii())
        parsed = email.message_from_string(mime, policy=email.policy.default)
        self.assertEqual(parsed.get_body(("plain",)).get_content().strip(), "t é")
        self.assertEqual(parsed["subject"].strip(), ("Café réunion " * 8).strip())

    def test_validator(self):
        def fails(content):
            self.fill(content)
            return validate.check(str(self.html), str(self.text))[0]

        self.assertEqual(fails((REFS / "button.html").read_text()), [])
        white = "color:#ffffff"
        self.assertEqual(fails(f'<p style="background:#111;{white}">a<br>b</p><p style="color:#222">c</p>'), [])
        self.assertEqual(fails(f'<p style="background:navy linear-gradient(red,blue);{white}">a</p>'), [])
        self.assertTrue(fails(f'<p style="background:linear-gradient(red,blue);{white}">a</p>'))
        self.assertTrue(fails(f'<p style="{white}">a</p>'))
        self.assertTrue(fails('<div style="display:flex">a</div>'))
        self.assertTrue(fails('<img src="http://example.com/a.png" alt="a">'))


if __name__ == "__main__":
    unittest.main()
