import { fetchDataverseResponse } from './dataverse.js';
import { loadRdfStream, MAX_QUADS, MAX_VISIBLE_QUADS } from './load.js';
import { buildGraph } from './model.js';

let store;

self.onmessage = async ({ data }) => {
  if (data.type === 'full-graph') {
    try {
      const quadLimit = data.quadLimit ?? MAX_VISIBLE_QUADS;
      if (!Number.isInteger(quadLimit) || quadLimit < MAX_VISIBLE_QUADS || quadLimit > MAX_QUADS) {
        throw new Error(`The graph quad limit must be an integer between ${MAX_VISIBLE_QUADS} and ${MAX_QUADS}.`);
      }
      if (!store) throw new Error('The RDF Store is not ready.');
      const model = buildGraph(store, quadLimit);
      for (const node of model.nodes) node.term = node.term.toJSON();
      for (const edge of model.edges) edge.predicate = edge.predicate.toJSON();
      self.postMessage({ type: 'full-graph', model, quadLimit, requestId: data.requestId });
    } catch (reason) {
      self.postMessage({
        type: 'graph-error',
        requestId: data.requestId,
        message: reason instanceof Error ? reason.message : 'Could not prepare the force-directed graph.',
      });
    }
    return;
  }
  try {
    const { response, contentType, size } = await fetchDataverseResponse(data.search);
    self.postMessage({ type: 'metadata', contentType, size });
    const { store: loadedStore, ...result } = await loadRdfStream(response.body, {
      contentType,
      onProgress: (progress) => self.postMessage({ type: 'progress', ...progress }),
    });
    store = loadedStore;
    self.postMessage({
      type: 'done',
      ...result,
      size: size ?? (result.truncated || result.errors.length ? null : result.bytes),
    });
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : 'Unable to load the RDF file.',
    });
  }
};
