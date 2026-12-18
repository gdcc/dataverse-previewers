import { useEffect, useMemo, useRef, useState } from 'react';
import Sigma, { DEFAULT_STYLES } from 'sigma';
import { extremityArrow, pathCurved, pathLine, pathLoop } from 'sigma/rendering';

import { createGraphPreview, MAX_GRAPH_NODES } from '../core/graph';
import LayoutWorker from '../core/layout.worker.js?worker&inline';
import { MAX_QUADS, MAX_VISIBLE_QUADS } from '../core/load';
import { buildGraph } from '../core/model';

/**
 * @description Renders an interactive graph view of RDF triples.
 * Provides a filterable graph overview for exploring relationships without
 * overwhelming the view when an RDF file contains many nodes.
 */
export default function GraphView({
  quads, prefixes, fullModel, quadLimit, fullGraphLoading, fullGraphError, onRequestFullGraph,
}) {
  const [filter, setFilter] = useState('');
  const [layout, setLayout] = useState('circular');
  const previewModel = useMemo(() => buildGraph(quads), [quads]);
  const model = layout === 'full' && quadLimit > MAX_VISIBLE_QUADS ? fullModel : previewModel;
  const { graph, truncated } = useMemo(
    () => model ? createGraphPreview(model, prefixes, filter, layout) : { graph: null, truncated: false },
    [model, prefixes, filter, layout],
  );

  return (
    <div className="graph-view">
      <div className="view-toolbar">
        <h2>Graph</h2>
        <label className="filter-control">
          <span>Layout</span>
          <select
            value={layout}
            onChange={(event) => {
              const nextLayout = event.target.value;
              setLayout(nextLayout);
              if (nextLayout === 'full') onRequestFullGraph();
            }}
          >
            <option value="circular">Circular (60 nodes)</option>
            <option value="full">Force directed</option>
          </select>
        </label>
        {layout === 'full' && (
          <label className="filter-control">
            <span>Quad limit</span>
            <select
              value={quadLimit}
              onChange={(event) => onRequestFullGraph(Number(event.target.value))}
            >
              {[MAX_VISIBLE_QUADS, 25_000, 50_000, 100_000, 150_000, MAX_QUADS].map((limit) => (
                <option key={limit} value={limit}>{limit.toLocaleString()}</option>
              ))}
            </select>
          </label>
        )}
        <label className="filter-control">
          <span>Filter nodes</span>
          <input
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="IRI, literal, or blank node"
          />
        </label>
      </div>
      {fullGraphLoading && layout === 'full' && (
        <p className="view-help" role="status">
          Preparing force-directed graph from up to {quadLimit.toLocaleString()} loaded quads…
        </p>
      )}
      {fullGraphError && layout === 'full' && (
        <p className="diagnostics" role="alert">{fullGraphError}</p>
      )}
      {graph && (
        <>
          <p className="view-help">
            Showing {graph.order} nodes and {graph.size} edges.
            {' '}Type a filter to focus the graph
            {truncated && ` (limited to ${MAX_GRAPH_NODES} nodes)`}.
            {' '}Scroll to zoom and drag the background to pan.
            {layout === 'full' && (
              ` Force directed uses up to ${quadLimit.toLocaleString()} Store quads before applying the node filter. Higher limits may be slow.`
            )}
          </p>
          {graph.order ? (
            <SigmaGraph graph={graph} layout={layout} />
          ) : <p className="empty-state">No graph nodes match this filter.</p>}
        </>
      )}
    </div>
  );
}

function SigmaGraph({ graph, layout }) {
  const containerRef = useRef(null);
  const [error, setError] = useState('');
  const [layingOut, setLayingOut] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    let renderer;
    let worker;
    setError('');
    setLayingOut(false);
    try {
      renderer = new Sigma(graph, container, {
        primitives: {
          edges: {
            paths: [pathLine(), pathCurved(), pathLoop()],
            extremities: [extremityArrow()],
          },
        },
        styles: {
          nodes: {
            ...DEFAULT_STYLES.nodes,
            labelSize: 11,
            labelColor: '#344955',
          },
          edges: {
            ...DEFAULT_STYLES.edges,
            head: 'arrow',
            parallelPath: 'curved',
            selfLoopPath: 'loop',
          },
        },
        settings: {
          itemSizesReference: 'screen',
          stagePadding: 45,
          enableEdgeEvents: true,
        },
      });
      renderer.on('enterNode', ({ node }) => {
        container.title = graph.getNodeAttribute(node, 'title');
      });
      renderer.on('leaveNode', () => container.removeAttribute('title'));
      renderer.on('enterEdge', ({ edge }) => {
        container.title = graph.getEdgeAttribute(edge, 'title');
      });
      renderer.on('leaveEdge', () => container.removeAttribute('title'));
    } catch (reason) {
      renderer?.kill();
      container.replaceChildren();
      setError(`Could not display the RDF graph. WebGL2 is required. ${
        reason instanceof Error ? reason.message : 'Sigma could not start.'
      }`);
      return;
    }
    if (layout === 'full' && graph.order > 1) {
      const failLayout = (message) => {
        worker?.terminate();
        setLayingOut(false);
        setError(`Could not compute the force-directed layout. ${message}`);
      };
      try {
        worker = new LayoutWorker();
        worker.onmessage = ({ data }) => {
          if (data.type === 'error') {
            failLayout(data.message);
            return;
          }
          graph.updateEachNodeAttributes((node, attributes) => ({
            ...attributes,
            ...data.positions[node],
          }), { attributes: ['x', 'y'] });
          setLayingOut(false);
          worker.terminate();
        };
        worker.onerror = () => failLayout('The background layout worker failed.');
        worker.onmessageerror = () => failLayout('Could not read the background layout result.');
        setLayingOut(true);
        worker.postMessage(graph.export());
      } catch (reason) {
        failLayout(reason instanceof Error ? reason.message : 'The layout worker could not start.');
      }
    }
    return () => {
      worker?.terminate();
      renderer.kill();
      container.removeAttribute('title');
    };
  }, [graph, layout]);

  return (
    <>
      {layingOut && (
        <p className="view-help" role="status">Computing force-directed layout…</p>
      )}
      <div
        className="graph-frame"
        ref={containerRef}
        role="img"
        aria-label={`RDF graph with ${graph.order} nodes and ${graph.size} edges`}
        aria-busy={layingOut}
      />
      {error && <p className="diagnostics" role="alert">{error}</p>}
    </>
  );
}
