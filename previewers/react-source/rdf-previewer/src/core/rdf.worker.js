import { fetchDataverseResponse } from './dataverse.js';
import { loadRdfStream } from './load.js';

self.onmessage = async ({ data: { search } }) => {
  try {
    const { response, contentType, size } = await fetchDataverseResponse(search);
    self.postMessage({ type: 'metadata', contentType, size });
    const result = await loadRdfStream(response.body, {
      contentType,
      onProgress: (progress) => self.postMessage({ type: 'progress', ...progress }),
    });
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
