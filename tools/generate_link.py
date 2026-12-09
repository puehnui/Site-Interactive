#!/usr/bin/env python3
"""Generate compressed WhatsApp-safe #v2.<token> quiz URLs compatible with src/lib/codec.ts.

Uses Python 3 standard library only (zero third-party dependencies).
"""

from __future__ import annotations

import argparse
import base64
import html
import json
import os
import platform
import re
import subprocess
import sys
import urllib.parse
import webbrowser
import zlib
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Sequence

PAYLOAD_PREFIX = "v2."
DEFAULT_CONFIG_PATH = Path(__file__).resolve().parent / "config.json"

_B64URL_RE = re.compile(r"^[A-Za-z0-9_-]+={0,2}$")
_WHATSAPP_SAFE_RE = re.compile(r"^[A-Za-z0-9-]+$")
_QUESTION_HEADING_RE = re.compile(
    r"^###\s+(?:שאלה|Question|Q)\s*\d+", re.MULTILINE
)
_H1_RE = re.compile(r"^#\s+(.+)$", re.MULTILINE)
_RTL_LETTER_RE = re.compile(r"[\u0590-\u05FF\u0600-\u06FF]")
_LATIN_LETTER_RE = re.compile(r"[A-Za-z]")


@dataclass(frozen=True)
class DecodedPayload:
    """Decoded quiz bundle matching the TypeScript QuizBundle contract."""

    kind: Literal["pair", "single"]
    questions_md: str
    solutions_md: str = ""


@dataclass(frozen=True)
class SessionSummary:
    """Metadata and link metrics for a quiz session."""

    session_name: str
    title: str
    kind: Literal["pair", "single"]
    direction: Literal["rtl", "ltr"]
    question_count: int
    raw_bytes: int
    compressed_chars: int
    ratio: float
    payload: str
    url: str


def _deflate_raw(data: bytes) -> bytes:
    """Compress bytes using RFC 1951 raw deflate at level 9."""
    co = zlib.compressobj(9, zlib.DEFLATED, -15)
    return co.compress(data) + co.flush()


def _inflate_raw(compressed: bytes) -> bytes:
    """Decompress RFC 1951 raw deflate stream with strict end-of-stream checks."""
    try:
        decompressor = zlib.decompressobj(-15)
        out = decompressor.decompress(compressed) + decompressor.flush()
    except zlib.error as exc:
        raise ValueError(f"Failed to decompress raw deflate payload: {exc}") from exc

    if not decompressor.eof:
        raise ValueError("Truncated deflate stream in payload.")
    if decompressor.unused_data:
        raise ValueError("Unexpected trailing bytes after deflate stream.")
    return out


def _b64url_encode(raw: bytes) -> str:
    """Encode bytes as unpadded base64url ASCII string."""
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _escape_whatsapp_safe(b64url: str) -> str:
    """Escape '-' and '_' so links never contain '_', '__', '*', '**', or '~'."""
    return b64url.replace("-", "-a").replace("_", "-b")


def _unescape_whatsapp_safe(token: str) -> str:
    """Decode a v2 WhatsApp-safe token back into unpadded base64url."""
    if not token or not _WHATSAPP_SAFE_RE.fullmatch(token):
        raise ValueError("Payload contains invalid characters for v2 WhatsApp-safe encoding.")
    out: list[str] = []
    i = 0
    n = len(token)
    while i < n:
        ch = token[i]
        if ch != "-":
            out.append(ch)
            i += 1
            continue
        if i + 1 >= n:
            raise ValueError(f"Truncated v2 escape sequence at position {i}.")
        nxt = token[i + 1]
        if nxt == "a":
            out.append("-")
        elif nxt == "b":
            out.append("_")
        else:
            raise ValueError(f"Invalid v2 escape sequence '-{nxt}' at position {i}.")
        i += 2
    return "".join(out)


