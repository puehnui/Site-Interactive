import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getOrderedOptions, getOrderedQuestions, parseQuiz } from '../parser';
import type { QuizBundle, QuizOption } from '../types';

const PRACTICE_SESSIONS_DIR = path.resolve(
  __dirname,
  '../../../../Discrete-Structures-Study-Skill/Practice_Sessions',
);

function loadSessionBundle(folderName: string): QuizBundle {
  const dir = path.join(PRACTICE_SESSIONS_DIR, folderName);
  return {
    kind: 'pair',
    questionsMd: fs.readFileSync(path.join(dir, 'Questions.md'), 'utf-8'),
    solutionsMd: fs.readFileSync(path.join(dir, 'Solutions.md'), 'utf-8'),
  };
}

const EXPECTED_SESSIONS: Array<{
  folder: string;
  totalQuestions: number;
  mcqCount: number;
  tfCount: number;
  openCount: number;
  minSections: number;
}> = [
  {
    folder: 'Past_Exams_Eulerian_and_Hamiltonian',
    totalQuestions: 3,
    mcqCount: 1,
    tfCount: 1,
    openCount: 1,
    minSections: 0,
  },
  {
    folder: 'Past_Exams_Quiz_1_MCQs',
    totalQuestions: 6,
    mcqCount: 6,
    tfCount: 0,
    openCount: 0,
    minSections: 0,
  },
  {
    folder: 'Past_Exams_Quiz_2_MCQs',
    totalQuestions: 7,
    mcqCount: 2,
    tfCount: 5,
    openCount: 0,
    minSections: 2,
  },
  {
    folder: 'Quiz_1_20_Hard_MCQ_Simulation',
    totalQuestions: 20,
    mcqCount: 20,
    tfCount: 0,
    openCount: 0,
    minSections: 4,
  },
  {
    folder: 'Quiz_1_Full_Simulation',
    totalQuestions: 6,
    mcqCount: 5,
    tfCount: 0,
    openCount: 1,
    minSections: 2,
  },
  {
    folder: 'Quiz_1_Plus_Euler_Hamilton_20_MCQ',
    totalQuestions: 20,
    mcqCount: 20,
    tfCount: 0,
    openCount: 0,
    minSections: 3,
  },
  {
    folder: 'Quiz_2_Creative_MCQ_Simulation',
    totalQuestions: 15,
    mcqCount: 15,
    tfCount: 0,
    openCount: 0,
    minSections: 3,
  },
  {
    folder: 'Quiz_2_Mastery_18_Creative_MCQs',
    totalQuestions: 18,
    mcqCount: 18,
    tfCount: 0,
    openCount: 0,
    minSections: 3,
  },
];

