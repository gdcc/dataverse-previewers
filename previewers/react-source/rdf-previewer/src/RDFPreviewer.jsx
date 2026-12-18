import { useEffect, useState } from 'react';
import { DataFactory } from 'n3';

import RdfWorker from './core/rdf.worker.js?worker&inline';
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
  const [parsed, setParsed] = useState(null);
  const [progress, setProgress] = useState({ quads: 0, bytes: 0 });
  const [contentType, setContentType] = useState('');
  const [fileSize, setFileSize] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('resources');

  useEffect(() => {
    let worker;
    function fail(message) {
      setError(message);
      setLoading(false);
      worker?.terminate();
    }
    try {
      worker = new RdfWorker();
      worker.onmessage = ({ data }) => {
        if (data.type === 'metadata') {
          setContentType(data.contentType);
          setFileSize(data.size);
        } else if (data.type === 'progress') {
          setProgress(data);
        } else if (data.type === 'done') {
          setParsed({ ...data, quads: data.quads.map((quad) => DataFactory.fromQuad(quad)) });
          setFileSize(data.size);
          if (data.errors.length) setActiveTab('source');
          setLoading(false);
          worker.terminate();
        } else if (data.type === 'error') {
          fail(data.message);
        }
      };
      worker.onerror = () => fail('The RDF background loader failed.');
      worker.onmessageerror = () => fail('Could not read the RDF background loader result.');
      worker.postMessage({ search: window.location.search });
    } catch (reason) {
      fail(reason instanceof Error ? reason.message : 'Unable to start the RDF background loader.');
    }
    return () => {
      worker?.terminate();
    };
  }, []);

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
            <span><strong>{parsed.totalQuads.toLocaleString()}</strong> quads loaded</span>
            <span className={parsed.errors.length ? 'summary-error' : ''}>
              <strong>{parsed.errors.length}</strong> parse errors
            </span>
          </div>
        )}
      </header>

      {loading && (
        <div className="loading-status" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>
            Loading RDF file… {progress.quads.toLocaleString()} / 100,000 quads
            {progress.bytes > 0 && ` · ${formatFileSize(progress.bytes)} received`}
          </span>
        </div>
      )}
      {!loading && error && <Status title="Could not load RDF" message={error} isError />}
      {!loading && !error && parsed && (
        <>
          <p className="preview-status" role="status">
            {parsed.truncated && 'Loading stopped at the 100,000-quad preview limit. '}
            Showing {parsed.quads.length.toLocaleString()} of {parsed.totalQuads.toLocaleString()} loaded quads.
            {parsed.totalQuads > parsed.quads.length && ' Views are limited to 10,000 quads.'}
            {parsed.errors.length > 0 && ' Loading stopped because of an RDF syntax error.'}
          </p>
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
            {activeTab === 'source' && (
              <SourceView
                source={parsed.source}
                errors={parsed.errors}
                truncated={parsed.sourceTruncated}
              />
            )}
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
