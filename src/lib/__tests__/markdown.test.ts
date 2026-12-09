import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderMathMarkdown } from '../markdown';
import { parseQuiz } from '../parser';

const PRACTICE_SESSIONS_DIR = path.resolve(
  __dirname,
  '../../../../Discrete-Structures-Study-Skill/Practice_Sessions',
);

const ALL_FOLDERS = [
  'Past_Exams_Eulerian_and_Hamiltonian',
  'Past_Exams_Quiz_1_MCQs',
  'Past_Exams_Quiz_2_MCQs',
  'Quiz_1_20_Hard_MCQ_Simulation',
  'Quiz_1_Full_Simulation',
  'Quiz_1_Plus_Euler_Hamilton_20_MCQ',
  'Quiz_2_Creative_MCQ_Simulation',
  'Quiz_2_Mastery_18_Creative_MCQs',
];

function assertNoKatexErrors(markdown: string, context: string): void {
  const html = renderMathMarkdown(markdown);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const errors = doc.querySelectorAll('.katex-error');
  expect(errors.length, `Unexpected .katex-error in ${context}: ${html}`).toBe(0);
}

describe('markdown + KaTeX rendering', () => {
  for (const folder of ALL_FOLDERS) {
    it(`renders ${folder} with 0 .katex-error across all fields`, () => {
      const dir = path.join(PRACTICE_SESSIONS_DIR, folder);
      const quiz = parseQuiz(
        {
          kind: 'pair',
          questionsMd: fs.readFileSync(path.join(dir, 'Questions.md'), 'utf-8'),
          solutionsMd: fs.readFileSync(path.join(dir, 'Solutions.md'), 'utf-8'),
        },
        folder,
      );

      if (quiz.instructionsMarkdown) {
        assertNoKatexErrors(quiz.instructionsMarkdown, `${folder} instructions`);
      }

      for (const q of quiz.questions) {
        assertNoKatexErrors(q.promptMarkdown, `${folder} Q${q.number} prompt`);
        for (const opt of q.options) {
          assertNoKatexErrors(opt.textMarkdown, `${folder} Q${q.number} opt${opt.originalNumber}`);
        }
        if (q.solutionMarkdown) {
          assertNoKatexErrors(q.solutionMarkdown, `${folder} Q${q.number} solution`);
        }
        if (q.studyInsightMarkdown) {
          assertNoKatexErrors(q.studyInsightMarkdown, `${folder} Q${q.number} insight`);
        }
        for (const [optNum, exp] of Object.entries(q.optionExplanations)) {
          assertNoKatexErrors(exp, `${folder} Q${q.number} exp${optNum}`);
        }
      }
    }, 15000);
  }

  it('wraps inline and display math in dir="ltr" containers without nesting redundant spans', () => {
    const md =
      'יהי <span dir="ltr">$x_1 + y_1$</span> וגם:\n\n<div dir="ltr">\n\n$$\\sum_{k=0}^n b_k$$\n\n</div>';
    const html = renderMathMarkdown(md);
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const inlineWrappers = doc.querySelectorAll('span.math-inline[dir="ltr"]');
    const displayWrappers = doc.querySelectorAll('div.math-display[dir="ltr"]');
    expect(inlineWrappers.length).toBe(1);
    expect(displayWrappers.length).toBe(1);
    expect(doc.querySelectorAll('.katex-error').length).toBe(0);
    // Ensure inline underscores weren't turned into <em>
    expect(doc.querySelectorAll('em').length).toBe(0);
  });

  it('sanitizes XSS payloads while preserving code blocks containing dollar signs', () => {
    const md = [
      'Safe `$not_math$` and',
      '',
      '```',
      '$code_block$',
      '```',
      '',
      '<script>alert(1)</script><img src=x onerror="alert(2)">',
    ].join('\n');
    const html = renderMathMarkdown(md);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).toContain('<code>$not_math$</code>');
    expect(html).toContain('$code_block$');
  });
});
