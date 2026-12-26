import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Sigma, { DEFAULT_STYLES } from 'sigma';
import {
  extremityArrow, layerFill, pathCurved, pathLine, pathLoop, sdfCircle, sdfDiamond, sdfSquare,
} from 'sigma/rendering';

import {
  createGraphIndex, createGraphPreview, expandNode, hiddenNeighborCount, MAX_GRAPH_NODES,
  revealNode, searchNodes,
} from '../core/graph';
import LayoutWorker from '../core/layout.worker.js?worker&inline';
import { MAX_QUADS, MAX_VISIBLE_QUADS } from '../core/load';
import { buildGraph } from '../core/model';
import GraphInspector from './GraphInspector';

const DIMMED_NODE = '#dde4e8';
const DIMMED_EDGE = '#eef2f4';
const ACTIVE_EDGE = '#4d6b78';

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
  const [resetKey, setResetKey] = useState(0);
  const previewModel = useMemo(() => buildGraph(quads), [quads]);
  const model = layout === 'full' && quadLimit > MAX_VISIBLE_QUADS ? fullModel : previewModel;
  const index = useMemo(() => model && createGraphIndex(model, prefixes), [model, prefixes]);
  const { graph, truncated } = useMemo(
    () => index
      ? createGraphPreview(index.model, prefixes, filter, layout, index)
      : { graph: null, truncated: false },
    // resetKey rebuilds the graph to discard expansions and revealed search results.
    [index, prefixes, filter, layout, resetKey],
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
            Type a filter to choose the starting nodes
            {truncated && ` (limited to ${MAX_GRAPH_NODES} nodes)`}.
            {layout === 'full' && (
              ` Force directed uses up to ${quadLimit.toLocaleString()} Store quads before applying the node filter. Higher limits may be slow.`
            )}
          </p>
          {graph.order ? (
            <GraphExplorer
              graph={graph}
              layout={layout}
              index={index}
              onReset={() => setResetKey((key) => key + 1)}
            />
          ) : <p className="empty-state">No graph nodes match this filter.</p>}
        </>
      )}
    </div>
  );
}