def _b64url_decode(token: str) -> bytes:
    """Decode strict base64url string (with or without '=' padding)."""
    if not token or not _B64URL_RE.fullmatch(token):
        raise ValueError("Payload contains invalid base64url characters.")
    unpadded = token.rstrip("=")
    if len(unpadded) % 4 == 1:
        raise ValueError("Payload has invalid base64url length.")
    padded = unpadded + ("=" * ((-len(unpadded)) % 4))
    try:
        return base64.urlsafe_b64decode(padded.encode("ascii"))
    except Exception as exc:  # pragma: no cover - defensive
        raise ValueError(f"Invalid base64url payload: {exc}") from exc


def _build_pair_envelope(questions_md: str, solutions_md: str) -> bytes:
    q_bytes = questions_md.encode("utf-8")
    s_bytes = solutions_md.encode("utf-8")
    header = f"P\n{len(q_bytes)}\n".encode("utf-8")
    return header + q_bytes + s_bytes


def _build_single_envelope(combined_md: str) -> bytes:
    return b"S\n" + combined_md.encode("utf-8")


def encode_pair(questions_md: str, solutions_md: str) -> str:
    """Encode a Questions.md + Solutions.md pair into WhatsApp-safe 'v2.<token>'."""
    envelope = _build_pair_envelope(questions_md, solutions_md)
    compressed = _deflate_raw(envelope)
    return f"{PAYLOAD_PREFIX}{_escape_whatsapp_safe(_b64url_encode(compressed))}"


def encode_single(combined_md: str) -> str:
    """Encode a single combined Markdown quiz into WhatsApp-safe 'v2.<token>'."""
    envelope = _build_single_envelope(combined_md)
    compressed = _deflate_raw(envelope)
    return f"{PAYLOAD_PREFIX}{_escape_whatsapp_safe(_b64url_encode(compressed))}"


def _extract_b64_token(hash_or_payload: str) -> str:
    """Extract standard base64url from URL, #v2.<tok>, #v1.<b64>, ?d=<b64>, or bare <b64>."""
    raw = hash_or_payload.strip()
    if not raw:
        raise ValueError("Payload string is empty.")

    candidate = raw
    if "://" in raw or raw.startswith(("http:", "https:", "file:")):
        parsed = urllib.parse.urlsplit(raw)
        if parsed.fragment:
            candidate = parsed.fragment
        elif parsed.query:
            qs = urllib.parse.parse_qs(parsed.query)
            if "d" in qs and qs["d"]:
                candidate = qs["d"][0]
            else:
                raise ValueError("URL contains neither a hash fragment nor '?d=' query parameter.")
        else:
            raise ValueError("URL contains no quiz payload fragment.")
    elif "#" in raw:
        _, frag = raw.split("#", 1)
        candidate = frag
    elif raw.startswith("?"):
        qs = urllib.parse.parse_qs(raw[1:])
        if "d" in qs and qs["d"]:
            candidate = qs["d"][0]
        else:
            raise ValueError("Query string does not contain '?d=' parameter.")

    candidate = candidate.strip()
    if candidate.startswith("d="):
        candidate = candidate[2:]
    if candidate.startswith("#"):
        candidate = candidate[1:]

    if not candidate:
        raise ValueError("Quiz payload fragment is empty.")

    version_match = re.match(r"^(v\d+)\.(.*)$", candidate)
    if version_match:
        version_prefix, body = version_match.groups()
        if version_prefix == "v2":
            if not body:
                raise ValueError("Payload body after 'v2.' is empty.")
            return _unescape_whatsapp_safe(body)
        if version_prefix == "v1":
            if not body:
                raise ValueError("Payload body after 'v1.' is empty.")
            return body
        raise ValueError(
            f"Unsupported payload version '{version_prefix}' (expected 'v2' or 'v1')."
        )

    return candidate


