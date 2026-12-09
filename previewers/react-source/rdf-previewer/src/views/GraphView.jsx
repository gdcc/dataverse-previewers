import { useMemo, useState } from 'react';

import { buildGraph, termLabel } from '../core/model';

const WIDTH = 900;
const HEIGHT = 560;
const MAX_NODES = 60;

/**
 * @description Renders an interactive graph view of RDF triples.
 * Provides a filterable graph overview for exploring relationships without
 * overwhelming the view when an RDF file contains many nodes.
 */
export default function GraphView({ quads, prefixes }) {
  const [filter, setFilter] = useState('');
  const graph = useMemo(() => buildGraph(quads), [quads]);
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const matchingNodes = graph.nodes.filter(
      (node) => !needle || termLabel(node.term, prefixes).toLowerCase().includes(needle),
    );
    const selected = new Set(matchingNodes.slice(0, MAX_NODES).map((node) => node.id));
    const edges = graph.edges.filter(
      (edge) => selected.has(edge.source) && selected.has(edge.target),
    );
    return {
      nodes: graph.nodes.filter((node) => selected.has(node.id)),
      edges,
      truncated: matchingNodes.length > MAX_NODES,
    };
  }, [graph, prefixes, filter]);

  const radiusX = WIDTH * 0.38;
  const radiusY = HEIGHT * 0.38;
  const positions = new Map(visible.nodes.map((node, index) => {
    const angle = (index / Math.max(visible.nodes.length, 1)) * Math.PI * 2 - Math.PI / 2;
    return [node.id, {
      x: WIDTH / 2 + Math.cos(angle) * radiusX,
      y: HEIGHT / 2 + Math.sin(angle) * radiusY,
    }];
  }));

  return (
    <div className="graph-view">
      <div className="view-toolbar">
        <h2>Graph</h2>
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
      <p className="view-help">
        Showing {visible.nodes.length} nodes and {visible.edges.length} edges.
        {' '}Type a filter to focus the graph
        {visible.truncated && ` (limited to ${MAX_NODES} nodes)`}.
      </p>
      {visible.nodes.length ? (
        <div className="graph-frame">
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="RDF graph">
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" />
              </marker>
            </defs>
            {visible.edges.map((edge, index) => {
              const start = positions.get(edge.source);
              const end = positions.get(edge.target);
              if (!start || !end) return null;
              return (
                <g key={`${edge.source}-${edge.predicate.id}-${edge.target}-${index}`}>
                  <line
                    className="graph-edge"
                    x1={start.x}
                    y1={start.y}
                    x2={end.x}
                    y2={end.y}
                    markerEnd="url(#arrow)"
                  />
                  <title>{termLabel(edge.predicate, prefixes)}</title>
                </g>
              );
            })}
            {visible.nodes.map((node) => {
              const position = positions.get(node.id);
              return (
                <g className={`graph-node ${node.term.termType.toLowerCase()}`} key={node.id}>
                  <circle cx={position.x} cy={position.y} r="8" />
                  <text x={position.x} y={position.y - 13}>
                    <title>{node.term.value}</title>
                    {truncate(termLabel(node.term, prefixes), 32)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      ) : <p className="empty-state">No graph nodes match this filter.</p>}
    </div>
  );
}

function truncate(value, length) {
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}
