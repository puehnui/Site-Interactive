import { useState, useMemo, useEffect, useRef } from 'react';
import type {
  QuizProgress,
  QuizQuestion,
  QuizSettings,
  SelfGrade,
  TextDirection,
} from '../lib/types';
import { getOrderedOptions } from '../lib/parser';
import { formatCopyForAi, copyTextToClipboard, type CopyVariant } from '../lib/copyForAi';
import { MathMarkdown } from './MathMarkdown';

interface QuestionCardProps {
  question: QuizQuestion;
  displayIndex: number;
  totalQuestions: number;
  direction: TextDirection;
  settings: QuizSettings;
  progress: QuizProgress;
  showNavFooter: boolean;
  externalCopyTick?: number;
  onSelectMcqOption: (questionId: string, originalNumber: number, checkImmediately: boolean) => void;
  onCheckQuestion: (questionId: string) => void;
  onUpdateScratchpad: (questionId: string, text: string) => void;
  onSetSelfGrade: (questionId: string, grade: SelfGrade) => void;
  onToggleFlag: (questionId: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onFinishOrSummary: () => void;
}

export function QuestionCard({
  question,
  displayIndex,
  totalQuestions,
  direction,
  settings,
  progress,
  showNavFooter,
  externalCopyTick = 0,
  onSelectMcqOption,
  onCheckQuestion,
  onUpdateScratchpad,
  onSetSelfGrade,
  onToggleFlag,
  onPrev,
  onNext,
  onFinishOrSummary,
}: QuestionCardProps) {
  const isRtl = direction === 'rtl';
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const [copiedLabel, setCopiedLabel] = useState(false);
  const splitRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (externalCopyTick > 0) {
      setCopiedLabel(true);
      const t = window.setTimeout(() => setCopiedLabel(false), 1800);
      return () => window.clearTimeout(t);
    }
  }, [externalCopyTick]);

  useEffect(() => {
    if (!copyMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (splitRef.current && !splitRef.current.contains(e.target as Node)) {
        setCopyMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCopyMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [copyMenuOpen]);

  const orderedOptions = useMemo(
    () =>
      getOrderedOptions(
        question.options,
        settings.shuffleOptions,
        progress.shuffleSeed,
        question.number
      ),
    [question.options, settings.shuffleOptions, progress.shuffleSeed, question.number]
  );

  const chosenOption = progress.selectedAnswers[question.id];
  const isFlagged = Boolean(progress.flagged[question.id]);
  const isRevealed =
    settings.mode === 'exam'
      ? progress.examSubmitted
      : Boolean(progress.checkedQuestions[question.id]);
  const selfGrade = progress.selfGrades[question.id];
  const scratchpadText = progress.scratchpads[question.id] ?? '';

  const handleCopy = async (variant: CopyVariant) => {
    const text = formatCopyForAi({
      question,
      direction,
      variant,
      chosenOption,
      isRevealed,
    });
    const ok = await copyTextToClipboard(text);
    setCopyMenuOpen(false);
    if (ok) {
      setCopiedLabel(true);
      window.setTimeout(() => setCopiedLabel(false), 1800);
    }
  };

  const correctDisplayIndex =
    question.correctOption !== null
      ? orderedOptions.findIndex((o) => o.originalNumber === question.correctOption) + 1
      : 0;

  const targetedExplanation =
    isRevealed &&
    question.type === 'mcq' &&
    chosenOption !== undefined &&
    chosenOption !== question.correctOption
      ? question.optionExplanations[chosenOption]
      : undefined;

  return (
    <article className="q-card" aria-label={`${isRtl ? 'שאלה' : 'Question'} ${question.number}`}>
      <div className="q-card__strip">
        <div className="q-card__meta">
          <span className="q-badge-num">
            {isRtl ? `שאלה ${question.number}` : `Question ${question.number}`}
          </span>
          {question.sectionTitle && <span className="q-meta-tag">{question.sectionTitle}</span>}
          {question.sourceTag && <span className="q-meta-tag">{question.sourceTag}</span>}
          {question.points !== null && (
            <span className="q-meta-tag font-mono">
              {question.points} {isRtl ? 'נק׳' : 'pts'}
            </span>
          )}
        </div>

        <div className="q-card__actions">
          <button
            type="button"
            className={`btn btn-sm ${isFlagged ? 'btn-flag--active' : ''}`}
            aria-pressed={isFlagged}
            onClick={() => onToggleFlag(question.id)}
            title={isRtl ? 'סמן שאלה (F)' : 'Flag question (F)'}
          >
            {isFlagged ? (isRtl ? 'מסומנת' : 'Flagged') : isRtl ? 'סמן' : 'Flag'}{' '}
            <span className="kbd">F</span>
          </button>

          <div className="split-btn" ref={splitRef}>
            <button
              type="button"
              className="btn btn-sm split-btn__primary"
              onClick={() => void handleCopy('smart')}
              title={isRtl ? 'העתק ל־AI (C)' : 'Copy for AI (C)'}
            >
              {copiedLabel
                ? isRtl
                  ? 'הועתק!'
                  : 'Copied!'
                : isRtl
                ? 'העתק ל־AI'
                : 'Copy for AI'}{' '}
              <span className="kbd">C</span>
            </button>
            <button
              type="button"
              className="btn btn-sm split-btn__toggle"
              aria-haspopup="menu"
              aria-expanded={copyMenuOpen}
              aria-label={isRtl ? 'אפשרויות העתקה' : 'Copy options'}
              onClick={() => setCopyMenuOpen((v) => !v)}
            >
              ▾
            </button>

            {copyMenuOpen && (
              <div className="popover-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="popover-menu__item"
                  onClick={() => void handleCopy('question-only')}
                >
                  {isRtl ? 'העתק שאלה בלבד' : 'Copy Question Only'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-menu__item"
                  onClick={() => void handleCopy('tutor-prompt')}
                >
                  {isRtl ? 'העתק עם הנחיית מורה פרטי' : 'Copy with Tutor Prompt'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-menu__item"
                  onClick={() => void handleCopy('full-solution')}
                >
                  {isRtl ? 'העתק פתרון מלא' : 'Copy Full Solution'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="q-card__prompt">
        <MathMarkdown markdown={question.promptMarkdown} />
      </div>

      {question.type === 'mcq' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div className="options-list" role="radiogroup" aria-label={isRtl ? 'אפשרויות תשובה' : 'Answer options'}>
            {orderedOptions.map((opt, idx) => {
              const displayNum = idx + 1;
              const isSelected = chosenOption === opt.originalNumber;
              const isCorrectOption = isRevealed && opt.originalNumber === question.correctOption;
              const isWrongSelected =
                isRevealed && isSelected && opt.originalNumber !== question.correctOption;

              const rowClasses = [
                'option-row',
                isSelected && !isRevealed ? 'option-row--selected' : '',
                isCorrectOption ? 'option-row--correct' : '',
                isWrongSelected ? 'option-row--wrong' : '',
              ]
                .filter(Boolean)
                .join(' ');

              const lockedInExam = settings.mode === 'exam' && progress.examSubmitted;

              return (
                <button
                  key={opt.originalNumber}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={lockedInExam}
                  className={rowClasses}
                  onClick={() =>
                    onSelectMcqOption(
                      question.id,
                      opt.originalNumber,
                      settings.mode === 'practice' && settings.checkBehavior === 'instant'
                    )
                  }
                >
                  <span className="option-row__key">{displayNum}</span>
                  <span className="option-row__body">
                    <MathMarkdown markdown={opt.textMarkdown} inline />
                  </span>
                  {isRevealed && settings.shuffleOptions && (
                    <span className="option-row__orig">
                      {isRtl ? `מקור #${opt.originalNumber}` : `Orig #${opt.originalNumber}`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {settings.mode === 'practice' &&
            settings.checkBehavior === 'confirm' &&
            chosenOption !== undefined &&
            !isRevealed && (
              <div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onCheckQuestion(question.id)}
                >
                  {isRtl ? 'בדוק תשובה' : 'Check Answer'} <span className="kbd">Enter</span>
                </button>
              </div>
            )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div className="scratchpad">
            <label className="scratchpad__label" htmlFor={`scratch-${question.id}`}>
              {isRtl ? 'טיוטה אישית / הוכחה (נשמרת אוטומטית)' : 'Personal Scratchpad (auto-saved)'}
            </label>
            <textarea
              id={`scratch-${question.id}`}
              className="scratchpad__textarea"
              placeholder={
                isRtl
                  ? 'כתבו כאן את ההוכחה, הנימוק או הטיוטה שלכם...'
                  : 'Write your proof, reasoning, or draft here...'
              }
              value={scratchpadText}
              disabled={settings.mode === 'exam' && progress.examSubmitted}
              onChange={(e) => onUpdateScratchpad(question.id, e.target.value)}
            />
          </div>

          {settings.mode === 'practice' && !isRevealed && (
            <div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onCheckQuestion(question.id)}
              >
                {isRtl ? 'הצג פתרון רשמי' : 'Reveal Official Solution'}{' '}
                <span className="kbd">Enter</span>
              </button>
            </div>
          )}
        </div>
      )}

      {isRevealed && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {question.type === 'mcq' && (
            <div
              className={`verdict-banner ${
                chosenOption === undefined
                  ? 'verdict-banner--neutral'
                  : question.correctOption !== null && chosenOption === question.correctOption
                  ? 'verdict-banner--correct'
                  : 'verdict-banner--wrong'
              }`}
              role="status"
            >
              <span>
                {chosenOption === undefined
                  ? isRtl
                    ? `לא נבחרה תשובה. התשובה הנכונה היא אפשרות ${correctDisplayIndex || question.correctOption}.`
                    : `No answer selected. Correct option is #${correctDisplayIndex || question.correctOption}.`
                  : question.correctOption !== null && chosenOption === question.correctOption
                  ? isRtl
                    ? 'תשובה נכונה!'
                    : 'Correct answer!'
                  : isRtl
                  ? `לא נכון — התשובה הנכונה היא אפשרות ${correctDisplayIndex || question.correctOption}${
                      settings.shuffleOptions && question.correctOption
                        ? ` (במקור #${question.correctOption})`
                        : ''
                    }.`
                  : `Incorrect — the correct answer is option #${correctDisplayIndex || question.correctOption}${
                      settings.shuffleOptions && question.correctOption
                        ? ` (original #${question.correctOption})`
                        : ''
                    }.`}
              </span>
            </div>
          )}

          {targetedExplanation && (
            <div className="targeted-callout">
              <div className="targeted-callout__title">
                {isRtl
                  ? `מדוע הבחירה שלך (מקור #${chosenOption}) שגויה:`
                  : `Why your choice (original #${chosenOption}) is wrong:`}
              </div>
              <MathMarkdown markdown={targetedExplanation} />
            </div>
          )}

          {question.type !== 'mcq' && (
            <div className="self-grade-bar" role="group" aria-label={isRtl ? 'הערכה עצמית' : 'Self-grade'}>
              <span className="self-grade-bar__label">
                {isRtl ? 'הערכה עצמית:' : 'Self-grade:'}
              </span>
              <button
                type="button"
                aria-pressed={selfGrade === 'correct'}
                className="btn btn-sm grade-btn--correct"
                onClick={() => onSetSelfGrade(question.id, 'correct')}
              >
                {isRtl ? 'הצלחתי' : 'Got it'}
              </button>
              <button
                type="button"
                aria-pressed={selfGrade === 'partial'}
                className="btn btn-sm grade-btn--partial"
                onClick={() => onSetSelfGrade(question.id, 'partial')}
              >
                {isRtl ? 'חלקית' : 'Partial'}
              </button>
              <button
                type="button"
                aria-pressed={selfGrade === 'missed'}
                className="btn btn-sm grade-btn--missed"
                onClick={() => onSetSelfGrade(question.id, 'missed')}
              >
                {isRtl ? 'פספסתי' : 'Missed'}
              </button>
            </div>
          )}

          <div className="solution-panel">
            <h3 className="solution-panel__heading">
              {isRtl ? 'פתרון רשמי' : 'Official Solution'}
            </h3>
            {question.solutionMarkdown.trim() ? (
              <MathMarkdown markdown={question.solutionMarkdown} />
            ) : (
              <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
                {isRtl
                  ? 'לא סופק פתרון מפורט עבור שאלה זו.'
                  : 'No official solution markdown was provided for this question.'}
              </p>
            )}
          </div>

          {question.studyInsightMarkdown && (
            <div className="insight-callout">
              <div className="insight-callout__title">
                {isRtl ? 'תובנת לימוד' : 'Study Insight'}
              </div>
              <MathMarkdown markdown={question.studyInsightMarkdown} />
            </div>
          )}
        </div>
      )}

      {showNavFooter && (
        <footer className="q-card__footer">
          <div className="q-card__nav-group">
            <button
              type="button"
              className="btn"
              disabled={displayIndex === 0}
              onClick={onPrev}
            >
              {isRtl ? 'הקודמת' : 'Previous'}
            </button>
            <span className="font-mono" style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              {displayIndex + 1} / {totalQuestions}
            </span>
            <button
              type="button"
              className="btn"
              disabled={displayIndex >= totalQuestions - 1}
              onClick={onNext}
            >
              {isRtl ? 'הבאה' : 'Next'}
            </button>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={onFinishOrSummary}
          >
            {settings.mode === 'exam' && !progress.examSubmitted
              ? isRtl
                ? 'הגש מבחן וצפה בסיכום'
                : 'Submit Exam & Summary'
              : isRtl
              ? 'סיכום וביצועים'
              : 'Finish & Summary'}{' '}
            <span className="kbd">S</span>
          </button>
        </footer>
      )}
    </article>
  );
}
