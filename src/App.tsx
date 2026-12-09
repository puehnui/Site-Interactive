import { useState, useEffect, useMemo, useCallback } from 'react';
import type {
  ParsedQuiz,
  QuizMode,
  QuizProgress,
  QuizSettings,
  SelfGrade,
  TextDirection,
} from './lib/types';
import { computeQuizId, decodeBundle } from './lib/codec';
import { getOrderedOptions, getOrderedQuestions, parseQuiz } from './lib/parser';
import { formatCopyForAi, copyTextToClipboard } from './lib/copyForAi';
import {
  createEmptyProgress,
  loadProgress,
  loadSettings,
  resetProgress,
  saveProgress,
  saveSettings,
  upsertRecentQuiz,
} from './lib/storage';
import { MathMarkdown } from './components/MathMarkdown';
import { LandingView } from './components/LandingView';
import { TopBar } from './components/TopBar';
import { QuestionNavigator, type NavStatusFilter } from './components/QuestionNavigator';
import { QuestionCard } from './components/QuestionCard';
import { SettingsDrawer } from './components/SettingsDrawer';
import { SummaryView, isQuestionWrongOrMissed } from './components/SummaryView';

type LoadedRoute =
  | { status: 'landing' }
  | { status: 'error'; message: string; rawHash: string }
  | { status: 'quiz'; quiz: ParsedQuiz; payload: string };

function resolveRouteFromHash(rawHash: string): LoadedRoute {
  const cleaned = rawHash.replace(/^#/, '').trim();
  if (!cleaned) {
    return { status: 'landing' };
  }
  try {
    const bundle = decodeBundle(rawHash);
    const payload =
      cleaned.startsWith('v2.') || cleaned.startsWith('v1.') || cleaned.startsWith('?d=')
        ? cleaned
        : `v1.${cleaned}`;
    const quizId = computeQuizId(payload);
    const quiz = parseQuiz(bundle, quizId);
    if (quiz.questions.length === 0) {
      return {
        status: 'error',
        message: 'The decoded Markdown contained 0 recognizable questions (expected ### שאלה N or ### Question N headings).',
        rawHash,
      };
    }
    return { status: 'quiz', quiz, payload };
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Invalid or corrupted quiz link payload.',
      rawHash,
    };
  }
}

