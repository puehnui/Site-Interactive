import { useState } from 'react';
import type { MathFontId, QuizSettings, TextDirection, TextFontId } from '../lib/types';
import { MathMarkdown } from './MathMarkdown';

interface SettingsDrawerProps {
  open: boolean;
  settings: QuizSettings;
  effectiveDirection: TextDirection;
  defaultExamMinutes: number;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<QuizSettings>) => void;
  onReshuffleNow: () => void;
  onResetProgress: () => void;
}

export function SettingsDrawer({
  open,
  settings,
  effectiveDirection,
  defaultExamMinutes,
  onClose,
  onUpdateSettings,
  onReshuffleNow,
  onResetProgress,
}: SettingsDrawerProps) {
  const [confirmReset, setConfirmReset] = useState(false);

  if (!open) return null;

  const isRtl = effectiveDirection === 'rtl';

  return (
    <div
      className="drawer-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setConfirmReset(false);
          onClose();
        }
      }}
    >
      <div
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label={isRtl ? 'הגדרות בוחן' : 'Quiz Settings'}
      >
        <div className="drawer-header">
          <h2 style={{ fontSize: '1.2rem' }}>{isRtl ? 'הגדרות' : 'Settings'}</h2>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setConfirmReset(false);
              onClose();
            }}
          >
            {isRtl ? 'סגור' : 'Close'} <span className="kbd">Esc</span>
          </button>
        </div>

        <div className="drawer-body">
          <div className="setting-row">
            <span className="setting-row__label">{isRtl ? 'מצב בוחן' : 'Quiz Mode'}</span>
            <div className="segmented">
              <button
                type="button"
                className={`segmented__item ${settings.mode === 'practice' ? 'is-active' : ''}`}
                onClick={() => onUpdateSettings({ mode: 'practice' })}
              >
                {isRtl ? 'תרגול' : 'Practice'}
              </button>
              <button
                type="button"
                className={`segmented__item ${settings.mode === 'exam' ? 'is-active' : ''}`}
                onClick={() => onUpdateSettings({ mode: 'exam' })}
              >
                {isRtl ? 'מבחן' : 'Exam'}
              </button>
            </div>
            <span className="setting-row__hint">
              {isRtl
                ? 'בתרגול התשובה נחשפת מיד; במבחן רק לאחר הגשה.'
                : 'Practice reveals solutions per question; Exam hides answers until submitted.'}
            </span>
          </div>

          <div className="setting-row">
            <span className="setting-row__label">{isRtl ? 'תצוגת שאלות' : 'Layout'}</span>
            <div className="segmented">
              <button
                type="button"
                className={`segmented__item ${settings.layout === 'single' ? 'is-active' : ''}`}
                onClick={() => onUpdateSettings({ layout: 'single' })}
              >
                {isRtl ? 'שאלה בודדת' : 'Single Question'}
              </button>
              <button
                type="button"
                className={`segmented__item ${settings.layout === 'all' ? 'is-active' : ''}`}
                onClick={() => onUpdateSettings({ layout: 'all' })}
              >
                {isRtl ? 'כל השאלות' : 'All Questions'}
              </button>
            </div>
          </div>

          <div className="setting-row">
            <span className="setting-row__label">
              {isRtl ? 'התנהגות בדיקה (אמריקאיות)' : 'Check Behavior (MCQ)'}
            </span>
            <div className="segmented">
              <button
                type="button"
                className={`segmented__item ${settings.checkBehavior === 'instant' ? 'is-active' : ''}`}
                onClick={() => onUpdateSettings({ checkBehavior: 'instant' })}
              >
                {isRtl ? 'בדיקה מיידית' : 'Instant'}
              </button>
              <button
                type="button"
                className={`segmented__item ${settings.checkBehavior === 'confirm' ? 'is-active' : ''}`}
                onClick={() => onUpdateSettings({ checkBehavior: 'confirm' })}
              >
                {isRtl ? 'כפתור אישור' : 'Confirm Button'}
              </button>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-inline">
              <label className="setting-row__label" htmlFor="setting-shuffle-q">
                {isRtl ? 'ערבוב סדר שאלות' : 'Shuffle Questions'}
              </label>
              <input
                id="setting-shuffle-q"
                type="checkbox"
                checked={settings.shuffleQuestions}
                onChange={(e) => onUpdateSettings({ shuffleQuestions: e.target.checked })}
              />
            </div>
            {settings.shuffleQuestions && (
              <div>
                <button type="button" className="btn btn-sm" onClick={onReshuffleNow}>
                  {isRtl ? 'ערבב מחדש עכשיו' : 'Re-shuffle Now'}
                </button>
              </div>
            )}
          </div>

          <div className="setting-row">
            <div className="setting-inline">
              <label className="setting-row__label" htmlFor="setting-shuffle-opt">
                {isRtl ? 'ערבוב אפשרויות תשובה' : 'Shuffle Options'}
              </label>
              <input
                id="setting-shuffle-opt"
                type="checkbox"
                checked={settings.shuffleOptions}
                onChange={(e) => onUpdateSettings({ shuffleOptions: e.target.checked })}
              />
            </div>
            <span className="setting-row__hint">
              {isRtl
                ? 'הערה: אפשרויות עוגן כמו "אף אחת מהתשובות" או "כל התשובות נכונות" נשארות נעוצות בסוף הרשימה.'
                : 'Note: Anchor choices such as "None of the above" or "All of the above" stay pinned at the end.'}
            </span>
          </div>

          <div className="setting-row">
            <span className="setting-row__label">{isRtl ? 'כיוון טקסט' : 'Text Direction'}</span>
            <div className="segmented">
              <button
                type="button"
                className={`segmented__item ${settings.directionOverride === 'auto' ? 'is-active' : ''}`}
                onClick={() => onUpdateSettings({ directionOverride: 'auto' })}
              >
                {isRtl ? 'אוטומטי' : 'Auto'}
              </button>
              <button
                type="button"
                className={`segmented__item ${settings.directionOverride === 'rtl' ? 'is-active' : ''}`}
                onClick={() => onUpdateSettings({ directionOverride: 'rtl' })}
              >
                RTL
              </button>
              <button
                type="button"
                className={`segmented__item ${settings.directionOverride === 'ltr' ? 'is-active' : ''}`}
                onClick={() => onUpdateSettings({ directionOverride: 'ltr' })}
              >
                LTR
              </button>
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-inline">
              <label className="setting-row__label" htmlFor="setting-exam-mins">
                {isRtl ? 'זמן מבחן (דקות)' : 'Exam Timer (minutes)'}
              </label>
              <input
                id="setting-exam-mins"
                type="number"
                min={1}
                max={360}
                className="input-number"
                value={settings.examMinutes ?? defaultExamMinutes}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  onUpdateSettings({ examMinutes: Number.isFinite(val) && val > 0 ? val : null });
                }}
              />
            </div>
          </div>

          <div className="setting-row">
            <label className="setting-row__label" htmlFor="setting-text-font">
              {isRtl ? 'גופן טקסט (Text Font)' : 'Text Font'}
            </label>
            <select
              id="setting-text-font"
              className="setting-select"
              value={settings.textFont}
              onChange={(e) => onUpdateSettings({ textFont: e.target.value as TextFontId })}
            >
              <option value="heebo">
                {isRtl ? 'Heebo (ברירת מחדל — עברית נקייה ומודרנית)' : 'Heebo (Default)'}
              </option>
              <option value="ibm-plex">
                {isRtl ? 'IBM Plex Sans Hebrew + Frank Ruhl' : 'IBM Plex Sans + Frank Ruhl'}
              </option>
              <option value="assistant">{isRtl ? 'Assistant (קריא ורך לעין)' : 'Assistant'}</option>
              <option value="rubik">{isRtl ? 'Rubik (גאומטרי עגלגל)' : 'Rubik'}</option>
              <option value="noto-sans">{isRtl ? 'Noto Sans Hebrew' : 'Noto Sans'}</option>
              <option value="frank-ruhl">{isRtl ? 'Frank Ruhl Libre (ספרי לימוד סריפי)' : 'Frank Ruhl Libre (Serif)'}</option>
              <option value="david-libre">{isRtl ? 'David Libre (סגנון מבחן מסורתי)' : 'David Libre (Classic Exam)'}</option>
              <option value="system">{isRtl ? 'גופן מערכת (System UI)' : 'System UI'}</option>
            </select>
          </div>

          <div className="setting-row">
            <label className="setting-row__label" htmlFor="setting-math-font">
              {isRtl ? 'גופן מתמטיקה (Math Font)' : 'Math Font'}
            </label>
            <select
              id="setting-math-font"
              className="setting-select"
              value={settings.mathFont}
              onChange={(e) => onUpdateSettings({ mathFont: e.target.value as MathFontId })}
            >
              <option value="computer-modern">
                {isRtl ? 'Computer Modern — LaTeX הקלאסי (ברירת מחדל)' : 'Computer Modern — Classic LaTeX (Default)'}
              </option>
              <option value="stix-two">
                {isRtl ? 'STIX Two — מאמרי Times אקדמיים' : 'STIX Two — Academic Times'}
              </option>
              <option value="cambria">
                {isRtl ? 'Cambria Math — סגנון Office / Word' : 'Cambria Math'}
              </option>
              <option value="sans-math">
                {isRtl ? 'Fira Sans — מתמטיקה ללא תגים (Sans-Serif)' : 'Fira Sans — Sans-Serif Math'}
              </option>
              <option value="garamond-math">
                {isRtl ? 'EB Garamond — סגנון ספרי מתמטיקה קלאסיים' : 'EB Garamond — Classical Serif'}
              </option>
              <option value="mono-math">
                {isRtl ? 'IBM Plex Mono — רוחב קבוע (Monospace)' : 'IBM Plex Mono — Monospace'}
              </option>
            </select>
            <div className="font-preview" aria-label={isRtl ? 'תצוגה מקדימה של גופנים' : 'Font preview'}>
              <MathMarkdown
                markdown={
                  isRtl
                    ? 'דוגמה: יהי $G=(V,E)$ גרף מישורי, $f: \\mathbb{R} \\to \\mathbb{N}$, $|E| \\le 3n - 6$.'
                    : 'Preview: Let $G=(V,E)$ be planar, $f: \\mathbb{R} \\to \\mathbb{N}$, $|E| \\le 3n - 6$.'
                }
                inline
              />
            </div>
          </div>

          <div className="setting-row">
            <span className="setting-row__label">{isRtl ? 'ערכת צבעים' : 'Theme'}</span>
            <div className="segmented">
              <button
                type="button"
                className={`segmented__item ${settings.theme === 'light' ? 'is-active' : ''}`}
                onClick={() => onUpdateSettings({ theme: 'light' })}
              >
                {isRtl ? 'בהיר (נייר)' : 'Light (Paper)'}
              </button>
              <button
                type="button"
                className={`segmented__item ${settings.theme === 'dark' ? 'is-active' : ''}`}
                onClick={() => onUpdateSettings({ theme: 'dark' })}
              >
                {isRtl ? 'כהה' : 'Dark'}
              </button>
            </div>
          </div>

          <div
            className="setting-row"
            style={{ borderBlockStart: '1px solid var(--border-hairline)', paddingBlockStart: '1rem' }}
          >
            <span className="setting-row__label">{isRtl ? 'איפוס התקדמות' : 'Reset Progress'}</span>
            {!confirmReset ? (
              <div>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setConfirmReset(true)}
                >
                  {isRtl ? 'אפס את כל התשובות' : 'Reset All Answers'}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                <span style={{ fontSize: '0.84rem', color: 'var(--sem-wrong)' }}>
                  {isRtl ? 'למחוק את כל התשובות והטיוטות?' : 'Clear all saved answers and drafts?'}
                </span>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    onResetProgress();
                    setConfirmReset(false);
                    onClose();
                  }}
                >
                  {isRtl ? 'כן, אפס' : 'Yes, Reset'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setConfirmReset(false)}
                >
                  {isRtl ? 'ביטול' : 'Cancel'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
