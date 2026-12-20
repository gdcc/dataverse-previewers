import { useCallback, useEffect, useRef, useState } from 'react';
import { DataFactory } from 'n3';

import RdfWorker from './core/rdf.worker.js?worker&inline';
import { MAX_QUADS, MAX_VISIBLE_QUADS } from './core/load';
import GraphView from './views/GraphView';
import OverviewView from './views/OverviewView';
import ResourceView from './views/ResourceView';
import SourceView from './views/SourceView';

const tabs = [
  { id: 'overview', label: 'Overview' },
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
  const [activeTab, setActiveTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState('');
  const [fullGraph, setFullGraph] = useState(null);
  const [graphQuadLimit, setGraphQuadLimit] = useState(MAX_VISIBLE_QUADS);
  const [fullGraphLoading, setFullGraphLoading] = useState(false);
  const [fullGraphError, setFullGraphError] = useState('');
  const workerRef = useRef(null);
  const overviewRequestIdRef = useRef(0);
  const graphRequestIdRef = useRef(0);

  useEffect(() => {
    let worker;
    function fail(message) {
      setError(message);
      setLoading(false);
      worker?.terminate();
      workerRef.current = null;
      setFullGraphLoading(false);
    }
    try {
      worker = new RdfWorker();
      workerRef.current = worker;
      worker.onmessage = ({ data }) => {
        if (data.type === 'metadata') {
          setContentType(data.contentType);
          setFileSize(data.size);
        } else if (data.type === 'progress') {
          setProgress(data);
        } else if (data.type === 'done') {
          setParsed({ ...data, quads: data.quads.map((quad) => DataFactory.fromQuad(quad)) });
          setFileSize(data.size);
          setLoading(false);
        } else if (data.type === 'overview' || data.type === 'overview-error') {
          if (data.requestId !== overviewRequestIdRef.current) return;
          if (data.type === 'overview') setOverview(data);
          else setOverviewError(data.message);
          setOverviewLoading(false);
        } else if (data.type === 'full-graph') {
          if (data.requestId !== graphRequestIdRef.current) return;
          setFullGraph({ model: data.model, quadLimit: data.quadLimit });
          setFullGraphLoading(false);
        } else if (data.type === 'graph-error') {
          if (data.requestId !== graphRequestIdRef.current) return;
          setFullGraphError(data.message);
          setFullGraphLoading(false);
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
      workerRef.current = null;
    };
  }, []);

  const requestOverview = useCallback((classId = null, propertyPath = [], allProperties = false, valueLimit) => {
    const requestId = ++overviewRequestIdRef.current;
    setOverviewError('');
    setOverviewLoading(true);
    try {
      if (!workerRef.current) throw new Error('The RDF background loader is no longer available.');
      workerRef.current.postMessage({ type: 'overview', requestId, classId, propertyPath, allProperties, valueLimit });
    } catch (reason) {
      setOverviewError(reason instanceof Error ? reason.message : 'Could not request the RDF overview.');
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    if (parsed) requestOverview();
  }, [parsed, requestOverview]);

  function requestFullGraph(quadLimit = graphQuadLimit) {
    if (fullGraphLoading && quadLimit === graphQuadLimit) return;
    const requestId = ++graphRequestIdRef.current;
    setGraphQuadLimit(quadLimit);
    setFullGraphError('');
    setFullGraphLoading(false);
    if (quadLimit === MAX_VISIBLE_QUADS || fullGraph?.quadLimit === quadLimit) return;
    if (!workerRef.current) {
      setFullGraphError('The RDF background loader is no longer available.');
      return;
    }
    try {
      workerRef.current.postMessage({ type: 'full-graph', quadLimit, requestId });
      setFullGraphLoading(true);
    } catch (reason) {
      setFullGraphError(reason instanceof Error ? reason.message : 'Could not request the force-directed graph.');
    }
  }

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
            Loading RDF file… {progress.quads.toLocaleString()} / {MAX_QUADS.toLocaleString()} quads
            {progress.bytes > 0 && ` · ${formatFileSize(progress.bytes)} received`}
          </span>
        </div>
      )}
      {!loading && error && <Status title="Could not load RDF" message={error} isError />}
      {!loading && !error && parsed && (
        <>
          <p className="preview-status" role="status">
            {parsed.truncated && `Loading stopped at the ${MAX_QUADS.toLocaleString()}-quad Store limit. `}
            {parsed.totalQuads.toLocaleString()} quads loaded.
            {parsed.totalQuads > parsed.quads.length && (
              ` Resources and graphs default to ${MAX_VISIBLE_QUADS.toLocaleString()} quads; increase the force-directed quad limit to use more.`
            )}
            {parsed.errors.length > 0 && (
              <> Loading stopped because of an RDF syntax error.{' '}
                <button type="button" className="overview-diagnostics-link" onClick={() => setActiveTab('source')}>
                  View parse errors
                </button>
              </>
            )}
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
            {activeTab === 'overview' && (
              <OverviewView
                data={overview}
                prefixes={parsed.prefixes}
                loading={overviewLoading}
                error={overviewError}
                onRequest={requestOverview}
              />
            )}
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
              <GraphView
                quads={parsed.quads}
                prefixes={parsed.prefixes}
                fullModel={fullGraph?.quadLimit === graphQuadLimit ? fullGraph.model : null}
                quadLimit={graphQuadLimit}
                fullGraphLoading={fullGraphLoading}
                fullGraphError={fullGraphError}
                onRequestFullGraph={requestFullGraph}
              />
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
