import type {
  ParsedQuiz,
  QuestionType,
  QuizBundle,
  QuizOption,
  QuizQuestion,
  QuizSection,
  TextDirection,
} from './types';

const QUESTION_HEADING_RE = /^###\s+(?:שאלה|Question|Q)\s*(\d+)(.*)$/i;
const SOLUTION_H2_QUESTION_RE = /^##\s+.*?(?:שאלה|Question)\s*(\d+)(.*)$/i;
const SECTION_HEADING_RE = /^##\s+(.+)$/;
const IGNORE_SECTION_RE = /^(?:מפתח\s+תשובות|Answer\s+Key)/i;

const ANCHOR_OPTION_RE =
  /אף\s+אחת\s+מ|אף\s+תשובה|כל\s+הטענות\s+(?:נכונות|שגויות)|כל\s+התשובות|כל\s+האפשרויות|לא\s+ניתן\s+לקבוע|אי\s+אפשר\s+לקבוע|none\s+of\s+the\s+above|all\s+of\s+the\s+above|cannot\s+be\s+determined|not\s+enough\s+information/i;

const TRUE_FALSE_RE =
  /(?:נכון|נכונה)\s*\/\s*לא\s*(?:נכון|נכונה)|(?:נכון|נכונה)\s+או\s+לא|הוכיחו\s+או\s+הפריכו|הוכח\s+או\s+הפרך|true\s*(?:or|\/)\s*false/i;

function stripHtmlTags(str: string): string {
  return str.replace(/<\/?(?:span|div)\b[^>]*>/gi, '').trim();
}

function cleanHeadingText(str: string): string {
  return stripHtmlTags(str).replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
}

/** Detect RTL if >=25% of natural-language letters (outside math/HTML) are Hebrew or Arabic. */
export function detectDirection(text: string): TextDirection {
  const cleaned = text
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$[^$\n]+\$/g, ' ')
    .replace(/<[^>]+>/g, ' ');

  const rtlMatches = cleaned.match(/[\u0590-\u05FF\u0600-\u06FF]/g);
  const ltrMatches = cleaned.match(/[A-Za-z]/g);
  const rtlCount = rtlMatches ? rtlMatches.length : 0;
  const ltrCount = ltrMatches ? ltrMatches.length : 0;
  const total = rtlCount + ltrCount;
  if (total === 0) return 'ltr';
  return rtlCount / total >= 0.25 ? 'rtl' : 'ltr';
}

function extractRecommendedMinutes(preambleLines: string[]): number | null {
  for (const line of preambleLines) {
    if (/(?:משך|זמן|duration|time)/i.test(line)) {
      const minMatch = line.match(/(\d+)\s*(?:דקות|minutes|mins|min)(?=$|[\s,.;:)\]])/i);
      if (minMatch) return Number.parseInt(minMatch[1], 10);
      if (/שעה\s+וחצי/.test(line)) return 90;
      if (/שעתיים/.test(line)) return 120;
    }
  }
  for (const line of preambleLines) {
    const minMatch = line.match(/(\d+)\s*(?:דקות|minutes)(?=$|[\s,.;:)\]])/i);
    if (minMatch) return Number.parseInt(minMatch[1], 10);
  }
  return null;
}

