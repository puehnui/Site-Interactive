import { describe, expect, it, vi } from 'vitest';
import { copyTextToClipboard, formatCopyForAi } from '../copyForAi';
import {
  createEmptyProgress,
  DEFAULT_SETTINGS,
  loadProgress,
  loadRecentQuizzes,
  loadSettings,
  removeRecentQuiz,
  resetProgress,
  saveProgress,
  saveSettings,
  upsertRecentQuiz,
} from '../storage';
import type { QuizQuestion } from '../types';

const SAMPLE_QUESTION: QuizQuestion = {
  id: 'q-1',
  number: 1,
  title: 'מעגלי אוילר',
  sectionId: 'section-1',
  sectionTitle: 'חלק א',
  points: 5,
  sourceTag: 'תרגיל בית 5',
  type: 'mcq',
  promptMarkdown: 'יהי <span dir="ltr">$G = (V, E)$</span> גרף.\n<div dir="ltr">\n\n$$|E| \\le 3n - 6$$\n\n</div>',
  options: [
    { originalNumber: 1, textMarkdown: '<span dir="ltr">$n = 6$</span>', isAnchor: false },
    { originalNumber: 2, textMarkdown: 'אף אחת מהאפשרויות', isAnchor: true },
  ],
  correctOption: 1,
  solutionMarkdown: 'ההוכחה מבוססת על <span dir="ltr">$2|E| \\ge 4n$</span>.',
  optionExplanations: {},
  studyInsightMarkdown: 'שימו לב ל-<span dir="ltr">$\\delta(G)$</span>.',
  rawQuestionMarkdown: '',
  rawSolutionMarkdown: '',
};

describe('copyForAi', () => {
  it('strips <span dir="ltr"> and <div dir="ltr"> wrappers cleanly in all variants', () => {
    const qOnly = formatCopyForAi({
      question: SAMPLE_QUESTION,
      direction: 'rtl',
      variant: 'question-only',
    });
    expect(qOnly).not.toContain('<span');
    expect(qOnly).not.toContain('<div');
    expect(qOnly).toContain('$G = (V, E)$');
    expect(qOnly).toContain('$$|E| \\le 3n - 6$$');
    expect(qOnly).not.toContain('הפתרון הרשמי');

    const smartUnrevealed = formatCopyForAi({
      question: SAMPLE_QUESTION,
      direction: 'rtl',
      variant: 'smart',
      chosenOption: 2,
      isRevealed: false,
    });
    expect(smartUnrevealed).toContain('אפשרות 2');
    expect(smartUnrevealed).not.toContain('הפתרון הרשמי');

    const smartRevealed = formatCopyForAi({
      question: SAMPLE_QUESTION,
      direction: 'rtl',
      variant: 'smart',
      chosenOption: 1,
      isRevealed: true,
    });
    expect(smartRevealed).toContain('הפתרון הרשמי');
    expect(smartRevealed).toContain('תובנת לימוד');
    expect(smartRevealed).not.toContain('<span');
  });

  it('supports English LTR prompts and clipboard fallback', async () => {
    const ltrPrompt = formatCopyForAi({
      question: SAMPLE_QUESTION,
      direction: 'ltr',
      variant: 'tutor-prompt',
      chosenOption: 1,
    });
    expect(ltrPrompt).toContain('Question 1');
    expect(ltrPrompt).toContain('Option 1');

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    expect(await copyTextToClipboard('hello')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });
});

describe('storage', () => {
  it('saves and loads settings, progress, and recent quizzes (capped at 15)', () => {
    localStorage.clear();
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);

    saveSettings({
      ...DEFAULT_SETTINGS,
      theme: 'dark',
      shuffleOptions: true,
      textFont: 'ibm-plex',
      mathFont: 'stix-two',
    });
    expect(loadSettings().theme).toBe('dark');
    expect(loadSettings().shuffleOptions).toBe(true);
    expect(loadSettings().textFont).toBe('ibm-plex');
    expect(loadSettings().mathFont).toBe('stix-two');

    localStorage.setItem(
      'iqs:settings',
      JSON.stringify({ textFont: 'unknown-font', mathFont: 'unknown-math' })
    );
    expect(loadSettings().textFont).toBe('heebo');
    expect(loadSettings().mathFont).toBe('computer-modern');

    const progress = createEmptyProgress('quiz-abc');
    progress.selectedAnswers['q-1'] = 2;
    saveProgress(progress);
    expect(loadProgress('quiz-abc')?.selectedAnswers['q-1']).toBe(2);

    resetProgress('quiz-abc');
    expect(loadProgress('quiz-abc')).toBeNull();

    for (let i = 1; i <= 20; i++) {
      upsertRecentQuiz({
        quizId: `q-${i}`,
        title: `Quiz ${i}`,
        questionCount: 10,
        answeredCount: i % 10,
        correctCount: i % 5,
        direction: 'rtl',
        hashPayload: `v1.payload${i}`,
        lastOpenedAt: 1000 + i,
      });
    }
    const recents = loadRecentQuizzes();
    expect(recents).toHaveLength(15);
    expect(recents[0].quizId).toBe('q-20');

    removeRecentQuiz('q-20');
    expect(loadRecentQuizzes()).toHaveLength(14);
  });

  it('handles QuotaExceededError gracefully without throwing', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    });
    const ok = saveProgress(createEmptyProgress('q-quota'));
    expect(ok).toBe(false);
    spy.mockRestore();
  });
});
