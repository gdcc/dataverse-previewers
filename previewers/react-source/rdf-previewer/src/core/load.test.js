import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { DataFactory } from 'n3';

import {
  loadRdfStream, MAX_QUADS, MAX_VISIBLE_QUADS, MAX_SOURCE_CHARS, MAX_SOURCE_LINES,
} from './load.js';

const encoder = new TextEncoder();

function textStream(...chunks) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

test('streams split UTF-8, prefixes, literals, blank nodes and named graphs without losing term types', async () => {
  const text = '@prefix ex: <https://example.org/> .\n'
    + 'ex:graph { ex:a ex:p "café"@fr; ex:q _:b . _:b ex:p "7"^^ex:number . }';
  const bytes = encoder.encode(text);
  const split = bytes.indexOf(0xc3) + 1;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice(0, split));
      controller.enqueue(bytes.slice(split));
      controller.close();
    },
  });
  const result = await loadRdfStream(stream, { contentType: 'application/trig' });
  const quads = structuredClone(result.quads).map((quad) => DataFactory.fromQuad(quad));
  assert.deepEqual(result.errors, []);
  assert.equal(result.totalQuads, 3);
  assert.equal(result.source, text);
  assert.equal(result.sourceTruncated, false);
  assert.equal(result.prefixes.ex, 'https://example.org/');
  assert.equal(quads[0].object.value, 'café');
  assert.equal(quads[0].object.language, 'fr');
  assert.equal(quads[0].graph.value, 'https://example.org/graph');
  assert.equal(quads[1].object.termType, 'BlankNode');
  assert.equal(quads[2].object.datatype.value, 'https://example.org/number');
});

test('cancels reading at the Store limit and returns only the first 10,000 for preview', async () => {
  let next = 0;
  let cancelled = false;
  const progress = [];
  const stream = new ReadableStream({
    pull(controller) {
      const start = next;
      let chunk = '';
      for (; next < start + 500; next++) {
        chunk += `<urn:s${next}> <urn:p> "${next}" .\n`;
      }
      controller.enqueue(encoder.encode(chunk));
    },
    cancel() {
      cancelled = true;
    },
  }, { highWaterMark: 0 });
  const result = await loadRdfStream(stream, {
    contentType: 'application/n-triples',
    onProgress: (value) => progress.push(value),
  });
  assert.equal(cancelled, true);
  assert.ok(next <= MAX_QUADS + 500);
  assert.equal(result.totalQuads, MAX_QUADS);
  assert.equal(result.store.size, MAX_QUADS);
  assert.equal(result.quads.length, MAX_VISIBLE_QUADS);
  assert.equal(result.quads[0].subject.value, 'urn:s0');
  assert.equal(result.quads.at(-1).subject.value, 'urn:s9999');
  assert.equal(result.truncated, true);
  assert.equal(result.sourceTruncated, true);
  assert.ok(result.source.split('\n').length <= MAX_SOURCE_LINES);
  assert.deepEqual(result.errors, []);
  assert.equal(progress[0].quads, 0);
  assert.equal(progress.at(-1).quads, MAX_QUADS);
});

