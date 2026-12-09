import type { QuizMode, QuizProgress, QuizQuestion, QuizSection, TextDirection } from '../lib/types';

export type NavStatusFilter = 'all' | 'wrong' | 'flagged' | 'unanswered';

interface QuestionNavigatorProps {
  questions: QuizQuestion[];
  sections: QuizSection[];
  progress: QuizProgress;
  mode: QuizMode;
  direction: TextDirection;
  currentIndex: number;
  statusFilter: NavStatusFilter;
  sectionFilter: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectIndex: (index: number) => void;
  onChangeStatusFilter: (filter: NavStatusFilter) => void;
  onChangeSectionFilter: (sectionId: string) => void;
}

type CellState = 'unanswered' | 'answered' | 'correct' | 'wrong' | 'partial';

export function getQuestionCellState(
  q: QuizQuestion,
  progress: QuizProgress,
  mode: QuizMode
): CellState {
  const isRevealed = mode === 'exam' ? progress.examSubmitted : Boolean(progress.checkedQuestions[q.id]);

  if (q.type === 'mcq') {
    const chosen = progress.selectedAnswers[q.id];
    if (chosen === undefined) {
      return isRevealed && mode === 'exam' ? 'wrong' : 'unanswered';
    }
    if (!isRevealed) return 'answered';
    if (q.correctOption === null) return 'answered';
    return chosen === q.correctOption ? 'correct' : 'wrong';
  }

  const grade = progress.selfGrades[q.id];
  if (grade === 'correct') return 'correct';
  if (grade === 'partial') return 'partial';
  if (grade === 'missed') return 'wrong';

  const hasDraft = Boolean(progress.scratchpads[q.id]?.trim());
  if (hasDraft || progress.checkedQuestions[q.id]) return 'answered';
  return 'unanswered';
}

