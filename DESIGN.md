# Design System — Editorial Academic Paper

## Brand & Product Identity
This application renders interactive university-level academic quizzes, practice sessions, and timed exam simulations (supporting both RTL Hebrew and LTR English with KaTeX mathematical typesetting). The visual identity draws from **printed academic exam papers and Oxford reference monographs**: calm archival paper, crisp ruled sheets, high-contrast typography, and disciplined restraint so mathematical proofs and dense reasoning remain the undisputed focal point.

## Color System (2 Neutral Cores + 1 Deliberate Accent + Semantic Grading)

### Light Theme (Default — Archival Paper)
- `--bg-paper`: `#F7F5F0` — Warm archival paper canvas
- `--bg-surface`: `#FFFFFF` — Crisp exam sheet surface for question cards, drawers, and top bar
- `--bg-muted`: `#EFECE4` — Recessed regions (scratchpad, code blocks, compression telemetry, subtle pills)
- `--text-ink`: `#1A1B1E` — Deep charcoal ink for primary reading
- `--text-secondary`: `#555863` — Slate secondary text for metadata, hints, and labels
- `--border-hairline`: `#DEDAD0` — 1px editorial ruling between sheets and controls
- `--accent`: `#1E40AF` — Single deliberate **Oxford Cobalt** accent (primary CTAs, selected option, active navigator cell, focus ring)

### Dark Theme (`[data-theme="dark"]` — Evening Study Charcoal)
- `--bg-paper`: `#131417` — Deep charcoal canvas
- `--bg-surface`: `#1B1D22` — Elevated sheet surface
- `--bg-muted`: `#23262D` — Recessed panels and code surfaces
- `--text-ink`: `#ECEAE4` — Warm off-white ink
- `--text-secondary`: `#9DA2AE` — Muted silver-slate metadata
- `--border-hairline`: `#2E323B` — Subtle structural rule
- `--accent`: `#6B96FF` — Accessible Oxford Cobalt tint for dark surfaces

### Semantic Grading & Flags Only
Semantic colors appear exclusively to communicate grading, validation errors, or question flags — never as decorative stripes:
- **Correct**: `#166534` (light) / `#34D399` (dark)
- **Wrong / Error**: `#991B1B` (light) / `#F87171` (dark)
- **Flagged / Partial / Warning**: `#9A5B13` (light) / `#FBBF24` (dark)

## Typography
- **Display & Headings (`--font-serif`)**: `'Frank Ruhl Libre', Georgia, serif` — Authoritative Hebrew + Latin academic serif for quiz titles, section headers, and verdict headings.
- **Body & Controls (`--font-sans`)**: `'IBM Plex Sans Hebrew', 'IBM Plex Sans', system-ui, sans-serif` — Clean, legible bilingual UI and mathematical prose.
- **Technical & Telemetry (`--font-mono`)**: `'IBM Plex Mono', ui-monospace, monospace` — Used strictly for question numbers, exam timer (`tabular-nums`), compression telemetry, keyboard shortcut keycaps, and inline code.
- **Mathematics**: KaTeX (`katex.min.css`), with `.math-inline` isolated in LTR (`unicode-bidi: isolate; direction: ltr;`) and `.math-display` horizontally scrollable (`overflow-x: auto; max-width: 100%; direction: ltr;`) so wide proofs and matrices never break 390px mobile viewports.

## Layout, Elevation & Motion Dials
- **Logical CSS Only**: All spacing, borders, and positioning use logical CSS properties (`margin-inline`, `padding-inline`, `border-inline-start`, `inset-inline-end`, `text-align: start`) so RTL and LTR mirror identically.
- **Flat Sheets + Dose-Capped Elevation**: All cards and rails sit flat on `1px solid var(--border-hairline)`. Shadows (`--shadow-floating`) are restricted exclusively to floating popovers (Copy-for-AI menu) and slide-over drawers (Settings, Mobile Navigator).
- **Tight Editorial Radii**: `4px` (`--radius-sm`), `6px` (`--radius-md`), `8px` (`--radius-lg`) — zero uniform pill inflation.
- **Motion Dial 1 (Purposeful & Calm)**: Crisp hover/focus transitions (`140ms ease`) and drawer entry; zero endless pulses, bounces, or background animations.
- **Anti-Slop Enforcement**:
  - Zero decorative emojis in UI chrome, headings, or buttons.
  - Zero gradients, glassmorphism (`backdrop-filter`), neon glows, or background grids.
  - Every status indicator in the navigator pairs color with a distinct non-color shape/glyph (`✓`, `×`, `~`, corner flag notch) for colorblind accessibility.
  - Zero fabricated numbers or placeholder feeds: empty states state why they are empty and offer the exact next action.
