import type { QuizMode, TextDirection } from '../lib/types';

interface TopBarProps {
  title: string;
  direction: TextDirection;
  mode: QuizMode;
  theme: 'light' | 'dark';
  examMinutes: number;
  elapsedSeconds: number;
  timerRunning: boolean;
  examSubmitted: boolean;
  currentNumber: number;
  totalQuestions: number;
  onBackToLoader: () => void;
  onChangeMode: (mode: QuizMode) => void;
  onToggleTimer: () => void;
  onResetTimer: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onOpenMobileNav: () => void;
}

function formatClock(totalSeconds: number): string {
  const abs = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${mm}:${ss}`;
  return `${mm}:${ss}`;
}

export function TopBar({
  title,
  direction,
  mode,
  theme,
  examMinutes,
  elapsedSeconds,
  timerRunning,
  examSubmitted,
  currentNumber,
  totalQuestions,
  onBackToLoader,
  onChangeMode,
  onToggleTimer,
  onResetTimer,
  onOpenSettings,
  onToggleTheme,
  onOpenMobileNav,
}: TopBarProps) {
  const isRtl = direction === 'rtl';
  const totalBudgetSeconds = Math.max(1, examMinutes) * 60;
  const remainingSeconds = totalBudgetSeconds - elapsedSeconds;
  const isExpired = mode === 'exam' && !examSubmitted && remainingSeconds <= 0;
  const isWarn = mode === 'exam' && !examSubmitted && remainingSeconds > 0 && remainingSeconds <= 300;

  return (
    <header className="topbar">
      <div className="topbar__inner">
        <div className="topbar__start">
          <button
            type="button"
            className="btn btn-sm topbar__nav-toggle"
            onClick={onOpenMobileNav}
            aria-label={isRtl ? 'פתח מפת שאלות' : 'Open question navigator'}
          >
            <span className="font-mono">
              {currentNumber}/{totalQuestions}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-subtle"
            onClick={onBackToLoader}
            title={isRtl ? 'חזרה למסך הטעינה' : 'Back to Loader'}
          >
            {isRtl ? 'טעינת בוחן' : 'Loader'}
          </button>

          <h1 className="topbar__title" title={title}>
            {title}
          </h1>
        </div>

        <div className="topbar__end">
          <div className="segmented" role="group" aria-label={isRtl ? 'מצב עבודה' : 'Quiz mode'}>
            <button
              type="button"
              aria-pressed={mode === 'practice'}
              className={`segmented__item ${mode === 'practice' ? 'is-active' : ''}`}
              onClick={() => onChangeMode('practice')}
            >
              {isRtl ? 'תרגול' : 'Practice'}
            </button>
            <button
              type="button"
              aria-pressed={mode === 'exam'}
              className={`segmented__item ${mode === 'exam' ? 'is-active' : ''}`}
              onClick={() => onChangeMode('exam')}
            >
              {isRtl ? 'מבחן' : 'Exam'}
            </button>
          </div>

          {mode === 'exam' && (
            <div
              className={`timer-pill ${isExpired ? 'timer-pill--expired' : isWarn ? 'timer-pill--warn' : ''}`}
              aria-label={isRtl ? 'טיימר מבחן' : 'Exam countdown timer'}
            >
              <span className="timer-pill__time" dir="ltr">
                {isExpired ? '00:00' : formatClock(remainingSeconds)}
              </span>
              {!examSubmitted && (
                <>
                  <button
                    type="button"
                    className="timer-pill__btn"
                    onClick={onToggleTimer}
                  >
                    {timerRunning ? (isRtl ? 'השהה' : 'Pause') : (isRtl ? 'התחל' : 'Start')}
                  </button>
                  <button
                    type="button"
                    className="timer-pill__btn"
                    onClick={onResetTimer}
                  >
                    {isRtl ? 'אפס' : 'Reset'}
                  </button>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            className="btn btn-sm"
            onClick={onOpenSettings}
          >
            {isRtl ? 'הגדרות' : 'Settings'}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={onToggleTheme}
            aria-label={isRtl ? 'החלף ערכת צבעים' : 'Toggle theme'}
          >
            {theme === 'light' ? (isRtl ? 'כהה' : 'Dark') : (isRtl ? 'בהיר' : 'Light')}
          </button>
        </div>
      </div>
    </header>
  );
}