def decode_payload(hash_or_payload: str) -> DecodedPayload:
    """Decode a '#v1.<b64>', 'v1.<b64>', '?d=<b64>', bare '<b64>', or full URL."""
    token = _extract_b64_token(hash_or_payload)
    compressed = _b64url_decode(token)
    data = _inflate_raw(compressed)

    if data.startswith(b"P\n"):
        newline_idx = data.find(b"\n", 2)
        if newline_idx == -1:
            raise ValueError("Malformed pair envelope: missing length terminator.")
        len_raw = data[2:newline_idx]
        try:
            len_str = len_raw.decode("ascii")
        except UnicodeDecodeError as exc:
            raise ValueError("Malformed pair envelope: non-ASCII byte length.") from exc
        if not len_str.isdigit():
            raise ValueError(f"Malformed pair envelope: invalid byte length '{len_str}'.")

        q_len = int(len_str)
        rest = data[newline_idx + 1 :]
        if len(rest) < q_len:
            raise ValueError(
                f"Truncated pair envelope: declared {q_len} bytes for questions, found {len(rest)}."
            )

        q_bytes = rest[:q_len]
        s_bytes = rest[q_len:]
        try:
            questions_md = q_bytes.decode("utf-8")
            solutions_md = s_bytes.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise ValueError(f"Invalid UTF-8 in pair payload: {exc}") from exc

        return DecodedPayload(
            kind="pair",
            questions_md=questions_md,
            solutions_md=solutions_md,
        )

    if data.startswith(b"S\n"):
        try:
            combined_md = data[2:].decode("utf-8")
        except UnicodeDecodeError as exc:
            raise ValueError(f"Invalid UTF-8 in single payload: {exc}") from exc

        return DecodedPayload(
            kind="single",
            questions_md=combined_md,
            solutions_md="",
        )

    raise ValueError("Invalid payload envelope: expected 'P\\n' or 'S\\n' header.")


def build_url(base_url: str, payload: str) -> str:
    """Combine a base site URL with a 'v1.<b64>' (or '#v1.<b64>') payload."""
    base = base_url.strip()
    if not base:
        raise ValueError("Base URL cannot be empty.")

    base = base.split("#", 1)[0]
    parsed = urllib.parse.urlsplit(base)
    last_segment = parsed.path.rsplit("/", 1)[-1]
    if not base.endswith("/") and "." not in last_segment:
        base = f"{base}/"

    clean_payload = payload.strip().lstrip("#")
    if not clean_payload:
        raise ValueError("Payload cannot be empty.")
    return f"{base}#{clean_payload}"


def resolve_base_url(
    cli_base_url: str | None = None,
    config_path: Path | None = None,
) -> str:
    """Resolve base URL with priority: --base-url > QUIZ_SITE_URL > config.json."""
    if cli_base_url is not None and cli_base_url.strip():
        return cli_base_url.strip()

    env_url = os.environ.get("QUIZ_SITE_URL", "").strip()
    if env_url:
        return env_url

    cfg_file = config_path if config_path is not None else DEFAULT_CONFIG_PATH
    if cfg_file.is_file():
        data = json.loads(cfg_file.read_bytes().decode("utf-8"))
        default_url = str(data.get("default_base_url", "")).strip()
        if default_url:
            return default_url

    raise ValueError(
        "No base URL configured. Pass --base-url, set QUIZ_SITE_URL, "
        f"or set 'default_base_url' in {cfg_file}."
    )


def find_session_files(target: Path) -> tuple[Literal["pair", "single"], Path, Path | None]:
    """Locate either a (Questions.md, Solutions.md) pair or a single combined .md file."""
    if not target.exists():
        raise FileNotFoundError(f"Path does not exist: {target}")

    if target.is_file():
        return ("single", target, None)

    if not target.is_dir():
        raise ValueError(f"Path is neither a file nor a directory: {target}")

    md_files = sorted(p for p in target.iterdir() if p.is_file() and p.suffix.lower() == ".md")
    by_lower = {p.name.lower(): p for p in md_files}

    q_file: Path | None = by_lower.get("questions.md")
    s_file: Path | None = by_lower.get("solutions.md")

    if q_file is None:
        q_matches = [p for p in md_files if p.name.lower().endswith("_questions.md")]
        if q_matches:
            q_file = q_matches[0]
    if s_file is None:
        s_matches = [p for p in md_files if p.name.lower().endswith("_solutions.md")]
        if s_matches:
            s_file = s_matches[0]

    if q_file is not None and s_file is not None:
        return ("pair", q_file, s_file)

    if q_file is not None and s_file is None:
        raise FileNotFoundError(
            f"Found '{q_file.name}' in '{target}', but no matching Solutions.md was found."
        )
    if s_file is not None and q_file is None:
        raise FileNotFoundError(
            f"Found '{s_file.name}' in '{target}', but no matching Questions.md was found."
        )

    if len(md_files) == 1:
        return ("single", md_files[0], None)

    if not md_files:
        raise FileNotFoundError(f"No markdown (.md) files found in '{target}'.")

    names = ", ".join(p.name for p in md_files)
    raise FileNotFoundError(
        f"Could not identify Questions/Solutions pair or single combined file in '{target}'. "
        f"Found: {names}"
    )


