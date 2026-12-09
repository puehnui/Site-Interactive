import DOMPurify from 'dompurify';
import katex from 'katex';
import { marked } from 'marked';

interface MathSlot {
  expr: string;
  displayMode: boolean;
}

const DISPLAY_PLACEHOLDER_PREFIX = 'KATEXD';
const INLINE_PLACEHOLDER_PREFIX = 'KATEXI';
const CODE_PLACEHOLDER_PREFIX = 'CODEPROTECT';
const PLACEHOLDER_SUFFIX = 'ENDPH';

function renderKatex(expr: string, displayMode: boolean): string {
  const html = katex.renderToString(expr.trim(), {
    displayMode,
    throwOnError: false,
    strict: 'ignore',
  });
  return displayMode
    ? `<div dir="ltr" class="math-display">${html}</div>`
    : `<span dir="ltr" class="math-inline">${html}</span>`;
}

/**
 * Render Markdown containing LaTeX math ($...$, $$...$$, \(...\), \[...\])
 * and optional RTL/LTR wrappers into sanitized HTML with KaTeX output.
 */
export function renderMathMarkdown(md: string): string {
  if (!md) return '';

  let text = md.replace(/\r\n?/g, '\n');

  // 1. Protect fenced code blocks and inline code spans before touching math or HTML wrappers.
  const codeSlots: string[] = [];
  text = text.replace(/```[\s\S]*?```|`[^`\n]+`/g, (match) => {
    const idx = codeSlots.length;
    codeSlots.push(match);
    return `${CODE_PLACEHOLDER_PREFIX}${idx}${PLACEHOLDER_SUFFIX}`;
  });

  // 2. Strip redundant <div dir="ltr"> and <span dir="ltr"> wrappers around pure math blocks.
  text = text.replace(
    /<div\s+dir=["']ltr["']\s*>\s*((?:\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]))\s*<\/div>/gi,
    '\n\n$1\n\n',
  );
  text = text.replace(
    /<span\s+dir=["']ltr["']\s*>\s*((?:\$\$[\s\S]*?\$\$|\$(?!\$)(?:\\.|[^$\\\n])+?\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]))\s*<\/span>/gi,
    '$1',
  );

  // 3. Extract display math first ($$...$$ and \[...\]) so inner $ isn't mis-parsed.
  const mathSlots: MathSlot[] = [];

  const pushDisplay = (_match: string, expr: string): string => {
    const idx = mathSlots.length;
    mathSlots.push({ expr, displayMode: true });
    return `\n\n${DISPLAY_PLACEHOLDER_PREFIX}${idx}${PLACEHOLDER_SUFFIX}\n\n`;
  };

  text = text.replace(/(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$/g, pushDisplay);
  text = text.replace(/(?<!\\)\\\[([\s\S]+?)(?<!\\)\\\]/g, pushDisplay);

  // 4. Extract inline math (\(...\) and $...$).
  const pushInline = (_match: string, expr: string): string => {
    const idx = mathSlots.length;
    mathSlots.push({ expr, displayMode: false });
    return `${INLINE_PLACEHOLDER_PREFIX}${idx}${PLACEHOLDER_SUFFIX}`;
  };

  text = text.replace(/(?<!\\)\\\(([\s\S]+?)(?<!\\)\\\)/g, pushInline);
  text = text.replace(/(?<!\\)\$(?!\$)((?:\\.|[^$\\\n])+?)(?<!\\)\$/g, pushInline);

  // 5. Restore code blocks/spans so marked renders them normally.
  text = text.replace(
    new RegExp(`${CODE_PLACEHOLDER_PREFIX}(\\d+)${PLACEHOLDER_SUFFIX}`, 'g'),
    (_m, idxStr: string) => codeSlots[Number(idxStr)] ?? '',
  );

  // 6. Parse Markdown to HTML.
  let html = marked.parse(text, {
    async: false,
    gfm: true,
    breaks: false,
  }) as string;

  // 7. Unwrap <p> around standalone display math placeholders to keep HTML valid.
  html = html.replace(
    new RegExp(`<p>\\s*(${DISPLAY_PLACEHOLDER_PREFIX}\\d+${PLACEHOLDER_SUFFIX})\\s*</p>`, 'g'),
    '$1',
  );

  // 8. Substitute KaTeX rendered HTML.
  html = html.replace(
    new RegExp(`${DISPLAY_PLACEHOLDER_PREFIX}(\\d+)${PLACEHOLDER_SUFFIX}`, 'g'),
    (_m, idxStr: string) => {
      const slot = mathSlots[Number(idxStr)];
      return slot ? renderKatex(slot.expr, true) : '';
    },
  );
  html = html.replace(
    new RegExp(`${INLINE_PLACEHOLDER_PREFIX}(\\d+)${PLACEHOLDER_SUFFIX}`, 'g'),
    (_m, idxStr: string) => {
      const slot = mathSlots[Number(idxStr)];
      return slot ? renderKatex(slot.expr, false) : '';
    },
  );

  // 9. Sanitize output while keeping KaTeX MathML, SVG, inline styles, and dir/aria-hidden attributes.
  return DOMPurify.sanitize(html, {
    ADD_ATTR: ['dir', 'aria-hidden'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
  });
}
