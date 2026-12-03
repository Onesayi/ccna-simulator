import { Fragment, type ReactNode } from 'react';

/** Inline `code` and **bold**, the only inline markup lab text uses. */
export function Inline({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith('`') && p.endsWith('`')) return <code key={i}>{p.slice(1, -1)}</code>;
        if (p.startsWith('**') && p.endsWith('**')) return <strong key={i}>{p.slice(2, -2)}</strong>;
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

/** Paragraphs separated by blank lines, with "- " lines as a bullet list and "1. " lines as a numbered list. */
export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  text.split(/\n\s*\n/).forEach((block, b) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const kind = (l: string) => (l.startsWith('- ') ? 'ul' : /^\d+\.\s/.test(l) ? 'ol' : 'p');
    // Consecutive lines of the same kind form one paragraph or list, in the order written.
    const runs: { kind: 'ul' | 'ol' | 'p'; lines: string[] }[] = [];
    for (const l of lines) {
      const k = kind(l);
      if (runs.at(-1)?.kind === k) runs.at(-1)!.lines.push(l);
      else runs.push({ kind: k, lines: [l] });
    }
    runs.forEach((run, r) => {
      const key = `${b}.${r}`;
      if (run.kind === 'p') return void blocks.push(<p key={key}><Inline text={run.lines.join(' ')} /></p>);
      const items = run.lines.map((l, i) => (
        <li key={i}>
          <Inline text={l.replace(/^(- |\d+\.\s+)/, '')} />
        </li>
      ));
      blocks.push(run.kind === 'ul' ? <ul key={key}>{items}</ul> : <ol key={key} start={Number(/^\d+/.exec(run.lines[0]!)![0])}>{items}</ol>);
    });
  });
  return <>{blocks}</>;
}
