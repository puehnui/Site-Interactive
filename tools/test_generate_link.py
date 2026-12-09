#!/usr/bin/env python3
"""Comprehensive unittest suite for tools/generate_link.py."""

from __future__ import annotations

import base64
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
import zlib
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import generate_link  # noqa: E402

PRACTICE_SESSIONS_DIR = Path(
    r"c:\Users\yeladim\CS Avichai\antigravity\Courses\DS\Discrete-Structures-Study-Skill\Practice_Sessions"
)


def _raw_encode_bytes(raw_envelope: bytes, prefix: str = "v1.") -> str:
    co = zlib.compressobj(9, zlib.DEFLATED, -15)
    compressed = co.compress(raw_envelope) + co.flush()
    b64 = base64.urlsafe_b64encode(compressed).rstrip(b"=").decode("ascii")
    return f"{prefix}{b64}"


class CodecTests(unittest.TestCase):
    def test_encode_pair_wire_format_and_round_trip(self) -> None:
        q_md = "# שאלה 1\nהאם $\\mathbb{N} \\subseteq \\mathbb{R}$?\r\n1. כן\r\n2. לא\r\n"
        s_md = "### פתרון\n**תשובה נכונה: 1**\n"

        payload = generate_link.encode_pair(q_md, s_md)
        self.assertTrue(payload.startswith("v2."))
        for forbidden in ("=", "+", "/", "_", "*", "~", "--"):
            self.assertNotIn(forbidden, payload)
        self.assertFalse(payload.endswith("-"))

        # Verify exact envelope bytes match the spec:
        # P\n<utf8_byte_len_of_questions_md>\n<questions_md_utf8><solutions_md_utf8>
        token = generate_link._unescape_whatsapp_safe(payload[3:])
        padded = token + ("=" * ((-len(token)) % 4))
        compressed = base64.urlsafe_b64decode(padded)
        envelope = zlib.decompress(compressed, -15)

        q_bytes = q_md.encode("utf-8")
        s_bytes = s_md.encode("utf-8")
        expected_envelope = f"P\n{len(q_bytes)}\n".encode("utf-8") + q_bytes + s_bytes
        self.assertEqual(envelope, expected_envelope)

        decoded = generate_link.decode_payload(payload)
        self.assertEqual(decoded.kind, "pair")
        self.assertEqual(decoded.questions_md, q_md)
        self.assertEqual(decoded.solutions_md, s_md)

    def test_encode_single_wire_format_and_round_trip(self) -> None:
        combined_md = "# Combined Quiz\n\n### Question 1\nProve $2^n > n$.\n"
        payload = generate_link.encode_single(combined_md)
        self.assertTrue(payload.startswith("v2."))
        for forbidden in ("=", "+", "/", "_", "*", "~", "--"):
            self.assertNotIn(forbidden, payload)

        token = generate_link._unescape_whatsapp_safe(payload[3:])
        padded = token + ("=" * ((-len(token)) % 4))
        envelope = zlib.decompress(base64.urlsafe_b64decode(padded), -15)
        self.assertEqual(envelope, b"S\n" + combined_md.encode("utf-8"))

        decoded = generate_link.decode_payload(payload)
        self.assertEqual(decoded.kind, "single")
        self.assertEqual(decoded.questions_md, combined_md)
        self.assertEqual(decoded.solutions_md, "")

    def test_decode_payload_accepts_all_formats(self) -> None:
        q_md = "Q: שלום"
        s_md = "S: פתרון"
        payload = generate_link.encode_pair(q_md, s_md)
        bare_v1 = generate_link._unescape_whatsapp_safe(payload[3:])

        variants = [
            payload,
            f"#{payload}",
            f"https://example.github.io/quiz/#{payload}",
            f"v1.{bare_v1}",
            f"#v1.{bare_v1}",
            bare_v1,
            f"?d={bare_v1}",
            f"https://example.github.io/quiz/#v1.{bare_v1}",
            f"https://example.github.io/quiz/?d={bare_v1}",
        ]
        for variant in variants:
            with self.subTest(variant=variant):
                decoded = generate_link.decode_payload(variant)
                self.assertEqual(decoded.kind, "pair")
                self.assertEqual(decoded.questions_md, q_md)
                self.assertEqual(decoded.solutions_md, s_md)

    def test_decode_payload_error_handling(self) -> None:
        bad_inputs = [
            "",
            "   ",
            "#",
            "#v3.abc123",
            "v9.abc123",
            "v2.",
            "v2.abc_def",
            "v2.abc-c",
            "v2.abc-",
            "v1.",
            "v1.not*valid*b64!",
            "v1.a",  # invalid base64 length mod 4 == 1
            "v1.AAAA",  # valid b64, invalid raw deflate bytes
            "https://example.com/quiz/",  # missing hash and ?d=
            "?foo=bar",
            _raw_encode_bytes(b"X\nhello"),  # invalid envelope header
            _raw_encode_bytes(b"P\nno_second_newline"),
            _raw_encode_bytes(b"P\nabc\nhello"),  # non-numeric byte len
            _raw_encode_bytes(b"P\n999\nshort"),  # truncated pair bytes
            _raw_encode_bytes(b"S\n\xff\xfe\xfd"),  # invalid UTF-8
            _raw_encode_bytes(b"P\n2\n\xff\xfeok"),  # invalid UTF-8 in pair
        ]
        for bad in bad_inputs:
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    generate_link.decode_payload(bad)

        # Truncated deflate stream should also raise ValueError
        valid = generate_link.encode_single("hello world " * 20)
        truncated = valid[:-6]
        with self.assertRaises(ValueError):
            generate_link.decode_payload(truncated)


