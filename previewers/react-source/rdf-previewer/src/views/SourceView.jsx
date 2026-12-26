import { useMemo } from 'react';
import Prism from 'prismjs';
import 'prismjs/components/prism-turtle';

function highlight(line) {
  return Prism.highlight(line || ' ', Prism.languages.turtle, 'turtle');
}

/**
 * @description Syntax-highlighted Turtle/RDF with inline parse errors.
 */
export default function SourceView({ source, errors, truncated }) {
  const lines = useMemo(() => source.split('\n'), [source]);
  const errorsByLine = useMemo(() => {
    const result = new Map();
    errors.forEach((error) => {
      if (!result.has(error.line)) result.set(error.line, []);
      result.get(error.line).push(error.message);
    });
    return result;
  }, [errors]);

  return (
    <div className="source-view">
      <div className="view-toolbar">
        <h2>Source</h2>
        <span>{lines.length.toLocaleString()} lines</span>
        {errors.length > 0 && (
          <span className="error-badge">{errors.length} error{errors.length === 1 ? '' : 's'}</span>
        )}
      </div>

      {truncated && (
        <p className="view-help">
          Partial source preview: limited to approximately 10,000 quads, 10,000 lines,
          or 1,000,000 characters, whichever comes first. The last statement may be incomplete.
          Loading also stops on syntax errors.
          Diagnostics refer to line numbers in the original file.
        </p>
      )}

      {errors.length > 0 && (
        <div className="diagnostics" role="alert">
          <strong>RDF syntax needs attention</strong>
          <ul>
            {errors.map((error, index) => (
              <li key={`${error.line}-${index}`}>
                {error.line <= lines.length
                  ? <a href={`#source-line-${error.line}`}>Line {error.line}</a>
                  : <>Line {error.line} (outside source preview)</>}: {error.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="code-frame" aria-label="RDF source code">
        <ol className="source-code">
          {lines.map((line, index) => {
            const lineNumber = index + 1;
            const lineErrors = errorsByLine.get(lineNumber) ?? [];
            return (
              <li
                id={`source-line-${lineNumber}`}
                key={lineNumber}
                className={lineErrors.length ? 'source-line has-error' : 'source-line'}
                title={lineErrors.join('\n') || undefined}
              >
                <span className="line-marker" aria-label={lineErrors.length ? 'Parse error' : undefined}>
                  {lineErrors.length ? '!' : ''}
                </span>
                <span className="line-number" aria-hidden="true">{lineNumber}</span>
                <code dangerouslySetInnerHTML={{ __html: highlight(line) }} />
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
