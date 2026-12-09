export type TextDirection = 'rtl' | 'ltr';
export type QuestionType = 'mcq' | 'true-false' | 'open';
export type QuizMode = 'practice' | 'exam';
export type SelfGrade = 'correct' | 'partial' | 'missed';
export type LayoutMode = 'single' | 'all';
export type CheckBehavior = 'instant' | 'confirm';
export type TextFontId =
  | 'ibm-plex'
  | 'heebo'
  | 'assistant'
  | 'rubik'
  | 'noto-sans'
  | 'frank-ruhl'
  | 'david-libre'
  | 'system';
export type MathFontId =
  | 'computer-modern'
  | 'stix-two'
  | 'cambria'
  | 'sans-math'
  | 'garamond-math'
  | 'mono-math';

export interface QuizBundle {
  kind: 'pair' | 'single';
  questionsMd: string;
  solutionsMd: string;
}

export interface QuizOption {
  originalNumber: number;
  textMarkdown: string;
  isAnchor: boolean;
}

export interface QuizSection {
  id: string;
  title: string;
  questionNumbers: number[];
}

export interface QuizQuestion {
  id: string;
  number: number;
  title: string;
  sectionId: string | null;
  sectionTitle: string | null;
  points: number | null;
  sourceTag: string | null;
  type: QuestionType;
  promptMarkdown: string;
  options: QuizOption[];
  correctOption: number | null;
  solutionMarkdown: string;
  optionExplanations: Record<number, string>;
  studyInsightMarkdown: string | null;
  rawQuestionMarkdown: string;
  rawSolutionMarkdown: string;
}

export interface ParsedQuiz {
  id: string;
  title: string;
  subtitleLines: string[];
  recommendedMinutes: number | null;
  instructionsMarkdown: string;
  direction: TextDirection;
  sections: QuizSection[];
  questions: QuizQuestion[];
}

export interface QuizSettings {
  mode: QuizMode;
  layout: LayoutMode;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  checkBehavior: CheckBehavior;
  directionOverride: 'auto' | TextDirection;
  examMinutes: number | null;
  theme: 'light' | 'dark';
  textFont: TextFontId;
  mathFont: MathFontId;
}

export interface QuizProgress {
  quizId: string;
  selectedAnswers: Record<string, number>;
  checkedQuestions: Record<string, boolean>;
  selfGrades: Record<string, SelfGrade>;
  scratchpads: Record<string, string>;
  flagged: Record<string, boolean>;
  currentIndex: number;
  shuffleSeed: number;
  elapsedSeconds: number;
  examSubmitted: boolean;
  updatedAt: number;
}

export interface RecentQuizEntry {
  quizId: string;
  title: string;
  questionCount: number;
  answeredCount: number;
  correctCount: number;
  direction: TextDirection;
  hashPayload: string;
  lastOpenedAt: number;
}