export function QuestionNavigator({
  questions,
  sections,
  progress,
  mode,
  direction,
  currentIndex,
  statusFilter,
  sectionFilter,
  mobileOpen,
  onCloseMobile,
  onSelectIndex,
  onChangeStatusFilter,
  onChangeSectionFilter,
}: QuestionNavigatorProps) {
  const isRtl = direction === 'rtl';

  const stats = questions.reduce(
    (acc, q) => {
      const state = getQuestionCellState(q, progress, mode);
      const isAnswered =
        q.type === 'mcq'
          ? progress.selectedAnswers[q.id] !== undefined
          : Boolean(progress.selfGrades[q.id]) || Boolean(progress.scratchpads[q.id]?.trim());
      if (isAnswered) acc.answered += 1;
      if (state === 'correct') acc.correct += 1;
      if (progress.flagged[q.id]) acc.flagged += 1;
      return acc;
    },
    { answered: 0, correct: 0, flagged: 0 }
  );

  const canShowCorrectness = mode === 'practice' || progress.examSubmitted;

  const filteredItems = questions
    .map((q, index) => ({
      q,
      index,
      state: getQuestionCellState(q, progress, mode),
      isFlagged: Boolean(progress.flagged[q.id]),
    }))
    .filter(({ q, state, isFlagged }) => {
      if (sectionFilter !== 'all' && q.sectionId !== sectionFilter) return false;
      if (statusFilter === 'flagged') return isFlagged;
      if (statusFilter === 'unanswered') {
        if (q.type === 'mcq') return progress.selectedAnswers[q.id] === undefined;
        return !progress.selfGrades[q.id] && !progress.scratchpads[q.id]?.trim();
      }
      if (statusFilter === 'wrong') {
        return state === 'wrong' || state === 'partial';
      }
      return true;
    });

  const railContent = (
    <aside
      className={`nav-rail ${mobileOpen ? '' : 'nav-rail--desktop-hidden'}`}
      aria-label={isRtl ? 'ניווט שאלות' : 'Question navigator'}
    >
      <div className="nav-rail__header">
        <h2 className="nav-rail__title">{isRtl ? 'מפת שאלות' : 'Navigator'}</h2>
        <button
          type="button"
          className="btn btn-sm nav-rail__close"
          onClick={onCloseMobile}
        >
          {isRtl ? 'סגור' : 'Close'}
        </button>
      </div>

      <div className="nav-stats">
        <div>
          <span className="nav-stats__val">
            {stats.answered}/{questions.length}
          </span>
          <span className="nav-stats__label">{isRtl ? 'נענו' : 'Answered'}</span>
        </div>
        <div>
          <span className="nav-stats__val">
            {canShowCorrectness ? stats.correct : '—'}
          </span>
          <span className="nav-stats__label">{isRtl ? 'נכונות' : 'Correct'}</span>
        </div>
        <div>
          <span className="nav-stats__val">{stats.flagged}</span>
          <span className="nav-stats__label">{isRtl ? 'מסומנות' : 'Flagged'}</span>
        </div>
      </div>

      <div className="nav-filters">
        {sections.length > 0 && (
          <select
            className="nav-select"
            aria-label={isRtl ? 'סנן לפי פרק' : 'Filter by section'}
            value={sectionFilter}
            onChange={(e) => onChangeSectionFilter(e.target.value)}
          >
            <option value="all">{isRtl ? 'כל הפרקים' : 'All sections'}</option>
            {sections.map((sec) => (
              <option key={sec.id} value={sec.id}>
                {sec.title}
              </option>
            ))}
          </select>
        )}

        <div className="nav-status-pills" role="group" aria-label={isRtl ? 'סינון מצב' : 'Status filter'}>
          <button
            type="button"
            className={`nav-pill ${statusFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => onChangeStatusFilter('all')}
          >
            {isRtl ? 'הכל' : 'All'}
          </button>
          <button
            type="button"
            className={`nav-pill ${statusFilter === 'wrong' ? 'is-active' : ''}`}
            disabled={!canShowCorrectness}
            onClick={() => onChangeStatusFilter('wrong')}
          >
            {isRtl ? 'שגויות' : 'Wrong'}
          </button>
          <button
            type="button"
            className={`nav-pill ${statusFilter === 'flagged' ? 'is-active' : ''}`}
            onClick={() => onChangeStatusFilter('flagged')}
          >
            {isRtl ? 'מסומנות' : 'Flagged'}
          </button>
          <button
            type="button"
            className={`nav-pill ${statusFilter === 'unanswered' ? 'is-active' : ''}`}
            onClick={() => onChangeStatusFilter('unanswered')}
          >
            {isRtl ? 'לא נענו' : 'Unanswered'}
          </button>
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className="nav-empty">
          <div style={{ marginBlockEnd: '0.5rem' }}>
            {isRtl ? 'אין שאלות התואמות לסינון.' : 'No questions match the selected filter.'}
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              onChangeStatusFilter('all');
              onChangeSectionFilter('all');
            }}
          >
            {isRtl ? 'נקה סינון' : 'Clear filters'}
          </button>
        </div>
      ) : (
        <div className="nav-grid">
          {filteredItems.map(({ q, index, state, isFlagged }) => {
            const isCurrent = index === currentIndex;
            const stateClass =
              state === 'correct'
                ? 'nav-cell--correct'
                : state === 'wrong'
                ? 'nav-cell--wrong'
                : state === 'partial'
                ? 'nav-cell--partial'
                : state === 'answered'
                ? 'nav-cell--answered'
                : '';
            const glyph =
              state === 'correct'
                ? '✓'
                : state === 'wrong'
                ? '×'
                : state === 'partial'
                ? '~'
                : state === 'answered'
                ? '•'
                : '';

            return (
              <button
                key={q.id}
                type="button"
                className={`nav-cell ${stateClass} ${isCurrent ? 'nav-cell--current' : ''}`}
                aria-current={isCurrent ? 'step' : undefined}
                aria-label={`${isRtl ? 'שאלה' : 'Question'} ${q.number}${isFlagged ? (isRtl ? ', מסומנת' : ', flagged') : ''}`}
                onClick={() => {
                  onSelectIndex(index);
                  onCloseMobile();
                }}
              >
                {isFlagged && <span className="nav-cell__flag-notch" aria-hidden="true" />}
                <span>{q.number}</span>
                {glyph && (
                  <span className="nav-cell__glyph" aria-hidden="true">
                    {glyph}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="nav-legend">
        <span>✓ {isRtl ? 'נכון' : 'Correct'}</span>
        <span>× {isRtl ? 'שגוי' : 'Wrong'}</span>
        <span>~ {isRtl ? 'חלקי' : 'Partial'}</span>
        <span>• {isRtl ? 'נענתה' : 'Answered'}</span>
      </div>
    </aside>
  );

  if (mobileOpen) {
    return (
      <div
        className="nav-rail-backdrop"
        onClick={(e) => {
          if (e.target === e.currentTarget) onCloseMobile();
        }}
      >
        {railContent}
      </div>
    );
  }

  return railContent;
}