function GraphExplorer({ graph, layout, index, onReset }) {
  const containerRef = useRef(null);
  const rendererRef = useRef(null);
  const layingOutRef = useRef(false);
  const [error, setError] = useState('');
  const [layingOut, setLayingOut] = useState(false);
  const [selection, setSelection] = useState(null);
  const [typeKey, setTypeKey] = useState(null);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [version, setVersion] = useState(0);
  const results = useMemo(() => searchNodes(index, query), [index, query]);
  const nodeId = selection?.kind === 'node' && graph.hasNode(selection.key) ? selection.key : null;
  const edgeId = selection?.kind === 'edge' && graph.hasEdge(selection.key) ? selection.key : null;

  const selectItem = useCallback((kind, key) => {
    setTypeKey(null);
    setSelection({ kind, key });
    setNotice('');
  }, []);

  const clearSelection = useCallback(() => {
    setSelection(null);
    setTypeKey(null);
    setNotice('');
  }, []);

  const centerOn = useCallback((node, zoomIn = true) => {
    const renderer = rendererRef.current;
    if (!renderer || !graph.hasNode(node)) return;
    renderer.refresh();
    const data = renderer.getNodeDisplayData(node);
    if (!data) return;
    const camera = renderer.getCamera();
    camera.animate({
      x: data.x, y: data.y, ratio: zoomIn ? Math.min(camera.ratio, 0.5) : camera.ratio,
    }, { duration: 500 });
  }, [graph]);

  const expand = useCallback((node) => {
    if (layingOutRef.current) {
      setNotice('Wait for the force-directed layout to finish before expanding nodes.');
      return;
    }
    const added = expandNode(graph, index, node);
    const remaining = hiddenNeighborCount(graph, index, node);
    selectItem('node', node);
    setVersion((value) => value + 1);
    setNotice(added.length
      ? `Added ${added.length} neighbor${added.length === 1 ? '' : 's'} of ${index.nodes.get(node).label}${
        remaining ? `; ${remaining} more hidden` : ''}.`
      : `All neighbors of ${index.nodes.get(node).label} are already shown.`);
    // Added nodes can enlarge the graph bounds, which reframes the view; keep the expanded node in sight.
    if (added.length) centerOn(node, false);
  }, [graph, index, centerOn, selectItem]);

  const jumpTo = useCallback((node) => {
    if (layingOutRef.current && !graph.hasNode(node)) {
      setNotice('Wait for the force-directed layout to finish before revealing hidden nodes.');
      return;
    }
    const revealed = revealNode(graph, index, node);
    selectItem('node', node);
    setQuery('');
    setVersion((value) => value + 1);
    setNotice(revealed ? `Revealed ${index.nodes.get(node).label}, which was not shown before.` : '');
    centerOn(node);
  }, [graph, index, centerOn, selectItem]);

  const expandRef = useRef(expand);
  expandRef.current = expand;

  useEffect(() => {
    const container = containerRef.current;
    let renderer;
    let worker;
    setError('');
    setLayingOut(false);
    layingOutRef.current = false;
    clearSelection();
    try {
      renderer = new Sigma(graph, container, {
        primitives: {
          depthLayers: [
            'edges', 'nodes', 'topEdges', 'topNodes', 'selectionLabels',
            'focusedNode', 'hoveredEdge', 'hoveredNode',
          ],
          nodes: {
            shapes: [sdfCircle(), sdfSquare(), sdfDiamond()],
            layers: [layerFill()],
          },
          edges: {
            paths: [pathLine(), pathCurved(), pathLoop()],
            extremities: [extremityArrow()],
          },
        },
        customNodeState: {
          isDimmed: false, isSelected: false, isInNeighborhood: false, isFocused: false,
        },
        customEdgeState: { isDimmed: false, isSelected: false, isIncident: false },
        styles: {
          nodes: {
            ...DEFAULT_STYLES.nodes,
            shape: { attribute: 'shape', defaultValue: 'circle' },
            color: {
              whenState: { isDimmed: true, isHovered: false },
              then: DIMMED_NODE,
              else: { attribute: 'color', defaultValue: '#1184a9' },
            },
            opacity: { whenState: { isDimmed: true, isHovered: false }, then: 0.4, else: 1 },
            depth: {
              whenState: 'isHovered',
              then: 'hoveredNode',
              else: {
                whenState: 'isFocused',
                then: 'focusedNode',
                else: { whenState: 'isSelected', then: 'topNodes', else: 'nodes' },
              },
            },
            labelDepth: {
              whenState: 'isHovered',
              then: 'hoveredNode',
              else: {
                whenState: 'isFocused',
                then: 'focusedNode',
                else: { whenState: 'isSelected', then: 'selectionLabels', else: 'nodes' },
              },
            },
            labelSize: 11,
            labelColor: '#344955',
            labelVisibility: {
              whenState: 'isHovered',
              then: 'visible',
              else: {
                whenState: 'isInNeighborhood',
                then: 'visible',
                else: { whenState: 'isDimmed', then: 'hidden', else: 'auto' },
              },
            },
            backdropVisibility: {
              whenState: 'isHovered',
              then: 'visible',
              else: { whenState: 'isFocused', then: 'visible', else: 'hidden' },
            },
          },
          edges: {
            ...DEFAULT_STYLES.edges,
            head: 'arrow',
            parallelPath: 'curved',
            selfLoopPath: 'loop',
            color: {
              whenState: 'isHovered',
              then: ACTIVE_EDGE,
              else: {
                whenState: 'isSelected',
                then: ACTIVE_EDGE,
                else: { whenState: 'isDimmed', then: DIMMED_EDGE, else: { attribute: 'color' } },
              },
            },
            size: {
              whenState: 'isHovered',
              then: 3,
              else: { whenState: 'isSelected', then: 2, else: { attribute: 'size' } },
            },
            depth: {
              whenState: 'isHovered',
              then: 'hoveredEdge',
              else: { whenState: 'isSelected', then: 'topEdges', else: 'edges' },
            },
            labelDepth: {
              whenState: 'isHovered',
              then: 'hoveredEdge',
              else: 'selectionLabels',
            },
            labelSize: 10,
            labelColor: ACTIVE_EDGE,
            labelBackgroundColor: 'rgba(255, 255, 255, 0.9)',
            labelVisibility: {
              whenState: 'isHovered',
              then: 'visible',
              else: { whenState: 'isIncident', then: 'visible', else: 'hidden' },
            },
          },
        },
        settings: {
          itemSizesReference: 'screen',
          stagePadding: 45,
          enableEdgeEvents: true,
          renderEdgeLabels: true,
        },
      });
      rendererRef.current = renderer;
      renderer.on('enterNode', ({ node }) => {
        container.title = graph.getNodeAttribute(node, 'title');
      });
      renderer.on('leaveNode', () => container.removeAttribute('title'));
      renderer.on('enterEdge', ({ edge }) => {
        container.title = graph.getEdgeAttribute(edge, 'title');
      });
      renderer.on('leaveEdge', () => container.removeAttribute('title'));
      renderer.on('clickNode', ({ node }) => {
        container.focus({ preventScroll: true });
        selectItem('node', node);
      });
      renderer.on('clickEdge', ({ edge }) => {
        container.focus({ preventScroll: true });
        selectItem('edge', edge);
      });
      renderer.on('doubleClickNode', (payload) => {
        payload.preventSigmaDefault();
        expandRef.current(payload.node);
      });
      renderer.on('clickStage', clearSelection);
    } catch (reason) {
      renderer?.kill();
      rendererRef.current = null;
      container.replaceChildren();
      setError(`Could not display the RDF graph. WebGL2 is required. ${
        reason instanceof Error ? reason.message : 'Sigma could not start.'
      }`);
      return;
    }
    if (layout === 'full' && graph.order > 1) {
      const finishLayout = () => {
        worker?.terminate();
        layingOutRef.current = false;
        setLayingOut(false);
      };
      const failLayout = (message) => {
        finishLayout();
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
          finishLayout();
        };
        worker.onerror = () => failLayout('The background layout worker failed.');
        worker.onmessageerror = () => failLayout('Could not read the background layout result.');
        layingOutRef.current = true;
        setLayingOut(true);
        worker.postMessage(graph.export());
      } catch (reason) {
        failLayout(reason instanceof Error ? reason.message : 'The layout worker could not start.');
      }
    }
    return () => {
      worker?.terminate();
      renderer.kill();
      rendererRef.current = null;
      container.removeAttribute('title');
    };
  }, [graph, layout, clearSelection, selectItem]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (renderer) applyExplorationState(renderer, graph, nodeId, edgeId, typeKey);
  }, [graph, nodeId, edgeId, typeKey, version]);

  return (
    <div
      className="graph-explorer"
      onKeyDown={(event) => {
        if (event.key === 'Escape') clearSelection();
      }}
    >
      <div className="graph-explorer-bar">
        <form
          className="graph-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (results[0]) jumpTo(results[0].id);
          }}
        >
          <label className="filter-control">
            <span>Search and jump</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find any node in the loaded graph"
              aria-controls="graph-search-results"
            />
          </label>
          {query.trim() && (
            <ul id="graph-search-results" className="graph-search-results">
              {results.length ? results.map((node) => (
                <li key={node.id}>
                  <button type="button" onClick={() => jumpTo(node.id)} title={node.term.value}>
                    <span className={`graph-swatch graph-swatch-${node.shape}`} style={{ background: node.color }} aria-hidden="true" />
                    <span className="graph-search-label">
                      {node.label}{node.term.language && ` @${node.term.language}`}
                    </span>
                    {!graph.hasNode(node.id) && <span className="graph-search-hidden">hidden</span>}
                  </button>
                </li>
              )) : <li className="graph-search-empty">No matching nodes.</li>}
            </ul>
          )}
        </form>
        <button type="button" className="graph-button" onClick={onReset}>Reset graph</button>
      </div>
      <p className="view-help" role="status">
        Showing {graph.order.toLocaleString()} nodes and {graph.size.toLocaleString()} edges.
        {' '}Click a node or edge to inspect it. Double-click a node to expand, scroll to zoom and drag to pan.
        {layingOut && ' Computing force-directed layout…'}
        {notice && ` ${notice}`}
      </p>
      <ul className="graph-legend" aria-label="Node types">
        {index.legend.map((entry) => (
          <li key={entry.key}>
            <button
              type="button"
              aria-pressed={typeKey === entry.key}
              title={entry.title ?? `Highlight ${entry.label.toLowerCase()} nodes`}
              onClick={() => {
                setSelection(null);
                setNotice('');
                setTypeKey((key) => key === entry.key ? null : entry.key);
              }}
            >
              <span className={`graph-swatch graph-swatch-${entry.shape}`} style={{ background: entry.color }} aria-hidden="true" />
              {entry.label}
              <span className="graph-legend-count">{entry.count.toLocaleString()}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="graph-workspace">
        <div
          className="graph-frame"
          ref={containerRef}
          role="img"
          tabIndex={0}
          aria-label={`RDF graph with ${graph.order} nodes and ${graph.size} edges`}
          aria-busy={layingOut}
        />
        <GraphInspector
          graph={graph}
          index={index}
          node={nodeId ? index.nodes.get(nodeId) : null}
          edge={edgeId}
          layingOut={layingOut}
          onJumpTo={jumpTo}
          onInspectEdge={(edge) => selectItem('edge', edge)}
          onExpand={expand}
          onCenter={centerOn}
          onClear={() => {
            clearSelection();
            containerRef.current.focus({ preventScroll: true });
          }}
        />
      </div>
      {error && <p className="diagnostics" role="alert">{error}</p>}
    </div>
  );
}

function applyExplorationState(renderer, graph, nodeId, edgeId, typeKey) {
  const neighborhood = nodeId ? new Set([nodeId, ...graph.neighbors(nodeId)])
    : edgeId ? new Set(graph.extremities(edgeId)) : null;
  const selectedNodes = [];
  const dimmedNodes = [];
  const plainNodes = [];
  graph.forEachNode((node, { styleKey }) => {
    if (neighborhood ? neighborhood.has(node) : typeKey && styleKey === typeKey) {
      if (node !== nodeId) selectedNodes.push(node);
    } else {
      (neighborhood || typeKey ? dimmedNodes : plainNodes).push(node);
    }
  });
  const plainNodeState = { isDimmed: false, isSelected: false, isInNeighborhood: false, isFocused: false };
  const selectedNodeState = { ...plainNodeState, isSelected: true, isInNeighborhood: Boolean(neighborhood) };
  renderer.setNodesState(dimmedNodes, { ...plainNodeState, isDimmed: true });
  renderer.setNodesState(plainNodes, plainNodeState);
  renderer.setNodesState(selectedNodes, selectedNodeState);
  if (nodeId) renderer.setNodeState(nodeId, { ...selectedNodeState, isFocused: true });

  const selectedEdges = [];
  const dimmedEdges = [];
  const plainEdges = [];
  graph.forEachEdge((edge, attributes, source, target, sourceAttributes, targetAttributes) => {
    const selected = edgeId ? edge === edgeId
      : nodeId ? source === nodeId || target === nodeId
        : typeKey && (sourceAttributes.styleKey === typeKey || targetAttributes.styleKey === typeKey);
    if (selected) {
      selectedEdges.push(edge);
    } else {
      (neighborhood || typeKey ? dimmedEdges : plainEdges).push(edge);
    }
  });
  renderer.setEdgesState(selectedEdges, { isDimmed: false, isSelected: true, isIncident: Boolean(neighborhood) });
  renderer.setEdgesState(dimmedEdges, { isDimmed: true, isSelected: false, isIncident: false });
  renderer.setEdgesState(plainEdges, { isDimmed: false, isSelected: false, isIncident: false });
}
