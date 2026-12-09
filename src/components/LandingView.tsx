import { useState, useMemo, useRef, type DragEvent, type ChangeEvent } from 'react';
import type { QuizBundle, RecentQuizEntry } from '../lib/types';
import { encodeBundle, getCompressionStats, computeQuizId } from '../lib/codec';
import { parseQuiz } from '../lib/parser';
import { copyTextToClipboard } from '../lib/copyForAi';
import { loadRecentQuizzes, removeRecentQuiz } from '../lib/storage';

interface LandingViewProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onStartQuiz: (encodedPayload: string) => void;
}

interface LoadedFile {
  name: string;
  content: string;
}

function isSolutionsFile(name: string, content: string): boolean {
  const lower = name.toLowerCase();
  if (/(solution|solutions|sol|answer|answers|key)/i.test(lower)) return true;
  if (/פתרון|פתרונות|תשובות/.test(name)) return true;
  const head = content.slice(0, 800);
  if (/^#\s*(?:פתרון|פתרונות|Solutions?)\b/m.test(head)) return true;
  if (/\*\*תשובה נכונה\s*:/m.test(head) || /##\s*מפתח תשובות/m.test(head)) return true;
  return false;
}

function isQuestionsFile(name: string, content: string): boolean {
  const lower = name.toLowerCase();
  if (/(question|questions|quiz|exam)/i.test(lower)) return true;
  if (/שאלות|בוחן|מבחן/.test(name)) return true;
  const head = content.slice(0, 800);
  if (/^#\s*(?:בוחן|מבחן|תרגול|Quiz|Exam)/m.test(head)) return true;
  return false;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleDateString();
  }
}

export function LandingView({ theme, onToggleTheme, onStartQuiz }: LandingViewProps) {
  const [inputTab, setInputTab] = useState<'files' | 'paste'>('files');
  const [isDragging, setIsDragging] = useState(false);

  const [questionsFile, setQuestionsFile] = useState<LoadedFile | null>(null);
  const [solutionsFile, setSolutionsFile] = useState<LoadedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const [pasteMode, setPasteMode] = useState<'pair' | 'single'>('pair');
  const [pasteQuestions, setPasteQuestions] = useState('');
  const [pasteSolutions, setPasteSolutions] = useState('');

  const [copiedLink, setCopiedLink] = useState(false);
  const [recentQuizzes, setRecentQuizzes] = useState<RecentQuizEntry[]>(() => loadRecentQuizzes());

  const fileInputRef = useRef<HTMLInputElement>(null);

  const assignFiles = async (fileList: FileList | File[]) => {
    setFileError(null);
    const files = Array.from(fileList).filter((f) => /\.(md|markdown|txt)$/i.test(f.name) || f.type.startsWith('text/'));
    if (files.length === 0) {
      setFileError('No Markdown (.md) files detected. Please select .md files.');
      return;
    }

    try {
      const loaded: LoadedFile[] = await Promise.all(
        files.slice(0, 2).map(async (f) => ({
          name: f.name,
          content: await f.text(),
        }))
      );

      if (loaded.length === 1) {
        const only = loaded[0];
        if (isSolutionsFile(only.name, only.content) && questionsFile) {
          setSolutionsFile(only);
        } else if (!questionsFile) {
          setQuestionsFile(only);
        } else if (!solutionsFile) {
          if (isQuestionsFile(only.name, only.content) && !isQuestionsFile(questionsFile.name, questionsFile.content)) {
            setSolutionsFile(questionsFile);
            setQuestionsFile(only);
          } else {
            setSolutionsFile(only);
          }
        } else {
          setQuestionsFile(only);
          setSolutionsFile(null);
        }
        return;
      }

      const [a, b] = loaded;
      const aSol = isSolutionsFile(a.name, a.content);
      const bSol = isSolutionsFile(b.name, b.content);
      const aQ = isQuestionsFile(a.name, a.content);
      const bQ = isQuestionsFile(b.name, b.content);

      if (aSol && !bSol) {
        setQuestionsFile(b);
        setSolutionsFile(a);
      } else if (bSol && !aSol) {
        setQuestionsFile(a);
        setSolutionsFile(b);
      } else if (bQ && !aQ) {
        setQuestionsFile(b);
        setSolutionsFile(a);
      } else {
        setQuestionsFile(a);
        setSolutionsFile(b);
      }
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Failed to read selected files.');
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files.length > 0) {
      void assignFiles(e.dataTransfer.files);
    }
  };

  const handleFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void assignFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleSwapFiles = () => {
    if (!questionsFile && !solutionsFile) return;
    setQuestionsFile(solutionsFile);
    setSolutionsFile(questionsFile);
  };

  const activeBundle: QuizBundle | null = useMemo(() => {
    if (inputTab === 'files') {
      if (!questionsFile?.content.trim()) return null;
      if (solutionsFile?.content.trim()) {
        return { kind: 'pair', questionsMd: questionsFile.content, solutionsMd: solutionsFile.content };
      }
      return { kind: 'single', questionsMd: questionsFile.content, solutionsMd: '' };
    }
    if (!pasteQuestions.trim()) return null;
    if (pasteMode === 'pair' && pasteSolutions.trim()) {
      return { kind: 'pair', questionsMd: pasteQuestions, solutionsMd: pasteSolutions };
    }
    return { kind: 'single', questionsMd: pasteQuestions, solutionsMd: '' };
  }, [inputTab, questionsFile, solutionsFile, pasteMode, pasteQuestions, pasteSolutions]);

  const bundlePreview = useMemo(() => {
    if (!activeBundle) return null;
    try {
      const encoded = encodeBundle(activeBundle);
      const stats = getCompressionStats(activeBundle, encoded);
      const quizId = computeQuizId(encoded);
      const parsed = parseQuiz(activeBundle, quizId);
      return { encoded, stats, parsed, error: null as string | null };
    } catch (err) {
      return {
        encoded: null,
        stats: null,
        parsed: null,
        error: err instanceof Error ? err.message : 'Unable to parse or encode Markdown.',
      };
    }
  }, [activeBundle]);

  const handleCopyShareLink = async () => {
    if (!bundlePreview?.encoded) return;
    const url = `${window.location.origin}${window.location.pathname}#${bundlePreview.encoded}`;
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const handleDeleteRecent = (quizId: string) => {
    removeRecentQuiz(quizId);
    setRecentQuizzes(loadRecentQuizzes());
  };

  return (
    <main className="landing" dir="rtl" lang="he">
      <header className="landing__top">
        <div>
          <h1 className="landing__title">בוחן אקדמי אינטראקטיבי · Interactive Quiz</h1>
          <p className="landing__subtitle">
            טענו קובצי Markdown (שאלות ופתרונות או קובץ מאוחד) כדי ליצור סימולציית תרגול ומבחן עם מתמטיקה,
            רציונל לשגיאות, והעתקה חכמה ל־AI — ללא שרת, ישירות בקישור הדפדפן.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={onToggleTheme}
          aria-label="Toggle color theme"
        >
          {theme === 'light' ? 'מצב כהה / Dark' : 'מצב בהיר / Light'}
        </button>
      </header>

      <section className="paper-sheet" aria-label="Load quiz markdown">
        <div className="setting-inline" style={{ flexWrap: 'wrap' }}>
          <div className="segmented" role="tablist" aria-label="Input method">
            <button
              type="button"
              role="tab"
              aria-selected={inputTab === 'files'}
              className={`segmented__item ${inputTab === 'files' ? 'is-active' : ''}`}
              onClick={() => setInputTab('files')}
            >
              טעינת קבצים / Upload Files
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inputTab === 'paste'}
              className={`segmented__item ${inputTab === 'paste' ? 'is-active' : ''}`}
              onClick={() => setInputTab('paste')}
            >
              הדבקת Markdown / Paste
            </button>
          </div>

          {inputTab === 'files' && (questionsFile || solutionsFile) && (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="btn btn-sm" onClick={handleSwapFiles}>
                החלף שאלות ↔ פתרונות
              </button>
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                onClick={() => {
                  setQuestionsFile(null);
                  setSolutionsFile(null);
                  setFileError(null);
                }}
              >
                נקה / Clear
              </button>
            </div>
          )}
        </div>

        {inputTab === 'files' ? (
          <>
            <div
              className={`dropzone ${isDragging ? 'dropzone--active' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              <div style={{ fontWeight: 600 }}>
                גררו לכאן <span className="font-mono">Questions.md</span> ו־<span className="font-mono">Solutions.md</span> יחד, או קובץ מאוחד אחד
              </div>
              <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                Drag and drop both Markdown files together (auto-detected) or a single combined .md file.
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".md,.markdown,.txt"
                onChange={handleFilePick}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                className="btn"
                onClick={() => fileInputRef.current?.click()}
              >
                בחר קבצים מהמחשב / Browse Files
              </button>
            </div>

            {fileError && (
              <div className="verdict-banner verdict-banner--wrong" role="alert">
                {fileError}
              </div>
            )}

            <div className="file-slots">
              <div className="file-slot">
                <div className="file-slot__info">
                  <span className="file-slot__label">שאלות (חובה) / Questions</span>
                  <span className="file-slot__name">
                    {questionsFile ? questionsFile.name : 'טרם נבחר קובץ'}
                  </span>
                </div>
                {questionsFile && (
                  <button
                    type="button"
                    className="btn btn-sm btn-subtle"
                    onClick={() => setQuestionsFile(null)}
                  >
                    הסר
                  </button>
                )}
              </div>

              <div className="file-slot">
                <div className="file-slot__info">
                  <span className="file-slot__label">פתרונות (רשות) / Solutions</span>
                  <span className="file-slot__name">
                    {solutionsFile ? solutionsFile.name : 'אופציונלי (או משולב בקובץ אחד)'}
                  </span>
                </div>
                {solutionsFile && (
                  <button
                    type="button"
                    className="btn btn-sm btn-subtle"
                    onClick={() => setSolutionsFile(null)}
                  >
                    הסר
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="segmented" style={{ alignSelf: 'flex-start' }}>
              <button
                type="button"
                className={`segmented__item ${pasteMode === 'pair' ? 'is-active' : ''}`}
                onClick={() => setPasteMode('pair')}
              >
                שני קבצים (שאלות + פתרונות)
              </button>
              <button
                type="button"
                className={`segmented__item ${pasteMode === 'single' ? 'is-active' : ''}`}
                onClick={() => setPasteMode('single')}
              >
                קובץ מאוחד אחד
              </button>
            </div>

            <div className={`paste-grid ${pasteMode === 'single' ? 'paste-grid--single' : ''}`}>
              <div>
                <label className="scratchpad__label" htmlFor="paste-q" style={{ display: 'block', marginBlockEnd: '0.4rem' }}>
                  {pasteMode === 'pair' ? 'Questions Markdown' : 'Combined Quiz Markdown'}
                </label>
                <textarea
                  id="paste-q"
                  className="paste-textarea"
                  dir="auto"
                  placeholder="# Quiz Title&#10;### שאלה 1&#10;..."
                  value={pasteQuestions}
                  onChange={(e) => setPasteQuestions(e.target.value)}
                />
              </div>

              {pasteMode === 'pair' && (
                <div>
                  <label className="scratchpad__label" htmlFor="paste-s" style={{ display: 'block', marginBlockEnd: '0.4rem' }}>
                    Solutions Markdown (Optional)
                  </label>
                  <textarea
                    id="paste-s"
                    className="paste-textarea"
                    dir="auto"
                    placeholder="# Solutions&#10;### שאלה 1&#10;**תשובה נכונה: 2**..."
                    value={pasteSolutions}
                    onChange={(e) => setPasteSolutions(e.target.value)}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {bundlePreview && (
          <div className="preview-strip">
            {bundlePreview.error ? (
              <div className="verdict-banner verdict-banner--wrong" style={{ width: '100%' }}>
                {bundlePreview.error}
              </div>
            ) : (
              <>
                <div className="preview-strip__meta">
                  <div style={{ fontWeight: 700 }}>
                    {bundlePreview.parsed?.title || 'Untitled Quiz'}
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                    <span>
                      שאלות מזוהות: <strong className="font-mono">{bundlePreview.parsed?.questions.length ?? 0}</strong>
                    </span>
                    <span>
                      כיוון: <strong className="font-mono">{bundlePreview.parsed?.direction.toUpperCase()}</strong>
                    </span>
                    {bundlePreview.stats && (
                      <span className="font-mono" dir="ltr">
                        {formatBytes(bundlePreview.stats.rawBytes)} → {bundlePreview.stats.encodedChars.toLocaleString()} chars (
                        {Math.round(bundlePreview.stats.ratio * 100)}%)
                      </span>
                    )}
                  </div>
                  {bundlePreview.parsed && bundlePreview.parsed.questions.length === 0 && (
                    <div style={{ fontSize: '0.84rem', color: 'var(--sem-wrong)' }}>
                      לא זוהו שאלות בפורמט (### שאלה N / ### Question N). בדקו שהטקסט תקין.
                    </div>
                  )}
                </div>

                <div className="preview-strip__actions">
                  <button
                    type="button"
                    className="btn"
                    disabled={!bundlePreview.encoded}
                    onClick={handleCopyShareLink}
                  >
                    {copiedLink ? 'הקישור הועתק / Link Copied' : 'העתק קישור לשיתוף / Copy Link'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!bundlePreview.encoded || (bundlePreview.parsed?.questions.length ?? 0) === 0}
                    onClick={() => bundlePreview.encoded && onStartQuiz(bundlePreview.encoded)}
                  >
                    התחל בוחן אינטראקטיבי / Start Quiz
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <section className="paper-sheet" aria-label="Recent quizzes">
        <h2 style={{ fontSize: '1.25rem' }}>בחנים אחרונים / Recent Quizzes</h2>
        {recentQuizzes.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
            עדיין לא נשמרו בחנים בדפדפן זה. טענו קבצים למעלה או פתחו קישור שיתוף כדי להתחיל.
          </p>
        ) : (
          <div className="recent-list">
            {recentQuizzes.map((entry) => (
              <div key={entry.quizId} className="recent-item">
                <div className="recent-item__main" dir={entry.direction}>
                  <div className="recent-item__title">{entry.title}</div>
                  <div className="recent-item__stats">
                    <span>
                      נענו: <strong className="font-mono">{entry.answeredCount}/{entry.questionCount}</strong>
                    </span>
                    <span>
                      נכונות: <strong className="font-mono">{entry.correctCount}</strong>
                    </span>
                    <span>{formatDate(entry.lastOpenedAt)}</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => onStartQuiz(entry.hashPayload)}
                  >
                    המשך / Resume
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-subtle"
                    aria-label={`Delete ${entry.title}`}
                    onClick={() => handleDeleteRecent(entry.quizId)}
                  >
                    מחק
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