def count_questions(markdown: str) -> int:
    """Count top-level quiz questions matching ^### (שאלה|Question|Q) <num>."""
    return len(_QUESTION_HEADING_RE.findall(markdown))


def detect_direction(markdown: str) -> Literal["rtl", "ltr"]:
    """Detect text direction matching src/lib/parser.ts (>=25% Hebrew/Arabic letters)."""
    rtl_count = len(_RTL_LETTER_RE.findall(markdown))
    latin_count = len(_LATIN_LETTER_RE.findall(markdown))
    total = rtl_count + latin_count
    if total == 0:
        return "ltr"
    return "rtl" if (rtl_count / total) >= 0.25 else "ltr"


def extract_title(markdown: str, fallback: str) -> str:
    """Extract first H1 heading from markdown or return fallback."""
    match = _H1_RE.search(markdown)
    if match:
        title = match.group(1).strip()
        if title:
            return title
    return fallback


def _read_utf8_exact(path: Path) -> str:
    """Read file as UTF-8 without newline translation so bytes round-trip exactly."""
    return path.read_bytes().decode("utf-8")


def verify_round_trip(
    payload: str,
    expected_kind: Literal["pair", "single"],
    expected_questions_md: str,
    expected_solutions_md: str = "",
) -> None:
    """Decode payload and assert byte-for-byte equality with original inputs."""
    decoded = decode_payload(payload)
    if decoded.kind != expected_kind:
        raise AssertionError(
            f"Verify failed: expected kind '{expected_kind}', got '{decoded.kind}'."
        )
    if decoded.questions_md.encode("utf-8") != expected_questions_md.encode("utf-8"):
        raise AssertionError("Verify failed: decoded questions markdown does not match input bytes.")
    if decoded.solutions_md.encode("utf-8") != expected_solutions_md.encode("utf-8"):
        raise AssertionError("Verify failed: decoded solutions markdown does not match input bytes.")