export default function App() {
  const [settings, setSettings] = useState<QuizSettings>(() => loadSettings());
  const [route, setRoute] = useState<LoadedRoute>(() => resolveRouteFromHash(window.location.hash));
  const [progress, setProgress] = useState<QuizProgress | null>(() => {
    const initial = resolveRouteFromHash(window.location.hash);
    return initial.status === 'quiz'
      ? loadProgress(initial.quiz.id) ?? createEmptyProgress(initial.quiz.id)
      : null;
  });

  const [viewMode, setViewMode] = useState<'quiz' | 'summary'>('quiz');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<NavStatusFilter>('all');
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [copyFeedbackTick, setCopyFeedbackTick] = useState<{ qId: string; tick: number }>({
    qId: '',
    tick: 0,
  });

  // Sync theme & typography attributes on <html> without transition flash
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme-switching', 'true');
    root.setAttribute('data-theme', settings.theme);
    void root.offsetHeight;
    root.removeAttribute('data-theme-switching');
  }, [settings.theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-text-font', settings.textFont);
    root.setAttribute('data-math-font', settings.mathFont);
  }, [settings.textFont, settings.mathFont]);

  // Effective direction & <html dir/lang>
  const effectiveDirection: TextDirection = useMemo(() => {
    if (route.status !== 'quiz') return 'rtl';
    if (settings.directionOverride !== 'auto') return settings.directionOverride;
    return route.quiz.direction;
  }, [route, settings.directionOverride]);

  useEffect(() => {
    document.documentElement.setAttribute('dir', effectiveDirection);
    document.documentElement.setAttribute('lang', effectiveDirection === 'rtl' ? 'he' : 'en');
  }, [effectiveDirection]);

  // Listen to URL hash changes
  useEffect(() => {
    const handleHashChange = () => {
      const nextRoute = resolveRouteFromHash(window.location.hash);
      setRoute(nextRoute);
      setViewMode('quiz');
      setStatusFilter('all');
      setSectionFilter('all');
      setInstructionsOpen(false);
      setMobileNavOpen(false);
      if (nextRoute.status === 'quiz') {
        setProgress(loadProgress(nextRoute.quiz.id) ?? createEmptyProgress(nextRoute.quiz.id));
        setTimerRunning(settings.mode === 'exam');
      } else {
        setProgress(null);
        setTimerRunning(false);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [settings.mode]);

  // Persist settings
  const updateSettings = useCallback((patch: Partial<QuizSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  // Persist progress & recent quiz stats whenever progress changes
  useEffect(() => {
    if (route.status !== 'quiz' || !progress) return;
    saveProgress(progress);

    const answeredCount = route.quiz.questions.filter((q) => {
      if (q.type === 'mcq') return progress.selectedAnswers[q.id] !== undefined;
      return Boolean(progress.selfGrades[q.id]) || Boolean(progress.scratchpads[q.id]?.trim());
    }).length;

    const correctCount = route.quiz.questions.filter((q) => {
      if (q.type === 'mcq') {
        return q.correctOption !== null && progress.selectedAnswers[q.id] === q.correctOption;
      }
      return progress.selfGrades[q.id] === 'correct';
    }).length;

    upsertRecentQuiz({
      quizId: route.quiz.id,
      title: route.quiz.title,
      questionCount: route.quiz.questions.length,
      answeredCount,
      correctCount,
      direction: route.quiz.direction,
      hashPayload: route.payload,
      lastOpenedAt: Date.now(),
    });
  }, [route, progress]);

  // Elapsed timer tick (runs in exam when timerRunning, or quietly in practice while on quiz view)
  useEffect(() => {
    if (route.status !== 'quiz' || !progress || viewMode !== 'quiz') return;
    if (settings.mode === 'exam' && (progress.examSubmitted || !timerRunning)) return;

    const interval = window.setInterval(() => {
      setProgress((prev) => (prev ? { ...prev, elapsedSeconds: prev.elapsedSeconds + 1 } : prev));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [route.status, progress?.examSubmitted, settings.mode, timerRunning, viewMode]);

  const orderedQuestions = useMemo(() => {
    if (route.status !== 'quiz' || !progress) return [];
    return getOrderedQuestions(route.quiz.questions, settings.shuffleQuestions, progress.shuffleSeed);
  }, [route, settings.shuffleQuestions, progress?.shuffleSeed]);

  const safeCurrentIndex = useMemo(() => {
    if (!progress || orderedQuestions.length === 0) return 0;
    return Math.min(Math.max(0, progress.currentIndex), orderedQuestions.length - 1);
  }, [progress, orderedQuestions.length]);

  const activeQuestion = orderedQuestions[safeCurrentIndex] ?? null;

  const handleSelectMcqOption = useCallback(
    (questionId: string, originalNumber: number, checkImmediately: boolean) => {
      setProgress((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          selectedAnswers: { ...prev.selectedAnswers, [questionId]: originalNumber },
          checkedQuestions: checkImmediately
            ? { ...prev.checkedQuestions, [questionId]: true }
            : prev.checkedQuestions,
          updatedAt: Date.now(),
        };
      });
    },
    []
  );

  const handleCheckQuestion = useCallback((questionId: string) => {
    setProgress((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        checkedQuestions: { ...prev.checkedQuestions, [questionId]: true },
        updatedAt: Date.now(),
      };
    });
  }, []);

  const handleUpdateScratchpad = useCallback((questionId: string, text: string) => {
    setProgress((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        scratchpads: { ...prev.scratchpads, [questionId]: text },
        updatedAt: Date.now(),
      };
    });
  }, []);

  const handleSetSelfGrade = useCallback((questionId: string, grade: SelfGrade) => {
    setProgress((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        selfGrades: { ...prev.selfGrades, [questionId]: grade },
        updatedAt: Date.now(),
      };
    });
  }, []);

  const handleToggleFlag = useCallback((questionId: string) => {
    setProgress((prev) => {
      if (!prev) return prev;
      const nextFlagged = { ...prev.flagged };
      if (nextFlagged[questionId]) {
        delete nextFlagged[questionId];
      } else {
        nextFlagged[questionId] = true;
      }
      return {
        ...prev,
        flagged: nextFlagged,
        updatedAt: Date.now(),
      };
    });
  }, []);

  const handleSetIndex = useCallback((index: number) => {
    setProgress((prev) => (prev ? { ...prev, currentIndex: index, updatedAt: Date.now() } : prev));
  }, []);

  const handleFinishOrSummary = useCallback(() => {
    if (settings.mode === 'exam') {
      setProgress((prev) => (prev ? { ...prev, examSubmitted: true, updatedAt: Date.now() } : prev));
      setTimerRunning(false);
    }
    setViewMode('summary');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [settings.mode]);

  // Global keyboard shortcuts (disabled inside inputs/textareas/selects)
  useEffect(() => {
    if (route.status !== 'quiz' || !progress) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        if (mobileNavOpen) setMobileNavOpen(false);
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || settingsOpen || mobileNavOpen) return;

      if (viewMode !== 'quiz' || !activeQuestion) return;

      // 1-6 option shortcuts for MCQ
      if (/^[1-6]$/.test(e.key) && activeQuestion.type === 'mcq') {
        const idx = Number.parseInt(e.key, 10) - 1;
        const opts = getOrderedOptions(
          activeQuestion.options,
          settings.shuffleOptions,
          progress.shuffleSeed,
          activeQuestion.number
        );
        if (idx >= 0 && idx < opts.length) {
          const lockedInExam = settings.mode === 'exam' && progress.examSubmitted;
          if (!lockedInExam) {
            e.preventDefault();
            handleSelectMcqOption(
              activeQuestion.id,
              opts[idx].originalNumber,
              settings.mode === 'practice' && settings.checkBehavior === 'instant'
            );
          }
        }
        return;
      }

      if (e.key === 'Enter' && settings.mode === 'practice') {
        if (
          activeQuestion.type === 'mcq' &&
          settings.checkBehavior === 'confirm' &&
          progress.selectedAnswers[activeQuestion.id] !== undefined &&
          !progress.checkedQuestions[activeQuestion.id]
        ) {
          e.preventDefault();
          handleCheckQuestion(activeQuestion.id);
        } else if (activeQuestion.type !== 'mcq' && !progress.checkedQuestions[activeQuestion.id]) {
          e.preventDefault();
          handleCheckQuestion(activeQuestion.id);
        }
        return;
      }

      // Direction-aware ArrowLeft / ArrowRight
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const isNext =
          effectiveDirection === 'rtl' ? e.key === 'ArrowLeft' : e.key === 'ArrowRight';
        if (isNext) {
          if (safeCurrentIndex < orderedQuestions.length - 1) {
            handleSetIndex(safeCurrentIndex + 1);
          }
        } else {
          if (safeCurrentIndex > 0) {
            handleSetIndex(safeCurrentIndex - 1);
          }
        }
        return;
      }

      if (e.code === 'KeyF' || e.key.toLowerCase() === 'f') {
        e.preventDefault();
        handleToggleFlag(activeQuestion.id);
        return;
      }

      if (e.code === 'KeyC' || e.key.toLowerCase() === 'c') {
        e.preventDefault();
        const isRevealed =
          settings.mode === 'exam'
            ? progress.examSubmitted
            : Boolean(progress.checkedQuestions[activeQuestion.id]);
        const text = formatCopyForAi({
          question: activeQuestion,
          direction: effectiveDirection,
          variant: 'smart',
          chosenOption: progress.selectedAnswers[activeQuestion.id],
          isRevealed,
        });
        void copyTextToClipboard(text).then((ok) => {
          if (ok) {
            setCopyFeedbackTick((prev) => ({ qId: activeQuestion.id, tick: prev.tick + 1 }));
          }
        });
        return;
      }

      if (e.code === 'KeyS' || e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleFinishOrSummary();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    route.status,
    progress,
    settingsOpen,
    mobileNavOpen,
    viewMode,
    activeQuestion,
    settings.shuffleOptions,
    settings.mode,
    settings.checkBehavior,
    effectiveDirection,
    safeCurrentIndex,
    orderedQuestions.length,
    handleSelectMcqOption,
    handleCheckQuestion,
    handleSetIndex,
    handleToggleFlag,
    handleFinishOrSummary,
  ]);

  const handleStartQuiz = (encodedPayload: string) => {
    const targetHash = encodedPayload.startsWith('#') ? encodedPayload : `#${encodedPayload}`;
    window.location.hash = targetHash;
  };

  const handleBackToLoader = () => {
    window.location.hash = '';
  };

  if (route.status === 'landing') {
    return (
      <LandingView
        theme={settings.theme}
        onToggleTheme={() => updateSettings({ theme: settings.theme === 'light' ? 'dark' : 'light' })}
        onStartQuiz={handleStartQuiz}
      />
    );
  }

  if (route.status === 'error') {
    return (
      <main className="landing" dir="rtl" lang="he">
        <section className="paper-sheet" role="alert">
          <h1 style={{ fontSize: '1.5rem' }}>שגיאה בטעינת הקישור / Failed to Load Quiz</h1>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            הקישור שנפתח פגום, חתוך, או אינו מכיל מבנה תקין של שאלון.
          </p>
          <div className="verdict-banner verdict-banner--wrong" dir="ltr">
            {route.message}
          </div>
          <div>
            <button type="button" className="btn btn-primary" onClick={handleBackToLoader}>
              חזרה למסך הטעינה / Back to Loader
            </button>
          </div>
        </section>
      </main>
    );
  }

  const { quiz } = route;
  const activeProgress = progress ?? createEmptyProgress(quiz.id);
  const isRtl = effectiveDirection === 'rtl';
  const defaultExamMinutes = quiz.recommendedMinutes ?? 60;
  const activeExamMinutes = settings.examMinutes ?? defaultExamMinutes;

  const handleChangeMode = (nextMode: QuizMode) => {
    updateSettings({ mode: nextMode });
    if (nextMode === 'exam' && !activeProgress.examSubmitted) {
      setTimerRunning(true);
    } else {
      setTimerRunning(false);
    }
  };

  const handleReshuffleNow = () => {
    setProgress((prev) =>
      prev
        ? {
            ...prev,
            shuffleSeed: Math.floor(Math.random() * 1_000_000_000),
            currentIndex: 0,
            updatedAt: Date.now(),
          }
        : prev
    );
  };

  const handleResetProgress = () => {
    resetProgress(quiz.id);
    const fresh = createEmptyProgress(quiz.id);
    setProgress(fresh);
    setStatusFilter('all');
    setSectionFilter('all');
    setViewMode('quiz');
    setTimerRunning(settings.mode === 'exam');
  };

  const handleRetryWrong = () => {
    const firstWrongIdx = orderedQuestions.findIndex((q) =>
      isQuestionWrongOrMissed(q, activeProgress)
    );
    if (firstWrongIdx >= 0) {
      handleSetIndex(firstWrongIdx);
    }
    setStatusFilter('wrong');
    setViewMode('quiz');
  };

  return (
    <>
      <TopBar
        title={quiz.title}
        direction={effectiveDirection}
        mode={settings.mode}
        theme={settings.theme}
        examMinutes={activeExamMinutes}
        elapsedSeconds={activeProgress.elapsedSeconds}
        timerRunning={timerRunning}
        examSubmitted={activeProgress.examSubmitted}
        currentNumber={activeQuestion?.number ?? 1}
        totalQuestions={orderedQuestions.length}
        onBackToLoader={handleBackToLoader}
        onChangeMode={handleChangeMode}
        onToggleTimer={() => setTimerRunning((v) => !v)}
        onResetTimer={() => {
          setTimerRunning(false);
          setProgress((prev) => (prev ? { ...prev, elapsedSeconds: 0 } : prev));
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleTheme={() =>
          updateSettings({ theme: settings.theme === 'light' ? 'dark' : 'light' })
        }
        onOpenMobileNav={() => setMobileNavOpen(true)}
      />

      {viewMode === 'summary' ? (
        <SummaryView
          quiz={quiz}
          progress={activeProgress}
          direction={effectiveDirection}
          onReviewAnswers={() => {
            if (settings.mode === 'exam' && !activeProgress.examSubmitted) {
              setProgress((prev) => (prev ? { ...prev, examSubmitted: true } : prev));
            }
            setViewMode('quiz');
          }}
          onRetryWrong={handleRetryWrong}
          onRestartTest={handleResetProgress}
        />
      ) : (
        <main className="workspace">
          <QuestionNavigator
            questions={orderedQuestions}
            sections={quiz.sections}
            progress={activeProgress}
            mode={settings.mode}
            direction={effectiveDirection}
            currentIndex={safeCurrentIndex}
            statusFilter={statusFilter}
            sectionFilter={sectionFilter}
            mobileOpen={mobileNavOpen}
            onCloseMobile={() => setMobileNavOpen(false)}
            onSelectIndex={(idx) => {
              handleSetIndex(idx);
              if (settings.layout === 'all') {
                const targetQ = orderedQuestions[idx];
                if (targetQ) {
                  document.getElementById(`q-anchor-${targetQ.id}`)?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start',
                  });
                }
              }
            }}
            onChangeStatusFilter={setStatusFilter}
            onChangeSectionFilter={setSectionFilter}
          />

          <div className="workspace__main">
            {(quiz.subtitleLines.length > 0 || quiz.instructionsMarkdown.trim()) && (
              <section className="quiz-header-card">
                <h2 className="quiz-header-card__title">{quiz.title}</h2>
                {quiz.subtitleLines.length > 0 && (
                  <div className="quiz-header-card__meta">
                    {quiz.subtitleLines.map((line, i) => (
                      <span key={i}>
                        <MathMarkdown markdown={line} inline />
                      </span>
                    ))}
                  </div>
                )}
                {quiz.instructionsMarkdown.trim() && (
                  <>
                    <button
                      type="button"
                      className="quiz-instructions-toggle"
                      aria-expanded={instructionsOpen}
                      onClick={() => setInstructionsOpen((v) => !v)}
                    >
                      {instructionsOpen
                        ? isRtl
                          ? 'הסתר הנחיות ומוסכמות ▴'
                          : 'Hide Instructions ▴'
                        : isRtl
                        ? 'הצג הנחיות ומוסכמות ▾'
                        : 'Show Instructions ▾'}
                    </button>
                    {instructionsOpen && (
                      <div className="quiz-instructions-body">
                        <MathMarkdown markdown={quiz.instructionsMarkdown} />
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {settings.layout === 'single' ? (
              activeQuestion && (
                <QuestionCard
                  question={activeQuestion}
                  displayIndex={safeCurrentIndex}
                  totalQuestions={orderedQuestions.length}
                  direction={effectiveDirection}
                  settings={settings}
                  progress={activeProgress}
                  showNavFooter={true}
                  externalCopyTick={
                    copyFeedbackTick.qId === activeQuestion.id ? copyFeedbackTick.tick : 0
                  }
                  onSelectMcqOption={handleSelectMcqOption}
                  onCheckQuestion={handleCheckQuestion}
                  onUpdateScratchpad={handleUpdateScratchpad}
                  onSetSelfGrade={handleSetSelfGrade}
                  onToggleFlag={handleToggleFlag}
                  onPrev={() => handleSetIndex(Math.max(0, safeCurrentIndex - 1))}
                  onNext={() =>
                    handleSetIndex(Math.min(orderedQuestions.length - 1, safeCurrentIndex + 1))
                  }
                  onFinishOrSummary={handleFinishOrSummary}
                />
              )
            ) : (
              <>
                {orderedQuestions.map((q, idx) => (
                  <div key={q.id} id={`q-anchor-${q.id}`}>
                    <QuestionCard
                      question={q}
                      displayIndex={idx}
                      totalQuestions={orderedQuestions.length}
                      direction={effectiveDirection}
                      settings={settings}
                      progress={activeProgress}
                      showNavFooter={false}
                      externalCopyTick={copyFeedbackTick.qId === q.id ? copyFeedbackTick.tick : 0}
                      onSelectMcqOption={handleSelectMcqOption}
                      onCheckQuestion={handleCheckQuestion}
                      onUpdateScratchpad={handleUpdateScratchpad}
                      onSetSelfGrade={handleSetSelfGrade}
                      onToggleFlag={handleToggleFlag}
                      onPrev={() => handleSetIndex(Math.max(0, idx - 1))}
                      onNext={() => handleSetIndex(Math.min(orderedQuestions.length - 1, idx + 1))}
                      onFinishOrSummary={handleFinishOrSummary}
                    />
                  </div>
                ))}
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-primary" onClick={handleFinishOrSummary}>
                    {settings.mode === 'exam' && !activeProgress.examSubmitted
                      ? isRtl
                        ? 'הגש מבחן וצפה בסיכום'
                        : 'Submit Exam & Summary'
                      : isRtl
                      ? 'סיכום וביצועים'
                      : 'Finish & Summary'}
                  </button>
                </div>
              </>
            )}
          </div>
        </main>
      )}

      <SettingsDrawer
        open={settingsOpen}
        settings={settings}
        effectiveDirection={effectiveDirection}
        defaultExamMinutes={defaultExamMinutes}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={updateSettings}
        onReshuffleNow={handleReshuffleNow}
        onResetProgress={handleResetProgress}
      />
    </>
  );
}
