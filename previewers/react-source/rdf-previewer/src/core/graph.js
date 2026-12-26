import { MultiDirectedGraph } from 'graphology';

import { termLabel } from './model.js';

export const MAX_GRAPH_NODES = 60;
export const MAX_EXPANSION_NODES = 50;
export const MAX_SEARCH_RESULTS = 8;

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const TYPE_PALETTE = ['#2a9d5c', '#d1495b', '#3d5a80', '#9c6644', '#0f9d9a', '#b5179e', '#6a994e', '#e07a5f'];
const BASE_STYLES = {
  resource: { label: 'Untyped resource', color: '#1184a9', shape: 'circle' },
  class: { label: 'Class (object of rdf:type)', color: '#253d4a', shape: 'circle' },
  'typed-other': { label: 'Other typed resource', color: '#5f7a87', shape: 'circle' },
  literal: { label: 'Literal', color: '#d58a20', shape: 'square' },
  blank: { label: 'Blank node', color: '#8652ac', shape: 'diamond' },
};

/**
 * Indexes a graph model once so previews, expansion and search can look up
 * labels, neighbours and rdf:type based styling without rescanning all edges.
 */
export function createGraphIndex(model, prefixes) {
  const nodes = new Map();
  for (const { id, term } of model.nodes) {
    const label = termLabel(term, prefixes);
    nodes.set(id, {
      id, term, label, search: `${label}\n${term.value}`.toLowerCase(), edges: [], types: [],
    });
  }

  const typeCounts = new Map();
  const classes = new Set();
  model.edges.forEach((edge, index) => {
    const source = nodes.get(edge.source);
    source.edges.push(index);
    if (edge.target !== edge.source) nodes.get(edge.target).edges.push(index);
    if (edge.predicate.value === RDF_TYPE && edge.target.startsWith('NamedNode:')) {
      if (!source.types.includes(edge.target)) {
        source.types.push(edge.target);
        typeCounts.set(edge.target, (typeCounts.get(edge.target) ?? 0) + 1);
      }
      classes.add(edge.target);
    }
  });

  const rankedTypes = [...typeCounts.entries()]
    .sort(([firstId, first], [secondId, second]) => second - first || firstId.localeCompare(secondId))
    .map(([id]) => id);
  const typeRank = new Map(rankedTypes.map((id, rank) => [id, rank]));
  const styles = { ...BASE_STYLES };
  rankedTypes.slice(0, TYPE_PALETTE.length).forEach((id, rank) => {
    styles[`type:${id}`] = {
      label: nodes.get(id).label, color: TYPE_PALETTE[rank], shape: 'circle', title: nodes.get(id).term.value,
    };
  });

  const legendCounts = new Map();
  for (const node of nodes.values()) {
    node.types.sort((first, second) => typeRank.get(first) - typeRank.get(second));
    const kind = node.term.termType === 'Literal' ? 'literal'
      : node.term.termType === 'BlankNode' ? 'blank' : 'resource';
    const primaryType = node.types[0];
    let styleKey = kind;
    if (kind !== 'literal' && primaryType) {
      styleKey = styles[`type:${primaryType}`] ? `type:${primaryType}` : 'typed-other';
    } else if (kind === 'resource' && classes.has(node.id)) {
      styleKey = 'class';
    }
    node.styleKey = styleKey;
    node.color = styles[styleKey].color;
    node.shape = BASE_STYLES[kind].shape;
    node.size = Math.min(16, 6 + Math.log2(node.edges.length + 1) * 2) + (classes.has(node.id) ? 3 : 0);
    legendCounts.set(styleKey, (legendCounts.get(styleKey) ?? 0) + 1);
  }

  const legend = Object.entries(styles)
    .filter(([key]) => legendCounts.has(key))
    .map(([key, style]) => ({ key, ...style, count: legendCounts.get(key) }))
    .sort((first, second) => Number(second.key.startsWith('type:')) - Number(first.key.startsWith('type:'))
      || (first.key.startsWith('type:') ? second.count - first.count : 0));

  return { model, prefixes, nodes, legend };
}

export function createGraphPreview(
  model, prefixes, filter = '', layout = 'circular', index = createGraphIndex(model, prefixes),
) {
  const needle = filter.trim().toLowerCase();
  const matchingNodes = model.nodes.filter(
    ({ id }) => !needle || index.nodes.get(id).label.toLowerCase().includes(needle),
  );
  const nodes = layout === 'full' ? matchingNodes : matchingNodes.slice(0, MAX_GRAPH_NODES);
  const graph = new MultiDirectedGraph();

  nodes.forEach(({ id }, position) => {
    const angle = Math.PI / 2 - (position / nodes.length) * Math.PI * 2;
    graph.addNode(id, nodeAttributes(index.nodes.get(id), Math.cos(angle), Math.sin(angle)));
  });

  index.model.edges.forEach((edge, edgeIndex) => {
    if (graph.hasNode(edge.source) && graph.hasNode(edge.target)) addModelEdge(graph, index, edgeIndex);
  });

  return { graph, truncated: matchingNodes.length > nodes.length };
}