class UrlAndConfigTests(unittest.TestCase):
    def test_build_url_normalization(self) -> None:
        payload = "v1.abc_123-XYZ"
        self.assertEqual(
            generate_link.build_url("https://user.github.io/repo/", payload),
            "https://user.github.io/repo/#v1.abc_123-XYZ",
        )
        self.assertEqual(
            generate_link.build_url("https://user.github.io/repo", f"#{payload}"),
            "https://user.github.io/repo/#v1.abc_123-XYZ",
        )
        self.assertEqual(
            generate_link.build_url("https://user.github.io/repo/index.html#old", payload),
            "https://user.github.io/repo/index.html#v1.abc_123-XYZ",
        )
        with self.assertRaises(ValueError):
            generate_link.build_url("", payload)

    def test_resolve_base_url_priority(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            cfg = Path(tmp) / "config.json"
            cfg.write_text(
                json.dumps({"default_base_url": "https://cfg.example.com/"}),
                encoding="utf-8",
            )

            with mock.patch.dict(os.environ, {}, clear=True):
                self.assertEqual(
                    generate_link.resolve_base_url(None, config_path=cfg),
                    "https://cfg.example.com/",
                )
                self.assertEqual(
                    generate_link.resolve_base_url("https://cli.example.com/", config_path=cfg),
                    "https://cli.example.com/",
                )

            with mock.patch.dict(
                os.environ, {"QUIZ_SITE_URL": "https://env.example.com/"}, clear=False
            ):
                self.assertEqual(
                    generate_link.resolve_base_url(None, config_path=cfg),
                    "https://env.example.com/",
                )
                self.assertEqual(
                    generate_link.resolve_base_url("https://cli.example.com/", config_path=cfg),
                    "https://cli.example.com/",
                )


class DiscoveryAndCliTests(unittest.TestCase):
    def test_find_session_files_variants(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)

            # Standard Questions.md + Solutions.md
            d1 = root / "std_pair"
            d1.mkdir()
            (d1 / "Questions.md").write_text("# Q1", encoding="utf-8")
            (d1 / "Solutions.md").write_text("# S1", encoding="utf-8")
            self.assertEqual(
                generate_link.find_session_files(d1),
                ("pair", d1 / "Questions.md", d1 / "Solutions.md"),
            )

            # Prefixed *_Questions.md + *_Solutions.md
            d2 = root / "prefixed_pair"
            d2.mkdir()
            (d2 / "HW1_Questions.md").write_text("# Q2", encoding="utf-8")
            (d2 / "HW1_Solutions.md").write_text("# S2", encoding="utf-8")
            self.assertEqual(
                generate_link.find_session_files(d2),
                ("pair", d2 / "HW1_Questions.md", d2 / "HW1_Solutions.md"),
            )

            # Single combined .md file directly
            f_single = root / "Combined.md"
            f_single.write_text("# Combined", encoding="utf-8")
            self.assertEqual(
                generate_link.find_session_files(f_single),
                ("single", f_single, None),
            )

            # Folder containing a single combined .md file
            d3 = root / "single_dir"
            d3.mkdir()
            (d3 / "Exam_Combined.md").write_text("# Exam", encoding="utf-8")
            self.assertEqual(
                generate_link.find_session_files(d3),
                ("single", d3 / "Exam_Combined.md", None),
            )

            # Missing Solutions.md
            d4 = root / "incomplete"
            d4.mkdir()
            (d4 / "Questions.md").write_text("# Incomplete", encoding="utf-8")
            with self.assertRaises(FileNotFoundError):
                generate_link.find_session_files(d4)

    def test_cli_single_pair_quiet_verify_copy_open(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            q_file = root / "Questions.md"
            s_file = root / "Solutions.md"
            q_content = "# Test Quiz\n\n### Question 1\nWhat is $1+1$?\n1. 1\n2. 2\n3. 3\n"
            s_content = "### Question 1\n**Correct: 2**\n"
            q_file.write_text(q_content, encoding="utf-8", newline="\n")
            s_file.write_text(s_content, encoding="utf-8", newline="\n")

            stdout_buf = io.StringIO()
            with (
                mock.patch("generate_link.copy_to_clipboard") as mock_copy,
                mock.patch("generate_link.webbrowser.open") as mock_open,
                redirect_stdout(stdout_buf),
            ):
                rc = generate_link.main(
                    [
                        "-q",
                        str(q_file),
                        "-s",
                        str(s_file),
                        "--base-url",
                        "https://demo.github.io/quiz/",
                        "--verify",
                        "--copy",
                        "--open",
                        "--quiet",
                    ]
                )

            self.assertEqual(rc, 0)
            out_url = stdout_buf.getvalue().strip()
            self.assertTrue(out_url.startswith("https://demo.github.io/quiz/#v2."))
            mock_copy.assert_called_once_with(out_url)
            mock_open.assert_called_once_with(out_url)

            decoded = generate_link.decode_payload(out_url)
            self.assertEqual(decoded.kind, "pair")
            self.assertEqual(decoded.questions_md, q_content)
            self.assertEqual(decoded.solutions_md, s_content)

    def test_copy_to_clipboard_platforms(self) -> None:
        with (
            mock.patch("generate_link.platform.system", return_value="Windows"),
            mock.patch("generate_link.subprocess.run") as mock_run,
        ):
            generate_link.copy_to_clipboard("https://example.com/#v1.abc")
            mock_run.assert_called_once_with(
                ["clip.exe"],
                input="https://example.com/#v1.abc".encode("utf-16-le"),
                check=True,
            )

        with (
            mock.patch("generate_link.platform.system", return_value="Darwin"),
            mock.patch("generate_link.subprocess.run") as mock_run,
        ):
            generate_link.copy_to_clipboard("https://example.com/#v1.abc")
            mock_run.assert_called_once_with(
                ["pbcopy"],
                input=b"https://example.com/#v1.abc",
                check=True,
            )

        with (
            mock.patch("generate_link.platform.system", return_value="Linux"),
            mock.patch(
                "generate_link.subprocess.run",
                side_effect=[FileNotFoundError("no xclip"), mock.DEFAULT],
            ) as mock_run,
        ):
            generate_link.copy_to_clipboard("https://example.com/#v1.abc")
            self.assertEqual(mock_run.call_count, 2)
            self.assertEqual(
                mock_run.call_args_list[1].args[0],
                ["xsel", "--clipboard", "--input"],
            )

    def test_cli_batch_temp_dir(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sessions = root / "sessions"
            sessions.mkdir()

            s1 = sessions / "01_Hebrew_Quiz"
            s1.mkdir()
            (s1 / "Questions.md").write_text(
                "# בוחן תרגול <script>alert(1)</script>\n\n### שאלה 1\nשלום\n",
                encoding="utf-8",
            )
            (s1 / "Solutions.md").write_text("### שאלה 1\nפתרון\n", encoding="utf-8")

            s2 = sessions / "02_English_Single"
            s2.mkdir()
            (s2 / "Combined.md").write_text(
                "# Graph Theory\n\n### Question 1\nQ1\n\n### Question 2\nQ2\n",
                encoding="utf-8",
            )

            empty = sessions / "03_Empty_Folder"
            empty.mkdir()

            html_out = root / "out" / "links.html"
            md_out = root / "out" / "links.md"

            stdout_buf = io.StringIO()
            stderr_buf = io.StringIO()
            with redirect_stdout(stdout_buf), redirect_stderr(stderr_buf):
                rc = generate_link.main(
                    [
                        "--batch",
                        str(sessions),
                        "--html-out",
                        str(html_out),
                        "--md-out",
                        str(md_out),
                        "--base-url",
                        "https://example.github.io/site/",
                        "--verify",
                    ]
                )

            self.assertEqual(rc, 0)
            table = stdout_buf.getvalue()
            self.assertIn("01_Hebrew_Quiz", table)
            self.assertIn("02_English_Single", table)
            self.assertIn("Total (2 sessions)", table)
            self.assertIn("03_Empty_Folder", stderr_buf.getvalue())

            html_text = html_out.read_text(encoding="utf-8")
            self.assertIn('dir="rtl"', html_text)
            self.assertIn('dir="ltr"', html_text)
            self.assertNotIn("<script>alert(1)</script>", html_text)
            self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", html_text)
            self.assertIn("https://example.github.io/site/#v2.", html_text)

            md_text = md_out.read_text(encoding="utf-8")
            self.assertIn("`01_Hebrew_Quiz`", md_text)
            self.assertIn("`02_English_Single`", md_text)
            self.assertIn("[Open Quiz](https://example.github.io/site/#v2.", md_text)


@unittest.skipUnless(
    PRACTICE_SESSIONS_DIR.is_dir(),
    f"Real Practice_Sessions directory not found: {PRACTICE_SESSIONS_DIR}",
)
class RealPracticeSessionsTests(unittest.TestCase):
    def test_all_8_real_sessions_round_trip_and_batch(self) -> None:
        subdirs = sorted(
            (p for p in PRACTICE_SESSIONS_DIR.iterdir() if p.is_dir()),
            key=lambda p: p.name.lower(),
        )
        self.assertEqual(len(subdirs), 8, f"Expected 8 session folders, found {len(subdirs)}")

        for folder in subdirs:
            with self.subTest(folder=folder.name):
                kind, q_path, s_path = generate_link.find_session_files(folder)
                self.assertEqual(kind, "pair")
                assert s_path is not None

                q_md = q_path.read_bytes().decode("utf-8")
                s_md = s_path.read_bytes().decode("utf-8")
                payload = generate_link.encode_pair(q_md, s_md)
                self.assertTrue(payload.startswith("v2."))
                for forbidden in ("_", "*", "~", "--", "=", "+", "/"):
                    self.assertNotIn(forbidden, payload)
                decoded = generate_link.decode_payload(payload)

                self.assertEqual(decoded.kind, "pair")
                self.assertEqual(decoded.questions_md.encode("utf-8"), q_path.read_bytes())
                self.assertEqual(decoded.solutions_md.encode("utf-8"), s_path.read_bytes())

        with tempfile.TemporaryDirectory() as tmp:
            html_out = Path(tmp) / "links.html"
            md_out = Path(tmp) / "links.md"
            summaries = generate_link.run_batch(
                sessions_dir=PRACTICE_SESSIONS_DIR,
                base_url="https://example.github.io/Interactive-Quiz-Site/",
                html_out=html_out,
                md_out=md_out,
                verify=True,
            )
            self.assertEqual(len(summaries), 8)
            for summary in summaries:
                self.assertGreater(summary.question_count, 0)
                self.assertGreater(summary.raw_bytes, 0)
                self.assertGreater(summary.compressed_chars, 0)
                self.assertLess(summary.ratio, 1.0)
                self.assertEqual(summary.direction, "rtl")
            self.assertTrue(html_out.is_file())
            self.assertTrue(md_out.is_file())


if __name__ == "__main__":
    unittest.main()
