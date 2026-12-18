import { Parser, Store } from 'n3';

import { commonPrefixes, diagnosticFromError, parserFormat } from './parse.js';

export const MAX_QUADS = 200_000;
export const MAX_VISIBLE_QUADS = 10_000;
export const MAX_SOURCE_CHARS = 1_000_000;
export const MAX_SOURCE_LINES = 10_000;
const CHUNK_CHARS = 8_192;

export async function loadRdfStream(stream, { contentType = '', onProgress = () => {} } = {}) {
  const store = new Store();
  const quads = [];
  const prefixes = { ...commonPrefixes };
  const errors = [];
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const listeners = {};
  const limitReached = new Error('Preview limit reached');
  let source = '';
  let sourceLines = 1;
  let sourceTruncated = false;
  let truncated = false;
  let totalQuads = 0;
  let bytes = 0;
  let finished = false;
  let lastProgress = 0;

  const parser = new Parser({ format: parserFormat(contentType) });
  // N3 accepts an event-based input stream; adapt decoded browser chunks without Node streams.
  parser.parse({
    on(event, listener) {
      listeners[event] = listener;
      return this;
    },
  }, (error, quad) => {
    if (error) {
      errors.push(diagnosticFromError(error));
    } else if (quad) {
      if (store.addQuad(quad)) {
        totalQuads++;
        if (quads.length < MAX_VISIBLE_QUADS) quads.push(quad.toJSON());
      }
      if (totalQuads === MAX_QUADS) {
        truncated = true;
        throw limitReached;
      }
    }
  }, (prefix, term) => {
    prefixes[prefix] = term.value;
  });

  function write(text) {
    for (let offset = 0; offset < text.length && !errors.length; offset += CHUNK_CHARS) {
      const chunk = text.slice(offset, offset + CHUNK_CHARS);
      if (!sourceTruncated && totalQuads < MAX_VISIBLE_QUADS && source.length < MAX_SOURCE_CHARS
        && sourceLines <= MAX_SOURCE_LINES) {
        const remaining = chunk.slice(0, MAX_SOURCE_CHARS - source.length);
        const lines = remaining.split('\n');
        const kept = lines.slice(0, MAX_SOURCE_LINES - sourceLines + 1).join('\n');
        source += kept;
        sourceLines += kept.split('\n').length - 1;
        if (kept.length < chunk.length) sourceTruncated = true;
      } else {
        sourceTruncated = true;
      }
      listeners.data(chunk);
    }
  }

  onProgress({ quads: 0, bytes: 0 });
  try {
    while (!errors.length) {
      const { value, done } = await reader.read();
      if (done) {
        finished = true;
        write(decoder.decode());
        // Even an empty document needs a data event to initialize the N3 lexer.
        listeners.data(' ');
        listeners.end();
        break;
      }
      bytes += value.byteLength;
      write(decoder.decode(value, { stream: true }));
      const now = Date.now();
      if (now - lastProgress >= 100) {
        onProgress({ quads: totalQuads, bytes });
        lastProgress = now;
      }
    }
  } catch (error) {
    if (error !== limitReached) throw error;
  } finally {
    try {
      if (!finished) {
        if (errors.length) sourceTruncated = true;
        await reader.cancel();
      }
    } finally {
      reader.releaseLock();
    }
  }
  onProgress({ quads: totalQuads, bytes });

  return {
    store,
    quads,
    totalQuads,
    prefixes,
    errors,
    truncated,
    source,
    sourceTruncated,
    bytes,
  };
}