function parsePreamble(preambleLines: string[]): {
  title: string;
  subtitleLines: string[];
  recommendedMinutes: number | null;
  instructionsMarkdown: string;
} {
  let title = 'Quiz';
  let foundTitle = false;
  const subtitleLines: string[] = [];
  const instructionLines: string[] = [];
  let inInstructions = false;

  for (let i = 0; i < preambleLines.length; i++) {
    const rawLine = preambleLines[i];
    const trimmed = rawLine.trim();

    if (!foundTitle && /^#\s+(.+)$/.test(trimmed)) {
      title = cleanHeadingText(trimmed.replace(/^#\s+/, ''));
      foundTitle = true;
      continue;
    }

    if (!trimmed) {
      if (inInstructions && instructionLines.length > 0) {
        instructionLines.push('');
      }
      continue;
    }

    if (/^-{3,}$/.test(trimmed)) {
      continue;
    }

    const nextTrimmed = (preambleLines[i + 1] ?? '').trim();
    const startsListOrQuoteOrHeading =
      /^###\s+/.test(trimmed) ||
      /^>\s*/.test(trimmed) ||
      /^[-*]\s+/.test(trimmed) ||
      /^\d+\.\s+/.test(trimmed) ||
      (/^\*\*[^*]+:\*\*\s*$/.test(trimmed) && /^[-*\d]/.test(nextTrimmed));

    if (startsListOrQuoteOrHeading) {
      inInstructions = true;
    }

    if (inInstructions) {
      instructionLines.push(rawLine);
    } else {
      subtitleLines.push(trimmed.replace(/\s{2,}$/, ''));
    }
  }

  return {
    title,
    subtitleLines,
    recommendedMinutes: extractRecommendedMinutes(preambleLines),
    instructionsMarkdown: instructionLines.join('\n').trim(),
  };
}

function parseQuestionHeading(
  number: number,
  restRaw: string,
  direction: TextDirection,
): { title: string; points: number | null; sourceTag: string | null } {
  const defaultTitle = direction === 'rtl' ? `שאלה ${number}` : `Question ${number}`;
  let rest = stripHtmlTags(restRaw);
  if (!rest) {
    return { title: defaultTitle, points: null, sourceTag: null };
  }

  let points: number | null = null;
  let sourceTag: string | null = null;

  // Extract [sourceTag] bracketed suffix if present
  const bracketMatch = rest.match(/\[([^\]]+)\]\s*$/);
  if (bracketMatch) {
    sourceTag = bracketMatch[1].trim();
    rest = rest.slice(0, bracketMatch.index).trim();
  }

  // Extract points from anywhere in the heading
  const pointsMatch = rest.match(
    /(\d+(?:\.\d+)?)\s*(?:נקודות|נק['׳]?|points|pts)(?=$|[\s,.;:)\]\-—])/i,
  );
  if (pointsMatch) {
    points = Number.parseFloat(pointsMatch[1]);
  }

  // Check leading parenthetical metadata: e.g. "(5 נקודות)" or "(תשפ"ו 2026, מועד ב' — שאלה אמריקאית 1, 7 נקודות)"
  const parenMatch = rest.match(/^\(([^)]+)\)\s*(.*)$/);
  if (parenMatch) {
    const insideParen = parenMatch[1].trim();
    const afterParen = parenMatch[2].replace(/^[—–\-:]\s*/, '').trim();

    // If paren contains more than just points, parse sourceTag and optional topic inside paren
    const withoutPoints = insideParen
      .replace(/,?\s*\d+(?:\.\d+)?\s*(?:נקודות|נק['׳]?|points|pts)(?=$|[\s,.;:)\]\-—])/gi, '')
      .replace(/^[,\s—–\-]+|[,\s—–\-]+$/g, '')
      .trim();

    if (withoutPoints) {
      const parts = withoutPoints.split(/\s+[—–]\s+/);
      if (parts.length >= 3 && !afterParen) {
        // e.g. (תשפ"ד 2024, מועד ג' — שאלה 5 סעיף א' — משפט הול בגרפים כלליים)
        if (!sourceTag) sourceTag = parts.slice(0, -1).join(' — ').trim();
        return { title: parts[parts.length - 1].trim(), points, sourceTag };
      }
      if (!sourceTag) {
        sourceTag = withoutPoints;
      }
    }

    return {
      title: afterParen || defaultTitle,
      points,
      sourceTag,
    };
  }

  const cleanedTitle = rest.replace(/^[—–\-:]\s*/, '').trim();
  return {
    title: cleanedTitle || defaultTitle,
    points,
    sourceTag,
  };
}

function optionLetterToNumber(token: string): number | null {
  const trimmed = token.trim().toUpperCase();
  if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  if (/^[A-F]$/.test(trimmed)) return trimmed.charCodeAt(0) - 64;
  return null;
}

/**
 * Extract trailing contiguous options (1..N or A..F) from a question body.
 * Returns { promptMarkdown, options } where options is populated only if >= 3 options exist.
 */
function extractOptionsFromBody(bodyLines: string[]): {
  promptMarkdown: string;
  options: QuizOption[];
} {
  // Trim trailing blank lines and horizontal rules
  let endIdx = bodyLines.length;
  while (endIdx > 0 && (/^\s*$/.test(bodyLines[endIdx - 1]) || /^\s*-{3,}\s*$/.test(bodyLines[endIdx - 1]))) {
    endIdx--;
  }
  const trimmedLines = bodyLines.slice(0, endIdx);
  const fullBody = trimmedLines.join('\n').trim();

  // Scan for option start markers: "1. text" or "A. text" at column 0
  const optionStartRe = /^(\d+|[A-F])\.\s+(.+)$/;
  const starts: { lineIdx: number; num: number; text: string }[] = [];

  for (let i = 0; i < trimmedLines.length; i++) {
    const m = trimmedLines[i].match(optionStartRe);
    if (m) {
      const num = optionLetterToNumber(m[1]);
      if (num !== null) {
        starts.push({ lineIdx: i, num, text: m[2] });
      }
    }
  }

  if (starts.length < 3) {
    return { promptMarkdown: fullBody, options: [] };
  }

  // Find the last contiguous run starting at 1 and incrementing by 1
  let bestRunStart = -1;
  for (let i = starts.length - 1; i >= 0; i--) {
    if (starts[i].num !== 1) continue;
    let expected = 1;
    let valid = true;
    for (let j = i; j < starts.length; j++) {
      if (starts[j].num === expected) {
        expected++;
      } else {
        valid = false;
        break;
      }
    }
    if (valid && expected - 1 >= 3) {
      bestRunStart = i;
      break;
    }
  }

  if (bestRunStart < 0) {
    return { promptMarkdown: fullBody, options: [] };
  }

  const runStarts = starts.slice(bestRunStart);
  const firstOptLine = runStarts[0].lineIdx;

  // Build prompt before the options, stripping a trailing lone "תשובות:" / "אפשרויות:" label
  const promptLines = trimmedLines.slice(0, firstOptLine);
  while (
    promptLines.length > 0 &&
    (/^\s*$/.test(promptLines[promptLines.length - 1]) ||
      /^\s*\*{0,2}(?:תשובות|התשובות|אפשרויות|Answers|Options)\s*:?\*{0,2}\s*$/i.test(
        promptLines[promptLines.length - 1],
      ))
  ) {
    promptLines.pop();
  }

  const options: QuizOption[] = [];
  for (let i = 0; i < runStarts.length; i++) {
    const start = runStarts[i];
    const nextLineIdx = i + 1 < runStarts.length ? runStarts[i + 1].lineIdx : trimmedLines.length;
    const extraLines = trimmedLines
      .slice(start.lineIdx + 1, nextLineIdx)
      .map((l) => l.trimEnd())
      .filter((l, idx, arr) => !(idx === arr.length - 1 && l.trim() === ''));

    const textMarkdown = [start.text, ...extraLines].join('\n').trim();
    options.push({
      originalNumber: start.num,
      textMarkdown,
      isAnchor: ANCHOR_OPTION_RE.test(textMarkdown),
    });
  }

  return {
    promptMarkdown: promptLines.join('\n').trim(),
    options,
  };
}

interface ParsedSolutionBlock {
  headingRest: string;
  bodyLines: string[];
  rawMarkdown: string;
}

/** Parse answer-key tables and inline answer keys (`1: 5` | `2: 1`) from Solutions.md. */
function parseAnswerKeyTable(sLines: string[]): Map<number, number> {
  const keyMap = new Map<number, number>();

  for (let i = 0; i < sLines.length; i++) {
    const line = sLines[i].trim();

    // Inline format: `1: 5` | `2: 1`
    const inlineMatches = line.matchAll(/`(\d+)\s*:\s*(\d+|[A-F])`/gi);
    for (const m of inlineMatches) {
      const qNum = Number.parseInt(m[1], 10);
      const ans = optionLetterToNumber(m[2]);
      if (ans !== null) keyMap.set(qNum, ans);
    }

    // Markdown table header row followed by separator and data row
    if (line.startsWith('|') && i + 2 < sLines.length) {
      const cells = line
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim());

      // Row-per-question format: | 1 | **1** | ... |
      if (cells.length >= 2 && /^\d+$/.test(cells[0])) {
        const cleanAns = cells[1].replace(/\*/g, '').trim();
        const ans = optionLetterToNumber(cleanAns);
        if (ans !== null) {
          keyMap.set(Number.parseInt(cells[0], 10), ans);
        }
        continue;
      }

      // Horizontal format: | ש1 | ש2 | ... | OR | שאלה | 1 | 2 | ... |
      const sepLine = sLines[i + 1].trim();
      if (sepLine.startsWith('|') && /^[\s|:-]+$/.test(sepLine)) {
        const dataCells = sLines[i + 2]
          .trim()
          .split('|')
          .slice(1, -1)
          .map((c) => c.replace(/\*/g, '').trim());

        if (cells.length === dataCells.length) {
          for (let c = 0; c < cells.length; c++) {
            const qMatch = cells[c].match(/^(?:ש|Q)?(\d+)$/i);
            const ans = optionLetterToNumber(dataCells[c]);
            if (qMatch && ans !== null) {
              keyMap.set(Number.parseInt(qMatch[1], 10), ans);
            }
          }
        }
      }
    }
  }

  return keyMap;
}

function parseSolutionsDocument(sText: string): {
  blocks: Map<number, ParsedSolutionBlock>;
  answerKeyMap: Map<number, number>;
} {
  const normalized = sText.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const answerKeyMap = parseAnswerKeyTable(lines);
  const blocks = new Map<number, ParsedSolutionBlock>();

  let currentNum: number | null = null;
  let currentHeading = '';
  let currentHeadingLine = '';
  let currentLines: string[] = [];
  let inCodeFence = false;

  const flush = () => {
    if (currentNum === null) return;
    let endIdx = currentLines.length;
    while (
      endIdx > 0 &&
      (/^\s*$/.test(currentLines[endIdx - 1]) || /^\s*-{3,}\s*$/.test(currentLines[endIdx - 1]))
    ) {
      endIdx--;
    }
    const bodyLines = currentLines.slice(0, endIdx);
    const rawMarkdown = [currentHeadingLine, ...bodyLines].join('\n').trim();
    blocks.set(currentNum, {
      headingRest: currentHeading,
      bodyLines,
      rawMarkdown,
    });
    currentNum = null;
    currentHeading = '';
    currentHeadingLine = '';
    currentLines = [];
  };

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      inCodeFence = !inCodeFence;
    }

    if (!inCodeFence) {
      const h3Match = line.match(QUESTION_HEADING_RE);
      if (h3Match) {
        flush();
        currentNum = Number.parseInt(h3Match[1], 10);
        currentHeading = h3Match[2].trim();
        currentHeadingLine = line;
        continue;
      }

      const h2QuestionMatch = line.match(SOLUTION_H2_QUESTION_RE);
      if (h2QuestionMatch) {
        flush();
        currentNum = Number.parseInt(h2QuestionMatch[1], 10);
        currentHeading = h2QuestionMatch[2].trim();
        currentHeadingLine = line;
        continue;
      }

      // Non-question ## heading ends the active solution block (e.g. next section header)
      if (/^##\s+/.test(line) && !/^###/.test(line)) {
        flush();
        continue;
      }
    }

    if (currentNum !== null) {
      currentLines.push(line);
    }
  }

  flush();
  return { blocks, answerKeyMap };
}

function extractCorrectOption(
  qNumber: number,
  block: ParsedSolutionBlock | undefined,
  answerKeyMap: Map<number, number>,
): number | null {
  if (block) {
    const headingMatch = block.headingRest.match(
      /(?:תשובה\s+נכונה|התשובה\s+הנכונה|Correct\s+Answer|Answer)\s*[:\-–]\s*(\d+|[A-F])\b/i,
    );
    if (headingMatch) {
      return optionLetterToNumber(headingMatch[1]);
    }

    let checkedLines = 0;
    for (const line of block.bodyLines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      checkedLines++;
      const bodyMatch = trimmed.match(
        /^\*{0,2}(?:תשובה\s+נכונה|התשובה\s+הנכונה|התשובה|Correct\s+Answer|Answer)\s*[:\-–]\*{0,2}\s*\*{0,2}(\d+|[A-F])\b/i,
      );
      if (bodyMatch) {
        return optionLetterToNumber(bodyMatch[1]);
      }
      if (checkedLines >= 5) break;
    }
  }

  return answerKeyMap.get(qNumber) ?? null;
}

function extractOptionExplanations(bodyLines: string[]): Record<number, string> {
  const explanations: Record<number, string> = {};
  let inTrapSection = false;

  for (const line of bodyLines) {
    const trimmed = line.trim();
    if (/^\*\*(?:מדוע\s+שאר\s+האפשרויות|הפרכת\s+שאר\s+האפשרויות|ניתוח\s+האפשרויות)/.test(trimmed)) {
      inTrapSection = true;
      continue;
    }
    if (/^>\s*/.test(trimmed)) {
      inTrapSection = false;
    }

    const bulletMatch = trimmed.match(/^[-*]\s+\*\*(.+?)\*\*\s*(.*)$/);
    if (!bulletMatch) continue;

    let label = bulletMatch[1].trim();
    let rest = bulletMatch[2].trim();

    // If colon is after closing **, e.g. "**אפשרות 1 נכונה**: ..."
    if (rest.startsWith(':')) {
      rest = rest.slice(1).trim();
    } else if (label.endsWith(':')) {
      label = label.slice(0, -1).trim();
    }

    const cleanLabel = stripHtmlTags(label);

    let numsToken: string | null = null;
    const optPrefixMatch = cleanLabel.match(
      /^(?:אפשרות|אפשרויות|Option|Options)\s+([1-6](?:\s*(?:,|ו-?|and|&)\s*[1-6])*)\s*(?:נכונה|נכונות|שגויה|שגויות|אינה\s+נכונה|אינן\s+נכונות|is\s+\w+|are\s+\w+)?$/i,
    );
    if (optPrefixMatch) {
      numsToken = optPrefixMatch[1];
    } else {
      const bareStatusMatch = cleanLabel.match(
        /^([1-6](?:\s*(?:,|ו-?|and|&)\s*[1-6])*)\s+(?:נכונה|נכונות|שגויה|שגויות|אינה\s+נכונה|אינן\s+נכונות|is\s+(?:correct|wrong|incorrect)|are\s+(?:wrong|incorrect))/i,
      );
      if (bareStatusMatch) {
        numsToken = bareStatusMatch[1];
      } else if (inTrapSection) {
        const trapNumMatch = cleanLabel.match(/^([1-6](?:\s*(?:,|ו-?|and|&)\s*[1-6])*)\s*(?:\(|$)/);
        if (trapNumMatch) {
          numsToken = trapNumMatch[1];
        }
      }
    }

    if (!numsToken || !rest) continue;

    const nums = numsToken.match(/[1-6]/g);
    if (!nums) continue;

    const explanationText = `${label}: ${rest}`.trim();
    for (const nStr of nums) {
      const n = Number.parseInt(nStr, 10);
      if (!explanations[n]) {
        explanations[n] = explanationText;
      }
    }
  }

  return explanations;
}

function extractStudyInsightAndCleanSolution(bodyLines: string[]): {
  solutionMarkdown: string;
  studyInsightMarkdown: string | null;
} {
  const remaining: string[] = [];
  const insightLines: string[] = [];
  let capturingInsight = false;

  for (const line of bodyLines) {
    const trimmed = line.trim();
    if (
      !capturingInsight &&
      /^>\s*\*{0,2}(?:תובנת\s+לימוד|Study\s+Insight)\s*:?\*{0,2}\s*(.*)$/i.test(trimmed)
    ) {
      capturingInsight = true;
      const m = trimmed.match(/^>\s*\*{0,2}(?:תובנת\s+לימוד|Study\s+Insight)\s*:?\*{0,2}\s*(.*)$/i);
      if (m && m[1].trim()) {
        insightLines.push(m[1].trim());
      }
      continue;
    }

    if (capturingInsight) {
      if (/^>\s*(.*)$/.test(trimmed)) {
        const inner = trimmed.replace(/^>\s*/, '').trim();
        if (inner) insightLines.push(inner);
        continue;
      }
      capturingInsight = false;
    }

    remaining.push(line);
  }

  const solutionMarkdown = remaining.join('\n').trim();
  const studyInsightMarkdown = insightLines.length > 0 ? insightLines.join('\n').trim() : null;
  return { solutionMarkdown, studyInsightMarkdown };
}

function splitSingleBundle(combinedMd: string): { questionsMd: string; solutionsMd: string } {
  const normalized = combinedMd.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/^#{1,2}\s+(?:פתרונות|פתרון|Solutions|Answers)(?=$|[\s:(\-—])/i.test(lines[i].trim())) {
      const after = lines.slice(i).join('\n');
      if (QUESTION_HEADING_RE.test(after) || /^###\s+(?:שאלה|Question|Q)\s*\d+/im.test(after)) {
        return {
          questionsMd: lines.slice(0, i).join('\n').trim(),
          solutionsMd: after.trim(),
        };
      }
    }
  }
  return { questionsMd: normalized, solutionsMd: '' };
}

function classifyQuestionType(
  promptMarkdown: string,
  options: QuizOption[],
  correctOption: number | null,
  hasSolutionsDoc: boolean,
): QuestionType {
  if (options.length >= 3 && (!hasSolutionsDoc || correctOption !== null)) {
    return 'mcq';
  }
  if (TRUE_FALSE_RE.test(promptMarkdown)) {
    return 'true-false';
  }
  return 'open';
}

/**
 * Parse a QuizBundle (pair of Questions.md + Solutions.md, or single combined .md)
 * into a structured ParsedQuiz ready for rendering and interaction.
 */
export function parseQuiz(bundle: QuizBundle, quizId: string): ParsedQuiz {
  const { questionsMd, solutionsMd } =
    bundle.kind === 'pair'
      ? {
          questionsMd: bundle.questionsMd.replace(/\r\n?/g, '\n'),
          solutionsMd: bundle.solutionsMd.replace(/\r\n?/g, '\n'),
        }
      : splitSingleBundle(bundle.questionsMd);

  const direction = detectDirection(questionsMd);
  const qLines = questionsMd.split('\n');

  // Identify where preamble ends (first ## section or first ### Question)
  let bodyStartIdx = qLines.length;
  let inCodeFence = false;
  for (let i = 0; i < qLines.length; i++) {
    const trimmed = qLines[i].trim();
    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (!inCodeFence && (SECTION_HEADING_RE.test(qLines[i]) || QUESTION_HEADING_RE.test(qLines[i]))) {
      bodyStartIdx = i;
      break;
    }
  }

  const preamble = parsePreamble(qLines.slice(0, bodyStartIdx));
  const sections: QuizSection[] = [];
  let currentSection: QuizSection | null = null;

  interface RawQuestion {
    number: number;
    headingLine: string;
    headingRest: string;
    sectionId: string | null;
    sectionTitle: string | null;
    bodyLines: string[];
  }

  const rawQuestions: RawQuestion[] = [];
  let activeQ: RawQuestion | null = null;
  inCodeFence = false;

  for (let i = bodyStartIdx; i < qLines.length; i++) {
    const line = qLines[i];
    if (/^```/.test(line.trim())) {
      inCodeFence = !inCodeFence;
    }

    if (!inCodeFence) {
      const qMatch = line.match(QUESTION_HEADING_RE);
      if (qMatch) {
        if (activeQ) rawQuestions.push(activeQ);
        const qNumber = Number.parseInt(qMatch[1], 10);
        if (currentSection) {
          currentSection.questionNumbers.push(qNumber);
        }
        activeQ = {
          number: qNumber,
          headingLine: line,
          headingRest: qMatch[2].trim(),
          sectionId: currentSection?.id ?? null,
          sectionTitle: currentSection?.title ?? null,
          bodyLines: [],
        };
        continue;
      }

      const secMatch = line.match(SECTION_HEADING_RE);
      if (secMatch && !/^###/.test(line)) {
        if (activeQ) {
          rawQuestions.push(activeQ);
          activeQ = null;
        }
        const secTitle = cleanHeadingText(secMatch[1]);
        if (!IGNORE_SECTION_RE.test(secTitle)) {
          currentSection = {
            id: `section-${sections.length + 1}`,
            title: secTitle,
            questionNumbers: [],
          };
          sections.push(currentSection);
        }
        continue;
      }
    }

    if (activeQ) {
      activeQ.bodyLines.push(line);
    }
  }

  if (activeQ) {
    rawQuestions.push(activeQ);
  }

  const hasSolutionsDoc = solutionsMd.trim().length > 0;
  const parsedSolutions = hasSolutionsDoc
    ? parseSolutionsDocument(solutionsMd)
    : { blocks: new Map<number, ParsedSolutionBlock>(), answerKeyMap: new Map<number, number>() };

  const questions: QuizQuestion[] = rawQuestions.map((rq) => {
    const meta = parseQuestionHeading(rq.number, rq.headingRest, direction);
    const extracted = extractOptionsFromBody(rq.bodyLines);
    const solBlock = parsedSolutions.blocks.get(rq.number);
    const rawCorrect = extractCorrectOption(rq.number, solBlock, parsedSolutions.answerKeyMap);

    const validCorrect =
      rawCorrect !== null &&
      extracted.options.some((opt) => opt.originalNumber === rawCorrect)
        ? rawCorrect
        : null;

    const qType = classifyQuestionType(
      extracted.promptMarkdown,
      extracted.options,
      validCorrect,
      hasSolutionsDoc,
    );

    // If not MCQ (e.g. open question with numbered sub-parts), keep full body in promptMarkdown
    const promptMarkdown =
      qType === 'mcq'
        ? extracted.promptMarkdown
        : rq.bodyLines
            .join('\n')
            .replace(/(\n\s*-{3,}\s*)+$/, '')
            .trim();
    const options = qType === 'mcq' ? extracted.options : [];
    const correctOption = qType === 'mcq' ? validCorrect : null;

    const solParsed = solBlock
      ? extractStudyInsightAndCleanSolution(solBlock.bodyLines)
      : { solutionMarkdown: '', studyInsightMarkdown: null };

    const optionExplanations =
      qType === 'mcq' && solBlock ? extractOptionExplanations(solBlock.bodyLines) : {};

    const rawQuestionMarkdown = [rq.headingLine, ...rq.bodyLines]
      .join('\n')
      .replace(/(\n\s*-{3,}\s*)+$/, '')
      .trim();

    return {
      id: `q-${rq.number}`,
      number: rq.number,
      title: meta.title,
      sectionId: rq.sectionId,
      sectionTitle: rq.sectionTitle,
      points: meta.points,
      sourceTag: meta.sourceTag,
      type: qType,
      promptMarkdown,
      options,
      correctOption,
      solutionMarkdown: solParsed.solutionMarkdown,
      optionExplanations,
      studyInsightMarkdown: solParsed.studyInsightMarkdown,
      rawQuestionMarkdown,
      rawSolutionMarkdown: solBlock?.rawMarkdown ?? '',
    };
  });

  return {
    id: quizId,
    title: preamble.title,
    subtitleLines: preamble.subtitleLines,
    recommendedMinutes: preamble.recommendedMinutes,
    instructionsMarkdown: preamble.instructionsMarkdown,
    direction,
    sections: sections.filter((s) => s.questionNumbers.length > 0),
    questions,
  };
}

/** Deterministic PRNG (Mulberry32) for reproducible shuffling from a seed. */
function createRng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle<T>(items: readonly T[], seed: number): T[] {
  const copy = [...items];
  const nextRand = createRng(seed);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Return questions in original order or deterministically shuffled using seed. */
export function getOrderedQuestions(
  questions: QuizQuestion[],
  shuffle: boolean,
  seed: number,
): QuizQuestion[] {
  if (!shuffle || questions.length <= 1) {
    return [...questions];
  }
  return deterministicShuffle(questions, seed);
}

/**
 * Return options in original order or deterministically shuffled while pinning
 * anchor options ("None of the above", "All of the above", etc.) at the end.
 */
export function getOrderedOptions(
  options: QuizOption[],
  shuffle: boolean,
  seed: number,
  questionNumber: number,
): QuizOption[] {
  if (!shuffle || options.length <= 1) {
    return [...options];
  }

  const movable = options.filter((opt) => !opt.isAnchor);
  const anchors = options.filter((opt) => opt.isAnchor);
  const optionSeed = (seed ^ Math.imul(questionNumber, 0x9e3779b1)) >>> 0;

  return [...deterministicShuffle(movable, optionSeed), ...anchors];
}
