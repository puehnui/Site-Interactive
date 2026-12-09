# Interactive Quiz Site

A static, zero-backend interactive quiz viewer and study launcher for Markdown + LaTeX (`Questions.md` / `Solutions.md`) practice sessions. Quizzes are compressed into self-contained URL hash fragments (`#v1.<base64url>`), so any quiz can be shared as a single clickable link and hosted completely statically on GitHub Pages.

---

## One-Time GitHub Pages Setup

1. **Create a GitHub repository** and push this project to the `main` branch.
2. **Enable GitHub Pages via GitHub Actions:**
   - Open your repository on GitHub and go to **Settings → Pages**.
   - Under **Build and deployment → Source**, select **GitHub Actions**.
3. **Trigger or wait for the workflow:**
   - Pushing to `main` automatically runs [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml), or you can trigger it manually from the **Actions** tab (**Run workflow**).
4. **Configure your deployed site URL** for the Python link generator in [`tools/config.json`](tools/config.json):
   ```json
   {
     "default_base_url": "https://puehnui.github.io/Site-Interactive/"
   }
   ```
   Or set the `QUIZ_SITE_URL` environment variable (see below).

---

## Python CLI (`tools/generate_link.py`)

`tools/generate_link.py` uses **Python 3 standard library only** (zero `pip` packages required).

### Base URL Priority

The generated URL uses the first available base URL in this order:
1. `--base-url <URL>` flag
2. `QUIZ_SITE_URL` environment variable
3. `"default_base_url"` in `tools/config.json`

Set `QUIZ_SITE_URL` in PowerShell or bash:
```powershell
$env:QUIZ_SITE_URL = "https://puehnui.github.io/Site-Interactive/"
```
```bash
export QUIZ_SITE_URL="https://puehnui.github.io/Site-Interactive/"
```

### Usage Examples

**1. Generate a link from a single session folder** (auto-detects `Questions.md` & `Solutions.md`, `*_Questions.md` & `*_Solutions.md`, or a single combined `.md` file):
```powershell
python tools/generate_link.py "..\Discrete-Structures-Study-Skill\Practice_Sessions\Quiz_1_Full_Simulation"
```

**2. Generate a link with explicit `-q` / `-s` paths and copy to clipboard:**
```powershell
python tools/generate_link.py -q path\to\Questions.md -s path\to\Solutions.md --copy --verify
```

**3. Generate a link for a single combined `.md` file and open it in the browser:**
```powershell
python tools/generate_link.py path\to\combined_quiz.md --open
```

**4. Print only the URL (`--quiet`) with an explicit base URL:**
```powershell
python tools/generate_link.py path\to\session --base-url "http://localhost:5173/" --quiet
```

**5. Batch-process all practice session folders into an HTML launcher + Markdown index:**
```powershell
python tools/generate_link.py --batch "..\Discrete-Structures-Study-Skill\Practice_Sessions" --html-out links.html --md-out links.md --verify
```
This prints a compression summary table (session, question count, raw bytes, compressed chars, ratio) and generates:
- `links.html` — a clean RTL/LTR clickable launcher page with dark/light toggle and one-click link copying
- `links.md` — a Markdown summary table with clickable quiz links

---

## Local Development

> **Windows PowerShell note:** Use `npm.cmd` (not bare `npm`) if PowerShell execution policy restricts `.ps1` shims.

```powershell
# Install dependencies
npm.cmd install

# Start the local Vite dev server
npm.cmd run dev

# Run the TypeScript/Vitest test suite
npm.cmd test

# Run the Python CLI unit tests
python -m unittest tools/test_generate_link.py
```

To build the static production bundle into `dist/`:
```powershell
npm.cmd run build
```
