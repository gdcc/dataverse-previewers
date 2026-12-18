import { MultiDirectedGraph } from 'graphology';

import { termLabel } from './model.js';

export const MAX_GRAPH_NODES = 60;

export function createGraphPreview(model, prefixes, filter = '', layout = 'circular') {
  const needle = filter.trim().toLowerCase();
  const matchingNodes = model.nodes.filter(
    (node) => !needle || termLabel(node.term, prefixes).toLowerCase().includes(needle),
  );
  const nodes = layout === 'full' ? matchingNodes : matchingNodes.slice(0, MAX_GRAPH_NODES);
  const graph = new MultiDirectedGraph();

  nodes.forEach(({ id, term }, index) => {
    const angle = Math.PI / 2 - (index / nodes.length) * Math.PI * 2;
    const label = termLabel(term, prefixes);
    graph.addNode(id, {
      x: Math.cos(angle),
      y: Math.sin(angle),
      label: label.length > 32 ? `${label.slice(0, 31)}\u2026` : label,
      title: term.value,
      size: 8,
      color: term.termType === 'Literal' ? '#d58a20'
        : term.termType === 'BlankNode' ? '#8652ac' : '#1184a9',
    });
  });

  for (const edge of model.edges) {
    if (graph.hasNode(edge.source) && graph.hasNode(edge.target)) {
      graph.addDirectedEdge(edge.source, edge.target, {
        label: termLabel(edge.predicate, prefixes),
        title: edge.predicate.value,
        size: 1.2,
        color: '#aabac2',
      });
    }
  }

  return { graph, truncated: matchingNodes.length > nodes.length };
}