describe('parser across all 8 Practice_Sessions folders', () => {
  for (const spec of EXPECTED_SESSIONS) {
    it(`parses ${spec.folder} with exact counts and 100% MCQ answers`, () => {
      const bundle = loadSessionBundle(spec.folder);
      const quiz = parseQuiz(bundle, spec.folder);

      expect(quiz.direction).toBe('rtl');
      expect(quiz.questions).toHaveLength(spec.totalQuestions);
      expect(quiz.sections.length).toBeGreaterThanOrEqual(spec.minSections);

      const mcqs = quiz.questions.filter((q) => q.type === 'mcq');
      const tfs = quiz.questions.filter((q) => q.type === 'true-false');
      const opens = quiz.questions.filter((q) => q.type === 'open');

      expect(mcqs).toHaveLength(spec.mcqCount);
      expect(tfs).toHaveLength(spec.tfCount);
      expect(opens).toHaveLength(spec.openCount);

      for (const q of mcqs) {
        expect(q.options.length).toBeGreaterThanOrEqual(3);
        expect(q.correctOption).not.toBeNull();
        expect(q.options.some((o) => o.originalNumber === q.correctOption)).toBe(true);
      }

      for (const q of quiz.questions) {
        expect(q.promptMarkdown.length).toBeGreaterThan(10);
        expect(q.solutionMarkdown.length).toBeGreaterThan(10);
      }
    });
  }

  it('merges Quiz_1_Full_Simulation Q6 sub-sections and detects 90 recommendedMinutes', () => {
    const quiz = parseQuiz(loadSessionBundle('Quiz_1_Full_Simulation'), 'q1-full');
    expect(quiz.recommendedMinutes).toBe(90);
    expect(quiz.instructionsMarkdown).toContain('חלק א');

    const q6 = quiz.questions.find((q) => q.number === 6);
    expect(q6).toBeDefined();
    expect(q6?.type).toBe('open');
    expect(q6?.points).toBe(25);
    expect(q6?.options).toHaveLength(0);
    expect(q6?.solutionMarkdown).toContain('סעיף 1');
    expect(q6?.solutionMarkdown).toContain('סעיף 2');
  });

  it('keeps ### הנחיות ומוסכמות out of questions and extracts study insights', () => {
    const quiz = parseQuiz(loadSessionBundle('Quiz_2_Mastery_18_Creative_MCQs'), 'q2-mastery');
    expect(quiz.recommendedMinutes).toBe(120);
    expect(quiz.instructionsMarkdown).toContain('הנחיות ומוסכמות');
    expect(quiz.questions[0].number).toBe(1);

    const q1 = quiz.questions[0];
    expect(q1.studyInsightMarkdown).toContain('מולטי-גרף');
    expect(q1.solutionMarkdown).not.toContain('תובנת לימוד:');
    expect(q1.optionExplanations[2]).toContain('גרף כפה');
    expect(q1.optionExplanations[3]).toContain('K_4');
  });

  it('extracts multi-option explanations like "אפשרויות 2, 3, 4 שגויות"', () => {
    const quiz = parseQuiz(loadSessionBundle('Past_Exams_Quiz_1_MCQs'), 'past-q1');
    const q2 = quiz.questions.find((q) => q.number === 2);
    expect(q2?.optionExplanations[1]).toBeDefined();
    expect(q2?.optionExplanations[2]).toBeDefined();
    expect(q2?.optionExplanations[3]).toBeDefined();
    expect(q2?.optionExplanations[4]).toBeDefined();
    expect(q2?.optionExplanations[5]).toBeDefined();
  });

  it('supports single combined .md bundles, A-F options, and LTR detection', () => {
    const singleMd = [
      '# Graph Theory Practice',
      '**Duration:** 45 minutes',
      '',
      '### Question 1 (10 pts)',
      'Which graph is planar?',
      'A. $K_5$',
      'B. $K_{3,3}$',
      'C. $K_4$',
      'D. None of the above.',
      '',
      '# Solutions',
      '### Question 1',
      '**Correct Answer: C**',
      'Option C ($K_4$) is planar.',
    ].join('\n');

    const quiz = parseQuiz({ kind: 'single', questionsMd: singleMd, solutionsMd: '' }, 'single-1');
    expect(quiz.direction).toBe('ltr');
    expect(quiz.recommendedMinutes).toBe(45);
    expect(quiz.questions).toHaveLength(1);
    expect(quiz.questions[0].type).toBe('mcq');
    expect(quiz.questions[0].correctOption).toBe(3);
    expect(quiz.questions[0].options[3].isAnchor).toBe(true);
  });

  it('shuffles questions deterministically and pins anchor options at the end', () => {
    const options: QuizOption[] = [
      { originalNumber: 1, textMarkdown: 'First', isAnchor: false },
      { originalNumber: 2, textMarkdown: 'Second', isAnchor: false },
      { originalNumber: 3, textMarkdown: 'Third', isAnchor: false },
      { originalNumber: 4, textMarkdown: 'Fourth', isAnchor: false },
      { originalNumber: 5, textMarkdown: 'אף אחת מהתשובות אינה נכונה.', isAnchor: true },
    ];

    const s1 = getOrderedOptions(options, true, 12345, 1);
    const s2 = getOrderedOptions(options, true, 12345, 1);
    expect(s1).toEqual(s2);
    expect(s1[4].originalNumber).toBe(5);
    expect(s1[4].isAnchor).toBe(true);
    expect(getOrderedOptions(options, false, 12345, 1)).toEqual(options);

    const quiz = parseQuiz(loadSessionBundle('Quiz_1_20_Hard_MCQ_Simulation'), 'q1-20');
    const qOrd1 = getOrderedQuestions(quiz.questions, true, 99);
    const qOrd2 = getOrderedQuestions(quiz.questions, true, 99);
    expect(qOrd1.map((q) => q.number)).toEqual(qOrd2.map((q) => q.number));
    expect(qOrd1.map((q) => q.number)).not.toEqual(quiz.questions.map((q) => q.number));
  });
});
