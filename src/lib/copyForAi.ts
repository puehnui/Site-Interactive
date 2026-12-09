import type { QuizQuestion, TextDirection } from './types';

export type CopyVariant = 'smart' | 'question-only' | 'tutor-prompt' | 'full-solution';

export interface FormatCopyParams {
  question: QuizQuestion;
  direction: TextDirection;
  variant: CopyVariant;
  chosenOption?: number | null;
  isRevealed?: boolean;
}

/** Strip redundant <span dir="ltr"> and <div dir="ltr"> HTML wrappers for clean LLM prompts. */
function cleanMarkdownWrappers(md: string): string {
  return md
    .replace(/\r\n?/g, '\n')
    .replace(/<\/?(?:span|div)\b[^>]*>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatQuestionBlock(question: QuizQuestion, direction: TextDirection): string {
  const isRtl = direction === 'rtl';
  const headerLabel = isRtl ? `שאלה ${question.number}` : `Question ${question.number}`;
  const headerParts = [headerLabel];
  if (question.title && question.title !== headerLabel) {
    headerParts.push(question.title);
  }
  if (question.points !== null) {
    headerParts.push(isRtl ? `(${question.points} נקודות)` : `(${question.points} pts)`);
  }

  const lines: string[] = [`### ${headerParts.join(' — ')}`];
  const prompt = cleanMarkdownWrappers(question.promptMarkdown);
  if (prompt) {
    lines.push('', prompt);
  }

  if (question.options.length > 0) {
    lines.push('');
    for (const opt of question.options) {
      lines.push(`${opt.originalNumber}. ${cleanMarkdownWrappers(opt.textMarkdown)}`);
    }
  }

  return lines.join('\n');
}

function formatSolutionBlock(question: QuizQuestion, direction: TextDirection): string {
  const isRtl = direction === 'rtl';
  const lines: string[] = [];

  if (question.correctOption !== null) {
    lines.push(
      isRtl
        ? `**התשובה הנכונה:** ${question.correctOption}`
        : `**Correct Answer:** ${question.correctOption}`,
    );
  }

  const sol = cleanMarkdownWrappers(question.solutionMarkdown);
  if (sol) {
    if (lines.length > 0) lines.push('');
    lines.push(sol);
  }

  if (question.studyInsightMarkdown) {
    const insight = cleanMarkdownWrappers(question.studyInsightMarkdown);
    if (insight) {
      if (lines.length > 0) lines.push('');
      lines.push(isRtl ? `**תובנת לימוד:** ${insight}` : `**Study Insight:** ${insight}`);
    }
  }

  return lines.join('\n');
}

/**
 * Format a quiz question (and optionally user attempt / solution / tutor prompt)
 * cleanly for pasting into an AI tutor such as Gemini.
 */
export function formatCopyForAi({
  question,
  direction,
  variant,
  chosenOption = null,
  isRevealed = false,
}: FormatCopyParams): string {
  const isRtl = direction === 'rtl';
  const effectiveVariant: Exclude<CopyVariant, 'smart'> =
    variant === 'smart'
      ? isRevealed && (question.solutionMarkdown || question.correctOption !== null)
        ? 'full-solution'
        : 'tutor-prompt'
      : variant;

  const questionBlock = formatQuestionBlock(question, direction);

  if (effectiveVariant === 'question-only') {
    return questionBlock;
  }

  if (effectiveVariant === 'tutor-prompt') {
    const parts: string[] = [
      isRtl
        ? 'הנה שאלה במבנים בדידים. אנא עזור/י לי להבין את דרך הפתרון צעד אחר צעד — אל תגלה לי רק את התשובה הסופית בלי הסבר:'
        : 'Here is a Discrete Structures question. Please guide me through solving it step by step rather than only giving the final answer:',
      '',
      questionBlock,
    ];

    if (chosenOption !== null && chosenOption !== undefined) {
      parts.push(
        '',
        isRtl
          ? `הניסיון / הבחירה שלי עד כה: אפשרות ${chosenOption}. אשמח למשוב האם הכיוון נכון ואיפה הטעות אם יש כזו.`
          : `My current choice: Option ${chosenOption}. Please tell me if my reasoning is on track and point out any mistake.`,
      );
    }

    return parts.join('\n');
  }

  // 'full-solution'
  const parts: string[] = [questionBlock];

  if (chosenOption !== null && chosenOption !== undefined) {
    parts.push(
      '',
      isRtl ? `**הבחירה שלי:** אפשרות ${chosenOption}` : `**My Choice:** Option ${chosenOption}`,
    );
  }

  const solBlock = formatSolutionBlock(question, direction);
  if (solBlock) {
    parts.push(
      '',
      isRtl ? '---' : '---',
      isRtl ? '### הפתרון הרשמי' : '### Official Solution',
      '',
      solBlock,
    );
  }

  return parts.join('\n');
}

/** Copy text to the system clipboard with a textarea execCommand fallback. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    if (typeof document === 'undefined' || !document.body) {
      return false;
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