export function neighborIds(index, nodeId) {
  const neighbors = new Set();
  for (const edgeIndex of index.nodes.get(nodeId)?.edges ?? []) {
    const { source, target } = index.model.edges[edgeIndex];
    neighbors.add(source === nodeId ? target : source);
  }
  neighbors.delete(nodeId);
  return [...neighbors];
}

export function hiddenNeighborCount(graph, index, nodeId) {
  return neighborIds(index, nodeId).filter((id) => !graph.hasNode(id)).length;
}

export function getNodeRelationships(graph, index, node, offset, limit) {
  return node.edges.slice(offset, offset + limit).map((edgeIndex) => {
    const { source, target, predicate, graphName } = index.model.edges[edgeIndex];
    const key = edgeKey(edgeIndex);
    const outgoing = source === node.id;
    return {
      key,
      direction: source === target ? 'Self-loop' : outgoing ? 'Outgoing' : 'Incoming',
      other: index.nodes.get(outgoing ? target : source),
      predicate,
      graphName,
      shown: graph.hasEdge(key),
    };
  });
}

/**
 * Adds up to `limit` hidden neighbours of a node around it and connects them
 * to every node already shown. Returns the ids of the nodes that were added.
 */
export function expandNode(graph, index, nodeId, limit = MAX_EXPANSION_NODES) {
  if (!graph.hasNode(nodeId)) return [];
  const added = neighborIds(index, nodeId).filter((id) => !graph.hasNode(id)).slice(0, limit);
  if (!added.length) return added;

  const { x, y } = graph.getNodeAttributes(nodeId);
  const radius = graphExtent(graph) * Math.min(0.25, 0.08 + added.length * 0.003);
  added.forEach((id, position) => {
    const angle = (position / added.length) * Math.PI * 2;
    graph.addNode(id, nodeAttributes(index.nodes.get(id), x + Math.cos(angle) * radius, y + Math.sin(angle) * radius));
  });
  connectNodes(graph, index, added);
  return added;
}

/** Ensures a node from the index is shown, placing it next to a visible neighbour. */
export function revealNode(graph, index, nodeId) {
  if (graph.hasNode(nodeId)) return false;
  const entry = index.nodes.get(nodeId);
  if (!entry) return false;
  const anchor = neighborIds(index, nodeId).find((id) => graph.hasNode(id));
  const extent = graphExtent(graph);
  let x = 0;
  let y = 0;
  if (anchor) {
    const attributes = graph.getNodeAttributes(anchor);
    const angle = Math.random() * Math.PI * 2;
    x = attributes.x + Math.cos(angle) * extent * 0.08;
    y = attributes.y + Math.sin(angle) * extent * 0.08;
  } else if (graph.order) {
    graph.forEachNode((id, attributes) => {
      x += attributes.x / graph.order;
      y += attributes.y / graph.order;
    });
  }
  graph.addNode(nodeId, nodeAttributes(entry, x, y));
  connectNodes(graph, index, [nodeId]);
  return true;
}

export function searchNodes(index, query, limit = MAX_SEARCH_RESULTS) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const results = [];
  for (const node of index.nodes.values()) {
    if (node.search.includes(needle)) {
      results.push(node);
      if (results.length === limit) break;
    }
  }
  return results;
}

function nodeAttributes(entry, x, y) {
  return {
    x,
    y,
    label: entry.label.length > 32 ? `${entry.label.slice(0, 31)}\u2026` : entry.label,
    title: entry.term.value,
    size: entry.size,
    color: entry.color,
    shape: entry.shape,
    styleKey: entry.styleKey,
  };
}

function edgeKey(edgeIndex) {
  return `e${edgeIndex}`;
}

function addModelEdge(graph, index, edgeIndex) {
  const key = edgeKey(edgeIndex);
  if (graph.hasEdge(key)) return;
  const edge = index.model.edges[edgeIndex];
  const isType = edge.predicate.value === RDF_TYPE;
  graph.addDirectedEdgeWithKey(key, edge.source, edge.target, {
    label: termLabel(edge.predicate, index.prefixes),
    title: edge.predicate.value,
    size: isType ? 1 : 1.2,
    color: isType ? '#c8d3d9' : '#aabac2',
    ...(edge.graphName === undefined ? {} : { graphName: edge.graphName }),
  });
}

function connectNodes(graph, index, nodeIds) {
  for (const id of nodeIds) {
    for (const edgeIndex of index.nodes.get(id).edges) {
      const { source, target } = index.model.edges[edgeIndex];
      if (graph.hasNode(source) && graph.hasNode(target)) addModelEdge(graph, index, edgeIndex);
    }
  }
}

function graphExtent(graph) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  graph.forEachNode((id, { x, y }) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  });
  const extent = Math.max(maxX - minX, maxY - minY);
  return Number.isFinite(extent) && extent > 0 ? extent : 2;
}