def copy_to_clipboard(text: str) -> None:
    """Copy text to the OS clipboard using stdlib subprocess only."""
    system = platform.system()
    if system == "Windows":
        subprocess.run(["clip.exe"], input=text.encode("utf-16-le"), check=True)
        return
    if system == "Darwin":
        subprocess.run(["pbcopy"], input=text.encode("utf-8"), check=True)
        return

    # Linux / BSD
    last_error: Exception | None = None
    for cmd in (["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]):
        try:
            subprocess.run(cmd, input=text.encode("utf-8"), check=True)
            return
        except FileNotFoundError as exc:
            last_error = exc
        except subprocess.CalledProcessError as exc:
            last_error = exc
    raise RuntimeError(
        "Clipboard copy failed: neither 'xclip' nor 'xsel' succeeded."
    ) from last_error


def _summarize_session(
    session_name: str,
    kind: Literal["pair", "single"],
    questions_md: str,
    solutions_md: str,
    base_url: str,
    verify: bool = False,
) -> SessionSummary:
    if kind == "pair":
        raw_bytes = len(_build_pair_envelope(questions_md, solutions_md))
        payload = encode_pair(questions_md, solutions_md)
    else:
        raw_bytes = len(_build_single_envelope(questions_md))
        payload = encode_single(questions_md)

    if verify:
        verify_round_trip(payload, kind, questions_md, solutions_md)

    compressed_chars = len(payload)
    ratio = (compressed_chars / raw_bytes) if raw_bytes > 0 else 0.0
    url = build_url(base_url, payload)
    return SessionSummary(
        session_name=session_name,
        title=extract_title(questions_md, session_name),
        kind=kind,
        direction=detect_direction(questions_md),
        question_count=count_questions(questions_md),
        raw_bytes=raw_bytes,
        compressed_chars=compressed_chars,
        ratio=ratio,
        payload=payload,
        url=url,
    )


def format_summary_table(summaries: Sequence[SessionSummary]) -> str:
    """Format an aligned ASCII summary table for batch output."""
    headers = ("Session", "Questions", "Raw Bytes", "Compressed Chars", "Ratio")
    rows: list[tuple[str, str, str, str, str]] = [
        (
            s.session_name,
            str(s.question_count),
            f"{s.raw_bytes:,}",
            f"{s.compressed_chars:,}",
            f"{s.ratio:.2f}x",
        )
        for s in summaries
    ]

    total_q = sum(s.question_count for s in summaries)
    total_raw = sum(s.raw_bytes for s in summaries)
    total_comp = sum(s.compressed_chars for s in summaries)
    total_ratio = (total_comp / total_raw) if total_raw > 0 else 0.0
    total_row = (
        f"Total ({len(summaries)} sessions)",
        str(total_q),
        f"{total_raw:,}",
        f"{total_comp:,}",
        f"{total_ratio:.2f}x",
    )

    all_rows = [headers, *rows, total_row]
    widths = [max(len(r[i]) for r in all_rows) for i in range(5)]

    def fmt_row(row: tuple[str, str, str, str, str]) -> str:
        return (
            f"{row[0]:<{widths[0]}} | "
            f"{row[1]:>{widths[1]}} | "
            f"{row[2]:>{widths[2]}} | "
            f"{row[3]:>{widths[3]}} | "
            f"{row[4]:>{widths[4]}}"
        )

    sep = "-+-".join("-" * w for w in widths)
    lines = [fmt_row(headers), sep]
    for r in rows:
        lines.append(fmt_row(r))
    lines.append(sep)
    lines.append(fmt_row(total_row))
    return "\n".join(lines)


def render_links_markdown(summaries: Sequence[SessionSummary], base_url: str) -> str:
    """Render a clean Markdown index of clickable quiz links."""
    timestamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    lines = [
        "# Interactive Quiz Links",
        "",
        f"- **Base URL:** `{base_url}`",
        f"- **Sessions:** {len(summaries)}",
        f"- **Generated:** {timestamp}",
        "",
        "| Session | Title | Questions | Raw Bytes | Compressed Chars | Ratio | Quiz Link |",
        "| --- | --- | ---: | ---: | ---: | ---: | --- |",
    ]
    for s in summaries:
        safe_title = s.title.replace("|", "\\|")
        lines.append(
            f"| `{s.session_name}` | {safe_title} | {s.question_count} | "
            f"{s.raw_bytes:,} | {s.compressed_chars:,} | {s.ratio:.2f}x | "
            f"[Open Quiz]({s.url}) |"
        )
    lines.append("")
    return "\n".join(lines)


def render_links_html(summaries: Sequence[SessionSummary], base_url: str) -> str:
    """Render a clean Editorial Academic Paper RTL/LTR HTML launcher page."""
    timestamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    total_questions = sum(s.question_count for s in summaries)

    cards_html: list[str] = []
    for idx, s in enumerate(summaries, start=1):
        esc_title = html.escape(s.title)
        esc_session = html.escape(s.session_name)
        esc_url = html.escape(s.url, quote=True)
        dir_label = "RTL / עברית" if s.direction == "rtl" else "LTR / English"
        kind_label = "Questions + Solutions" if s.kind == "pair" else "Combined"
        cards_html.append(
            f"""      <article class="card" dir="{s.direction}">
        <div class="card-meta" dir="ltr">
          <span class="badge">#{idx:02d} · {esc_session}</span>
          <span class="meta-text">{s.question_count} Qs · {dir_label} · {kind_label}</span>
        </div>
        <h2 class="card-title">{esc_title}</h2>
        <div class="card-stats" dir="ltr">
          <span>Raw: <strong>{s.raw_bytes:,} B</strong></span>
          <span>Compressed: <strong>{s.compressed_chars:,} chars</strong></span>
          <span>Ratio: <strong>{s.ratio:.2f}x</strong></span>
        </div>
        <div class="card-actions" dir="ltr">
          <a class="btn btn-primary" href="{esc_url}" target="_blank" rel="noopener noreferrer">Open Interactive Quiz</a>
          <button type="button" class="btn btn-secondary copy-btn" data-url="{esc_url}">Copy Link</button>
        </div>
      </article>"""
        )

    cards_joined = "\n".join(cards_html)
    esc_base_url = html.escape(base_url)

    return f"""<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Interactive Quiz Launcher</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@500;700&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans+Hebrew:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
  <style>
    :root {{
      --paper: #F7F5F0;
      --surface: #FFFFFF;
      --muted: #EFECE4;
      --ink: #1A1B1E;
      --secondary: #555863;
      --hairline: #DEDAD0;
      --accent: #1E40AF;
      --accent-ink: #FFFFFF;
      --correct: #166534;
    }}
    [data-theme="dark"] {{
      --paper: #131417;
      --surface: #1B1D22;
      --muted: #23262D;
      --ink: #ECEAE4;
      --secondary: #9DA2AE;
      --hairline: #2E323B;
      --accent: #6B96FF;
      --accent-ink: #0F172A;
      --correct: #34D399;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      background: var(--paper);
      color: var(--ink);
      font-family: "IBM Plex Sans", "IBM Plex Sans Hebrew", system-ui, -apple-system, sans-serif;
      line-height: 1.55;
      -webkit-font-smoothing: antialiased;
    }}
    .container {{
      max-width: 980px;
      margin: 0 auto;
      padding: 2rem 1.25rem 3.5rem;
    }}
    .topbar {{
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
      padding-bottom: 1.25rem;
      border-bottom: 1px solid var(--hairline);
      margin-bottom: 1.75rem;
    }}
    h1 {{
      margin: 0 0 0.35rem;
      font-family: "Frank Ruhl Libre", Georgia, serif;
      font-size: 1.85rem;
      font-weight: 700;
      letter-spacing: -0.01em;
    }}
    .subtitle {{
      margin: 0;
      color: var(--secondary);
      font-size: 0.92rem;
    }}
    .subtitle code {{
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 0.85em;
      background: var(--muted);
      padding: 0.1rem 0.4rem;
      border-radius: 4px;
    }}
    .grid {{
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: 1rem;
    }}
    .card {{
      background: var(--surface);
      border: 1px solid var(--hairline);
      border-radius: 8px;
      padding: 1.15rem 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }}
    .card-meta {{
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.5rem;
      font-size: 0.78rem;
      color: var(--secondary);
    }}
    .badge {{
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      background: var(--muted);
      color: var(--ink);
      padding: 0.15rem 0.5rem;
      border-radius: 4px;
      border: 1px solid var(--hairline);
      font-weight: 500;
    }}
    .card-title {{
      margin: 0;
      font-family: "Frank Ruhl Libre", "IBM Plex Sans Hebrew", Georgia, serif;
      font-size: 1.2rem;
      font-weight: 700;
      line-height: 1.35;
    }}
    .card-stats {{
      display: flex;
      flex-wrap: wrap;
      gap: 0.85rem;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 0.78rem;
      color: var(--secondary);
      padding-top: 0.25rem;
      border-top: 1px solid var(--hairline);
    }}
    .card-stats strong {{
      color: var(--ink);
      font-weight: 500;
    }}
    .card-actions {{
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: auto;
      padding-top: 0.25rem;
    }}
    .btn {{
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.48rem 0.85rem;
      border-radius: 6px;
      font-size: 0.85rem;
      font-weight: 500;
      font-family: inherit;
      text-decoration: none;
      cursor: pointer;
      border: 1px solid var(--hairline);
    }}
    .btn-primary {{
      background: var(--accent);
      color: var(--accent-ink);
      border-color: var(--accent);
    }}
    .btn-secondary {{
      background: var(--surface);
      color: var(--ink);
    }}
    .btn-secondary:hover {{
      background: var(--muted);
    }}
    .btn-copied {{
      border-color: var(--correct);
      color: var(--correct);
    }}
    @media (max-width: 480px) {{
      .grid {{ grid-template-columns: 1fr; }}
    }}
  </style>
</head>
<body>
  <main class="container">
    <header class="topbar">
      <div>
        <h1>Practice Sessions Launcher</h1>
        <p class="subtitle">
          {len(summaries)} sessions · {total_questions} questions · Base URL: <code>{esc_base_url}</code> · Generated {timestamp}
        </p>
      </div>
      <button type="button" class="btn btn-secondary" id="theme-toggle">Dark Theme</button>
    </header>
    <section class="grid">
{cards_joined}
    </section>
  </main>
  <script>
    (function () {{
      var root = document.documentElement;
      var toggle = document.getElementById("theme-toggle");
      toggle.addEventListener("click", function () {{
        var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
        root.setAttribute("data-theme", next);
        toggle.textContent = next === "dark" ? "Light Theme" : "Dark Theme";
      }});
      document.querySelectorAll(".copy-btn").forEach(function (btn) {{
        btn.addEventListener("click", function () {{
          var url = btn.getAttribute("data-url") || "";
          if (navigator.clipboard && navigator.clipboard.writeText) {{
            navigator.clipboard.writeText(url).then(function () {{
              markCopied(btn);
            }});
          }} else {{
            var ta = document.createElement("textarea");
            ta.value = url;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
            markCopied(btn);
          }}
        }});
      }});
      function markCopied(btn) {{
        var prev = btn.textContent;
        btn.textContent = "Copied";
        btn.classList.add("btn-copied");
        setTimeout(function () {{
          btn.textContent = prev;
          btn.classList.remove("btn-copied");
        }}, 1500);
      }}
    }})();
  </script>
</body>
</html>
"""


def run_batch(
    sessions_dir: Path,
    base_url: str,
    html_out: Path | None = Path("links.html"),
    md_out: Path | None = Path("links.md"),
    verify: bool = False,
) -> list[SessionSummary]:
    """Scan all subfolders of sessions_dir and write HTML/Markdown launcher indexes."""
    if not sessions_dir.is_dir():
        raise FileNotFoundError(f"Batch directory does not exist: {sessions_dir}")

    subdirs = sorted(
        (p for p in sessions_dir.iterdir() if p.is_dir() and not p.name.startswith(".")),
        key=lambda p: p.name.lower(),
    )
    summaries: list[SessionSummary] = []

    for subdir in subdirs:
        try:
            kind, q_path, s_path = find_session_files(subdir)
        except FileNotFoundError as exc:
            print(f"Warning: skipping '{subdir.name}': {exc}", file=sys.stderr)
            continue

        q_md = _read_utf8_exact(q_path)
        s_md = _read_utf8_exact(s_path) if s_path is not None else ""
        summaries.append(
            _summarize_session(
                session_name=subdir.name,
                kind=kind,
                questions_md=q_md,
                solutions_md=s_md,
                base_url=base_url,
                verify=verify,
            )
        )

    if not summaries:
        raise FileNotFoundError(f"No valid quiz sessions found under '{sessions_dir}'.")

    if html_out is not None:
        html_out.parent.mkdir(parents=True, exist_ok=True)
        html_out.write_text(render_links_html(summaries, base_url), encoding="utf-8")

    if md_out is not None:
        md_out.parent.mkdir(parents=True, exist_ok=True)
        md_out.write_text(render_links_markdown(summaries, base_url), encoding="utf-8")

    return summaries


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Generate compressed #v1.<base64url> quiz URLs for Interactive Quiz Site."
    )
    parser.add_argument(
        "path",
        nargs="?",
        help="Path to a session folder (containing Questions.md + Solutions.md) or a single combined .md file.",
    )
    parser.add_argument(
        "-q",
        "--questions",
        help="Explicit path to Questions.md (requires -s/--solutions).",
    )
    parser.add_argument(
        "-s",
        "--solutions",
        help="Explicit path to Solutions.md (requires -q/--questions).",
    )
    parser.add_argument(
        "--batch",
        help="Directory of session subfolders to process in batch mode.",
    )
    parser.add_argument(
        "--html-out",
        default="links.html",
        help="Output HTML launcher file path in --batch mode (default: links.html).",
    )
    parser.add_argument(
        "--md-out",
        default="links.md",
        help="Output Markdown index file path in --batch mode (default: links.md).",
    )
    parser.add_argument(
        "--base-url",
        default=None,
        help="Override base site URL (priority: --base-url > QUIZ_SITE_URL > tools/config.json).",
    )
    parser.add_argument(
        "--copy",
        action="store_true",
        help="Copy generated URL (or links index in --batch mode) to the clipboard.",
    )
    parser.add_argument(
        "--open",
        action="store_true",
        help="Open generated URL (or links.html in --batch mode) in the default browser.",
    )
    parser.add_argument(
        "--verify",
        action="store_true",
        help="Round-trip decode the generated payload and assert byte-for-byte equality.",
    )
    parser.add_argument(
        "--quiet",
        action="store_true",
        help="Print only the generated URL (or suppress summary output in --batch mode).",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    has_explicit_pair = bool(args.questions or args.solutions)
    if args.batch:
        if args.path or has_explicit_pair:
            parser.error("--batch cannot be combined with positional path or -q/-s.")
    elif has_explicit_pair:
        if args.path:
            parser.error("Cannot combine positional path with -q/-s.")
        if not (args.questions and args.solutions):
            parser.error("Both -q/--questions and -s/--solutions must be provided together.")
    elif not args.path:
        parser.error("Provide a session path, -q/-s pair, or --batch <directory>.")

    try:
        base_url = resolve_base_url(args.base_url)

        if args.batch:
            html_out = Path(args.html_out) if args.html_out else None
            md_out = Path(args.md_out) if args.md_out else None
            summaries = run_batch(
                sessions_dir=Path(args.batch),
                base_url=base_url,
                html_out=html_out,
                md_out=md_out,
                verify=args.verify,
            )
            if not args.quiet:
                print(format_summary_table(summaries))
                if html_out is not None:
                    print(f"\nHTML launcher written to: {html_out}")
                if md_out is not None:
                    print(f"Markdown index written to: {md_out}")
            if args.copy and md_out is not None:
                copy_to_clipboard(md_out.read_text(encoding="utf-8"))
                if not args.quiet:
                    print("Markdown index copied to clipboard.")
            if args.open and html_out is not None:
                webbrowser.open(html_out.resolve().as_uri())
            return 0

        if has_explicit_pair:
            q_path = Path(args.questions)
            s_path = Path(args.solutions)
            if not q_path.is_file():
                raise FileNotFoundError(f"Questions file not found: {q_path}")
            if not s_path.is_file():
                raise FileNotFoundError(f"Solutions file not found: {s_path}")
            kind: Literal["pair", "single"] = "pair"
            session_name = q_path.parent.name or q_path.stem
            q_md = _read_utf8_exact(q_path)
            s_md = _read_utf8_exact(s_path)
        else:
            target = Path(args.path)
            kind, q_path, s_path = find_session_files(target)
            session_name = target.name if target.is_dir() else target.stem
            q_md = _read_utf8_exact(q_path)
            s_md = _read_utf8_exact(s_path) if s_path is not None else ""

        summary = _summarize_session(
            session_name=session_name,
            kind=kind,
            questions_md=q_md,
            solutions_md=s_md,
            base_url=base_url,
            verify=args.verify,
        )

        if args.copy:
            copy_to_clipboard(summary.url)

        if args.quiet:
            print(summary.url)
        else:
            print(f"Session:    {summary.session_name} ({summary.kind}, {summary.direction.upper()})")
            print(f"Title:      {summary.title}")
            print(f"Questions:  {summary.question_count}")
            print(
                f"Size:       {summary.raw_bytes:,} B -> {summary.compressed_chars:,} chars "
                f"({summary.ratio:.2f}x)"
            )
            if args.verify:
                print("Verify:     OK (byte-for-byte round-trip matched)")
            if args.copy:
                print("Clipboard:  Copied URL")
            print(f"\n{summary.url}")

        if args.open:
            webbrowser.open(summary.url)

        return 0
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
