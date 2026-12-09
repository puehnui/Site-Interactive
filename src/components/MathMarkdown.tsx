import { useMemo } from 'react';
import { renderMathMarkdown } from '../lib/markdown';

interface MathMarkdownProps {
  markdown: string;
  className?: string;
  inline?: boolean;
}

export function MathMarkdown({ markdown, className = '', inline = false }: MathMarkdownProps) {
  const html = useMemo(() => {
    const rendered = renderMathMarkdown(markdown);
    if (!inline) return rendered;
    const trimmed = rendered.trim();
    const singleParagraphMatch = trimmed.match(/^<p>([\s\S]*)<\/p>$/i);
    if (singleParagraphMatch && !singleParagraphMatch[1].includes('<p>')) {
      return singleParagraphMatch[1];
    }
    return rendered;
  }, [markdown, inline]);

  const classes = ['math-md', inline ? 'math-md--inline' : '', className].filter(Boolean).join(' ');

  if (inline) {
    return <span className={classes} dangerouslySetInnerHTML={{ __html: html }} />;
  }

  return <div className={classes} dangerouslySetInnerHTML={{ __html: html }} />;
}
