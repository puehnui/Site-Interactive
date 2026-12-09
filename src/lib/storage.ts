import type { MathFontId, QuizProgress, QuizSettings, RecentQuizEntry, TextFontId } from './types';

const VALID_TEXT_FONTS = new Set<TextFontId>([
  'ibm-plex',
  'heebo',
  'assistant',
  'rubik',
  'noto-sans',
  'frank-ruhl',
  'david-libre',
  'system',
]);

const VALID_MATH_FONTS = new Set<MathFontId>([
  'computer-modern',
  'stix-two',
  'cambria',
  'sans-math',
  'garamond-math',
  'mono-math',
]);

const SETTINGS_KEY = 'iqs:settings';
const PROGRESS_PREFIX = 'iqs:progress:';
const RECENT_KEY = 'iqs:recent';
const MAX_RECENT_ENTRIES = 15;

export const DEFAULT_SETTINGS: QuizSettings = {
  mode: 'practice',
  layout: 'single',
  shuffleQuestions: false,
  shuffleOptions: false,
  checkBehavior: 'instant',
  directionOverride: 'auto',
  examMinutes: null,
  theme: 'light',
  textFont: 'ibm-plex',
  mathFont: 'computer-modern',
};

function getLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function safeSetItem(storage: Storage, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    // Handle QuotaExceededError by pruning oldest recent entry and retrying once
    try {
      const rawRecent = storage.getItem(RECENT_KEY);
      if (rawRecent && key !== RECENT_KEY) {
        const parsed = JSON.parse(rawRecent) as RecentQuizEntry[];
        if (Array.isArray(parsed) && parsed.length > 1) {
          storage.setItem(RECENT_KEY, JSON.stringify(parsed.slice(0, -1)));
          storage.setItem(key, value);
          return true;
        }
      }
    } catch {
      return false;
    }
    return false;
  }
}

export function loadSettings(): QuizSettings {
  const storage = getLocalStorage();
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<QuizSettings>;
    return {
      mode: parsed.mode === 'exam' ? 'exam' : 'practice',
      layout: parsed.layout === 'all' ? 'all' : 'single',
      shuffleQuestions: Boolean(parsed.shuffleQuestions),
      shuffleOptions: Boolean(parsed.shuffleOptions),
      checkBehavior: parsed.checkBehavior === 'confirm' ? 'confirm' : 'instant',
      directionOverride:
        parsed.directionOverride === 'rtl' || parsed.directionOverride === 'ltr'
          ? parsed.directionOverride
          : 'auto',
      examMinutes: typeof parsed.examMinutes === 'number' && parsed.examMinutes > 0
        ? parsed.examMinutes
        : null,
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      textFont: parsed.textFont && VALID_TEXT_FONTS.has(parsed.textFont)
        ? parsed.textFont
        : 'ibm-plex',
      mathFont: parsed.mathFont && VALID_MATH_FONTS.has(parsed.mathFont)
        ? parsed.mathFont
        : 'computer-modern',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: QuizSettings): boolean {
  const storage = getLocalStorage();
  if (!storage) return false;
  return safeSetItem(storage, SETTINGS_KEY, JSON.stringify(settings));
}

export function createEmptyProgress(quizId: string): QuizProgress {
  return {
    quizId,
    selectedAnswers: {},
    checkedQuestions: {},
    selfGrades: {},
    scratchpads: {},
    flagged: {},
    currentIndex: 0,
    shuffleSeed: Math.floor(Math.random() * 0x7fffffff) + 1,
    elapsedSeconds: 0,
    examSubmitted: false,
    updatedAt: Date.now(),
  };
}

export function loadProgress(quizId: string): QuizProgress | null {
  const storage = getLocalStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(PROGRESS_PREFIX + quizId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QuizProgress>;
    const base = createEmptyProgress(quizId);
    return {
      quizId,
      selectedAnswers:
        parsed.selectedAnswers && typeof parsed.selectedAnswers === 'object'
          ? parsed.selectedAnswers
          : base.selectedAnswers,
      checkedQuestions:
        parsed.checkedQuestions && typeof parsed.checkedQuestions === 'object'
          ? parsed.checkedQuestions
          : base.checkedQuestions,
      selfGrades:
        parsed.selfGrades && typeof parsed.selfGrades === 'object'
          ? parsed.selfGrades
          : base.selfGrades,
      scratchpads:
        parsed.scratchpads && typeof parsed.scratchpads === 'object'
          ? parsed.scratchpads
          : base.scratchpads,
      flagged:
        parsed.flagged && typeof parsed.flagged === 'object' ? parsed.flagged : base.flagged,
      currentIndex: typeof parsed.currentIndex === 'number' ? Math.max(0, parsed.currentIndex) : 0,
      shuffleSeed:
        typeof parsed.shuffleSeed === 'number' && parsed.shuffleSeed > 0
          ? parsed.shuffleSeed
          : base.shuffleSeed,
      elapsedSeconds:
        typeof parsed.elapsedSeconds === 'number' ? Math.max(0, parsed.elapsedSeconds) : 0,
      examSubmitted: Boolean(parsed.examSubmitted),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveProgress(progress: QuizProgress): boolean {
  const storage = getLocalStorage();
  if (!storage) return false;
  const payload: QuizProgress = {
    ...progress,
    updatedAt: Date.now(),
  };
  return safeSetItem(storage, PROGRESS_PREFIX + progress.quizId, JSON.stringify(payload));
}

export function resetProgress(quizId: string): void {
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(PROGRESS_PREFIX + quizId);
  } catch {
    // Ignore storage removal errors
  }
}

export function loadRecentQuizzes(): RecentQuizEntry[] {
  const storage = getLocalStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is RecentQuizEntry => {
        return (
          Boolean(entry) &&
          typeof entry.quizId === 'string' &&
          typeof entry.title === 'string' &&
          typeof entry.hashPayload === 'string'
        );
      })
      .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
      .slice(0, MAX_RECENT_ENTRIES);
  } catch {
    return [];
  }
}

export function upsertRecentQuiz(entry: RecentQuizEntry): RecentQuizEntry[] {
  const existing = loadRecentQuizzes().filter((item) => item.quizId !== entry.quizId);
  const next = [entry, ...existing]
    .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
    .slice(0, MAX_RECENT_ENTRIES);

  const storage = getLocalStorage();
  if (storage) {
    // Try saving; on QuotaExceededError, shrink list until it fits or give up silently
    for (let limit = next.length; limit >= 1; limit--) {
      if (safeSetItem(storage, RECENT_KEY, JSON.stringify(next.slice(0, limit)))) {
        break;
      }
    }
  }
  return next;
}

export function removeRecentQuiz(quizId: string): RecentQuizEntry[] {
  const next = loadRecentQuizzes().filter((item) => item.quizId !== quizId);
  const storage = getLocalStorage();
  if (storage) {
    safeSetItem(storage, RECENT_KEY, JSON.stringify(next));
  }
  return next;
}