test('loading worker defaults to 10,000 graph quads and honors larger limits without refetching', { timeout: 10_000 }, async (t) => {
  const source = Array.from({ length: MAX_VISIBLE_QUADS + 1 }, (_, index) => (
    `<https://example.org/s${index}> <https://example.org/p> <https://example.org/o> .`
  )).join('\n');
  const worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    let fetchCount = 0;
    globalThis.fetch = async () => {
      fetchCount++;
      return new Response(workerData.source, { headers: { 'Content-Type': 'text/turtle' } });
    };
    globalThis.self = {
      postMessage: (data) => parentPort.postMessage({ ...data, fetchCount }),
    };
    import(workerData.module).then(() => {
      parentPort.on('message', (data) => self.onmessage({ data }));
      self.onmessage({ data: { search: '?siteUrl=https://example.org&fileid=1' } });
    });
  `, {
    eval: true,
    workerData: {
      module: new URL('./rdf.worker.js', import.meta.url).href,
      source,
    },
  });
  t.after(() => worker.terminate());
  const loaded = await new Promise((resolve, reject) => {
    worker.on('error', reject);
    worker.on('message', (data) => {
      if (data.type === 'done') resolve(data);
      if (data.type === 'error') reject(new Error(data.message));
    });
  });
  assert.equal(loaded.quads.length, MAX_VISIBLE_QUADS);
  assert.equal(loaded.totalQuads, MAX_VISIBLE_QUADS + 1);
  assert.equal('store' in loaded, false);
  assert.equal(loaded.quads.some((quad) => quad.subject.value.endsWith('/s10000')), false);

  const overviewResponse = once(worker, 'message');
  worker.postMessage({ type: 'overview', classId: null, propertyId: null, requestId: 'overview' });
  const [overview] = await overviewResponse;
  assert.equal(overview.type, 'overview');
  assert.equal(overview.requestId, 'overview');
  assert.equal(overview.summary.subjects, MAX_VISIBLE_QUADS + 1);
  assert.equal(overview.facets.properties[0].count, MAX_VISIBLE_QUADS + 1);
  assert.equal(overview.fetchCount, 1);

  for (const [requestId, quadLimit] of [undefined, MAX_VISIBLE_QUADS + 1, MAX_QUADS, MAX_VISIBLE_QUADS].entries()) {
    const response = once(worker, 'message');
    worker.postMessage({ type: 'full-graph', quadLimit, requestId });
    const [result] = await response;
    const expectedQuads = Math.min(quadLimit ?? MAX_VISIBLE_QUADS, loaded.totalQuads);
    assert.equal(result.type, 'full-graph');
    assert.equal(result.requestId, requestId);
    assert.equal(result.quadLimit, quadLimit ?? MAX_VISIBLE_QUADS);
    assert.equal(result.fetchCount, 1);
    assert.equal(result.model.edges.length, expectedQuads);
    assert.equal(result.model.nodes.some((node) => (
      node.term.value === 'https://example.org/s10000'
    )), expectedQuads > MAX_VISIBLE_QUADS);
    assert.equal(result.model.edges.at(-1).predicate.value, 'https://example.org/p');
  }
  for (const quadLimit of [MAX_VISIBLE_QUADS - 1, MAX_QUADS + 1, 25_000.5]) {
    const response = once(worker, 'message');
    worker.postMessage({ type: 'full-graph', quadLimit, requestId: 'invalid' });
    const [result] = await response;
    assert.equal(result.type, 'graph-error');
    assert.equal(result.requestId, 'invalid');
    assert.match(result.message, /graph quad limit must be an integer between/);
  }
});

test('stops within a chunk at the limit without parsing a malformed remainder', async () => {
  let text = '<urn:s> <urn:p> ';
  text += Array.from({ length: MAX_QUADS + 1 }, (_, index) => `"${index}"`).join(', ');
  text += '; invalid RDF';
  const result = await loadRdfStream(textStream(text));
  assert.equal(result.totalQuads, MAX_QUADS);
  assert.equal(result.quads.length, MAX_VISIBLE_QUADS);
  assert.equal(result.truncated, true);
  assert.deepEqual(result.errors, []);
  assert.ok(result.source.length <= MAX_SOURCE_CHARS);
});

test('deduplicates stored and displayed quads while preserving first occurrence order', async () => {
  const first = '<urn:a> <urn:p> <urn:b> .\n';
  const second = '<urn:c> <urn:p> <urn:d> .\n';
  const result = await loadRdfStream(textStream(first, second, first));
  assert.equal(result.totalQuads, 2);
  assert.equal(result.quads.length, 2);
  assert.equal(result.quads[1].subject.value, 'urn:c');
  assert.equal(result.truncated, false);
});

test('reports genuine syntax errors, including errors after the source preview ends', async () => {
  const result = await loadRdfStream(textStream(
    '# comment\n'.repeat(MAX_SOURCE_LINES + 2),
    '<urn:s> <urn:p> "unterminated',
  ));
  assert.equal(result.errors.length, 1);
  assert.ok(result.errors[0].line > MAX_SOURCE_LINES);
  assert.equal(result.truncated, false);
  assert.equal(result.sourceTruncated, true);
  assert.equal(result.source.split('\n').length, MAX_SOURCE_LINES);
  assert.equal(result.source.includes('unterminated'), false);
});

test('cancels on an early syntax error and marks unread source as partial', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('invalid RDF .\n'));
    },
    cancel() {
      cancelled = true;
    },
  });
  const result = await loadRdfStream(stream);
  assert.equal(cancelled, true);
  assert.equal(result.errors.length, 1);
  assert.equal(result.sourceTruncated, true);
  assert.equal(result.truncated, false);
});

test('caps retained source characters even for long literals and continues parsing', async () => {
  const text = `<urn:s> <urn:p> "${'x'.repeat(MAX_SOURCE_CHARS + 100)}" .`;
  const result = await loadRdfStream(textStream(text));
  assert.equal(result.source.length, MAX_SOURCE_CHARS);
  assert.equal(result.sourceTruncated, true);
  assert.equal(result.totalQuads, 1);
  assert.deepEqual(result.errors, []);
});

test('accepts empty input and reports final syntax errors instead of truncation', async () => {
  const empty = await loadRdfStream(textStream());
  assert.equal(empty.totalQuads, 0);
  assert.deepEqual(empty.errors, []);
  const invalid = await loadRdfStream(textStream('<urn:s> <urn:p> "unfinished'));
  assert.equal(invalid.errors.length, 1);
  assert.equal(invalid.truncated, false);
});

test('surfaces interrupted downloads and releases the reader', async () => {
  const stream = new ReadableStream({
    pull(controller) {
      controller.error(new Error('Connection interrupted'));
    },
  });
  await assert.rejects(loadRdfStream(stream), /Connection interrupted/);
  assert.equal(stream.locked, false);
});
