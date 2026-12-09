import { useEffect, useMemo, useState } from 'react';

import { fetchDataverseText } from './core/dataverse';
import { parseRdf } from './core/parse';
import GraphView from './views/GraphView';
import ResourceView from './views/ResourceView';
import SourceView from './views/SourceView';

const tabs = [
  { id: 'resources', label: 'Resources' },
  { id: 'source', label: 'Source' },
  { id: 'graph', label: 'Graph' },
];

/** 
 * @description RDF previewer component with tabs for Resources, Source, and Graph views.
 */
export default function RDFPreviewer() {
  const [source, setSource] = useState('');
  const [contentType, setContentType] = useState('');
  const [fileSize, setFileSize] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('resources');

  useEffect(() => {
    let cancelled = false;
    fetchDataverseText()
      .then((result) => {
        if (!cancelled) {
          setSource(result.text);
          setContentType(result.contentType);
          setFileSize(result.size);
        }
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : 'Unable to load the RDF file.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const parsed = useMemo(
    () => (source ? parseRdf(source, { contentType }) : null),
    [source, contentType],
  );

  useEffect(() => {
    if (parsed?.errors.length) setActiveTab('source');
  }, [parsed]);

  return (
    <main className="rdf-app">
      <header className="app-header">
        <div>
          <p className="eyebrow">Dataverse RDF Previewer</p>
          <h1>
            RDF file{' '}
            {(contentType || fileSize !== null) && (
              <span className="file-details">
                {[contentType, formatFileSize(fileSize)].filter(Boolean).join(' · ')}
              </span>
            )}
          </h1>
        </div>
        {parsed && (
          <div className="summary" aria-label="RDF file summary">
            <span><strong>{parsed.quads.length.toLocaleString()}</strong> quads</span>
            <span className={parsed.errors.length ? 'summary-error' : ''}>
              <strong>{parsed.errors.length}</strong> parse errors
            </span>
          </div>
        )}
      </header>

      {loading && <Status title="Loading RDF file" message="Retrieving the file from Dataverse…" />}
      {!loading && error && <Status title="Could not load RDF" message={error} isError />}
      {!loading && !error && (
        <>
          <nav className="tabs" aria-label="RDF preview views">
            {tabs.map((tab) => (
              <button
                type="button"
                key={tab.id}
                className={activeTab === tab.id ? 'active' : ''}
                aria-pressed={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>
          <section className="view-panel">
            {activeTab === 'source' && <SourceView source={source} errors={parsed.errors} />}
            {activeTab === 'resources' && (
              <ResourceView quads={parsed.quads} prefixes={parsed.prefixes} />
            )}
            {activeTab === 'graph' && (
              <GraphView quads={parsed.quads} prefixes={parsed.prefixes} />
            )}
          </section>
        </>
      )}
    </main>
  );
}

function Status({ title, message, isError = false }) {
  return (
    <section className={`status ${isError ? 'status-error' : ''}`} role={isError ? 'alert' : 'status'}>
      {!isError && <span className="spinner" aria-hidden="true" />}
      <h2>{title}</h2>
      <p>{message}</p>
    </section>
  );
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;

  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}
