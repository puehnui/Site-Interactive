import type { ParsedQuiz, QuizProgress, QuizQuestion, TextDirection } from '../lib/types';

interface SummaryViewProps {
  quiz: ParsedQuiz;
  progress: QuizProgress;
  direction: TextDirection;
  onReviewAnswers: () => void;
  onRetryWrong: () => void;
  onRestartTest: () => void;
}

function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function isQuestionCorrect(q: QuizQuestion, progress: QuizProgress): boolean {
  if (q.type === 'mcq') {
    return q.correctOption !== null && progress.selectedAnswers[q.id] === q.correctOption;
  }
  return progress.selfGrades[q.id] === 'correct';
}

export function isQuestionWrongOrMissed(q: QuizQuestion, progress: QuizProgress): boolean {
  if (q.type === 'mcq') {
    if (q.correctOption === null) return false;
    const chosen = progress.selectedAnswers[q.id];
    return chosen === undefined || chosen !== q.correctOption;
  }
  const grade = progress.selfGrades[q.id];
  return grade === 'missed' || grade === 'partial' || grade === undefined;
}

export function SummaryView({
  quiz,
  progress,
  direction,
  onReviewAnswers,
  onRetryWrong,
  onRestartTest,
}: SummaryViewProps) {
  const isRtl = direction === 'rtl';

  let answeredCount = 0;
  let fullCorrectCount = 0;
  let partialCount = 0;
  let wrongOrMissedCount = 0;
  let earnedPoints = 0;
  let totalPoints = 0;
  let hasPoints = false;

  for (const q of quiz.questions) {
    if (q.points !== null) {
      hasPoints = true;
      totalPoints += q.points;
    }

    if (q.type === 'mcq') {
      const chosen = progress.selectedAnswers[q.id];
      if (chosen !== undefined) answeredCount += 1;
      if (q.correctOption !== null && chosen === q.correctOption) {
        fullCorrectCount += 1;
        if (q.points !== null) earnedPoints += q.points;
      } else {
        wrongOrMissedCount += 1;
      }
    } else {
      const grade = progress.selfGrades[q.id];
      if (grade !== undefined || progress.scratchpads[q.id]?.trim()) {
        answeredCount += 1;
      }
      if (grade === 'correct') {
        fullCorrectCount += 1;
        if (q.points !== null) earnedPoints += q.points;
      } else if (grade === 'partial') {
        partialCount += 1;
        wrongOrMissedCount += 1;
        if (q.points !== null) earnedPoints += q.points * 0.5;
      } else {
        wrongOrMissedCount += 1;
      }
    }
  }

  const totalQuestions = quiz.questions.length;
  const accuracyPct = totalQuestions > 0 ? Math.round((fullCorrectCount / totalQuestions) * 100) : 0;

  const sectionBreakdown = quiz.sections
    .map((sec) => {
      const secQuestions = quiz.questions.filter((q) => q.sectionId === sec.id);
      if (secQuestions.length === 0) return null;
      const correctInSec = secQuestions.filter((q) => isQuestionCorrect(q, progress)).length;
      const pct = Math.round((correctInSec / secQuestions.length) * 100);
      return {
        id: sec.id,
        title: sec.title,
        correct: correctInSec,
        total: secQuestions.length,
        pct,
      };
    })
    .filter((s): s is NonNullable<typeof s> => s !== null);

  return (
    <div className="summary-sheet">
      <section className="paper-sheet" aria-label={isRtl ? 'סיכום ביצועים' : 'Quiz Summary'}>
        <header>
          <h2 style={{ fontSize: '1.65rem', marginBlockEnd: '0.35rem' }}>
            {isRtl ? 'סיכום הבוחן' : 'Quiz Summary'}
          </h2>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{quiz.title}</p>
        </header>

        <div className="summary-metrics">
          <div className="metric-box">
            <span className="metric-box__val">{accuracyPct}%</span>
            <span className="metric-box__label">
              {isRtl ? 'ציון דיוק כולל' : 'Overall Accuracy'}
            </span>
          </div>

          <div className="metric-box">
            <span className="metric-box__val">
              {fullCorrectCount}/{totalQuestions}
            </span>
            <span className="metric-box__label">
              {isRtl ? 'תשובות נכונות' : 'Correct Answers'}
              {partialCount > 0 ? ` (+${partialCount} ${isRtl ? 'חלקי' : 'partial'})` : ''}
            </span>
          </div>

          {hasPoints && (
            <div className="metric-box">
              <span className="metric-box__val">
                {Number.isInteger(earnedPoints) ? earnedPoints : earnedPoints.toFixed(1)}/{totalPoints}
              </span>
              <span className="metric-box__label">
                {isRtl ? 'ניקוד מצטבר' : 'Points Earned'}
              </span>
            </div>
          )}

          <div className="metric-box">
            <span className="metric-box__val">
              {answeredCount}/{totalQuestions}
            </span>
            <span className="metric-box__label">{isRtl ? 'שאלות שנענו' : 'Answered'}</span>
          </div>

          <div className="metric-box">
            <span className="metric-box__val" dir="ltr">
              {formatDuration(progress.elapsedSeconds)}
            </span>
            <span className="metric-box__label">{isRtl ? 'זמן מצטבר' : 'Elapsed Time'}</span>
          </div>
        </div>

        {sectionBreakdown.length > 0 && (
          <div>
            <h3 style={{ fontSize: '1.1rem', marginBlockEnd: '0.75rem' }}>
              {isRtl ? 'דיוק לפי פרקים' : 'Accuracy by Section'}
            </h3>
            <div className="section-bars">
              {sectionBreakdown.map((sec) => (
                <div key={sec.id} className="section-bar-row">
                  <div className="section-bar-row__top">
                    <span>{sec.title}</span>
                    <span className="font-mono">
                      {sec.correct}/{sec.total} ({sec.pct}%)
                    </span>
                  </div>
                  <div className="section-bar-track" aria-hidden="true">
                    <div className="section-bar-fill" style={{ width: `${sec.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', paddingBlockStart: '0.5rem' }}>
          <button type="button" className="btn btn-primary" onClick={onReviewAnswers}>
            {isRtl ? 'סקירת תשובות ופתרונות' : 'Review Answers'}
          </button>

          <button
            type="button"
            className="btn"
            disabled={wrongOrMissedCount === 0}
            onClick={onRetryWrong}
          >
            {wrongOrMissedCount === 0
              ? isRtl
                ? 'אין שגיאות לתרגול חוזר'
                : 'No Wrong/Missed Questions'
              : isRtl
              ? `תרגל שגויות / שהוחמצו (${wrongOrMissedCount})`
              : `Retry Wrong / Missed Only (${wrongOrMissedCount})`}
          </button>

          <button type="button" className="btn btn-subtle" onClick={onRestartTest}>
            {isRtl ? 'התחל בוחן מחדש' : 'Restart Test'}
          </button>
        </div>
      </section>
    </div>
  );
}
