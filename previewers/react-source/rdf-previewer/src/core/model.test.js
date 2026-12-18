import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';

import { buildGraph, groupBySubject, shortenIri } from './model.js';
import { parseRdf } from './parse.js';
import { createGraphPreview } from './graph.js';

test('parses Turtle and groups quads by subject', () => {
  const parsed = parseRdf(`
    @prefix ex: <https://example.org/> .
    ex:a ex:name "Ada" ;
         ex:knows _:friend .
    _:friend ex:name "Grace" .
  `);

  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.quads.length, 3);
  assert.equal(groupBySubject(parsed.quads).length, 2);
  assert.equal(shortenIri('https://example.org/a', parsed.prefixes), 'ex:a');
});

test('returns diagnostics for invalid RDF', () => {
  const parsed = parseRdf('@prefix ex: <https://example.org/> . ex:a ex:name "unterminated');
  assert.equal(parsed.errors.length, 1);
  assert.ok(parsed.errors[0].line >= 1);
});

test('builds graph nodes and predicate edges', () => {
  const { quads } = parseRdf('<urn:a> <urn:p> <urn:b> .');
  const graph = buildGraph(quads);
  assert.equal(graph.nodes.length, 2);
  assert.equal(graph.edges.length, 1);
  assert.equal(graph.edges[0].predicate.value, 'urn:p');
});

test('limits the circular preview to 60 nodes and filters before applying the cap', () => {
  const { quads, prefixes } = parseRdf(Array.from({ length: 65 }, (_, index) => (
    `<https://example.org/node${index}> <urn:p> <https://example.org/node${(index + 1) % 65}> .`
  )).join('\n'));
  const model = buildGraph(quads);
  const preview = createGraphPreview(model, prefixes);
  assert.equal(preview.graph.order, 60);
  assert.equal(preview.graph.size, 59);
  assert.equal(preview.truncated, true);
  const positions = new Set();
  preview.graph.forEachNode((id, { x, y }) => {
    assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-10);
    positions.add(`${x},${y}`);
  });
  assert.equal(positions.size, 60);

  const filtered = createGraphPreview(model, { ex: 'https://example.org/' }, ' EX:NODE6 ');
  assert.equal(filtered.graph.order, 6);
  assert.equal(filtered.graph.size, 4);
  assert.equal(filtered.truncated, false);
  assert.ok(filtered.graph.hasNode('NamedNode:https://example.org/node64'));
  assert.ok(!filtered.graph.hasNode('NamedNode:https://example.org/node5'));
  assert.equal(createGraphPreview(model, prefixes, 'no match').graph.order, 0);

  const full = createGraphPreview(model, prefixes, '', 'full');
  assert.equal(full.graph.order, 65);
  assert.equal(full.graph.size, 65);
  assert.equal(full.truncated, false);
  assert.ok(full.graph.hasNode('NamedNode:https://example.org/node64'));
  const filteredFull = createGraphPreview(model, prefixes, 'node', 'full');
  assert.equal(filteredFull.graph.order, 65);
  assert.equal(filteredFull.graph.size, 65);
  assert.equal(createGraphPreview(model, prefixes, 'no match', 'full').graph.order, 0);
});

test('preserves parallel predicates, reverse edges, self-loops and RDF node colors for Sigma', () => {
  const { quads, prefixes } = parseRdf(`
    @prefix ex: <https://example.org/> .
    ex:a ex:p ex:b ; ex:q ex:b ; ex:p ex:a ; ex:name "Ada" ; ex:child _:b .
    ex:b ex:p ex:a .
  `);
  const { graph } = createGraphPreview(buildGraph(quads), prefixes);
  assert.equal(graph.order, 4);
  assert.equal(graph.size, 6);
  const a = 'NamedNode:https://example.org/a';
  const b = 'NamedNode:https://example.org/b';
  assert.equal(graph.outEdges(a, b).length, 2);
  assert.equal(graph.outEdges(b, a).length, 1);
  assert.equal(graph.outEdges(a, a).length, 1);
  assert.equal(graph.getNodeAttribute(a, 'label'), 'ex:a');
  assert.equal(graph.getNodeAttribute(a, 'color'), '#1184a9');
  assert.equal(graph.getNodeAttribute('Literal:Ada', 'color'), '#d58a20');
  const blank = graph.findNode((id) => id.startsWith('BlankNode:'));
  assert.equal(graph.getNodeAttribute(blank, 'color'), '#8652ac');
  assert.deepEqual(graph.outEdges(a, b).map(
    (edge) => graph.getEdgeAttribute(edge, 'label'),
  ).sort(), ['ex:p', 'ex:q']);
});

test('computes finite force-directed positions for every full-graph node in a worker', { timeout: 10_000 }, async (t) => {
  const { quads, prefixes } = parseRdf(Array.from({ length: 65 }, (_, index) => (
    `<urn:hub> <urn:p> <urn:node${index}> .`
  )).join('\n'));
  const { graph } = createGraphPreview(buildGraph(quads), prefixes, '', 'full');
  const worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    globalThis.self = { postMessage: (data) => parentPort.postMessage(data) };
    import(workerData.module).then(() => self.onmessage({ data: workerData.graph }));
  `, {
    eval: true,
    workerData: {
      module: new URL('./layout.worker.js', import.meta.url).href,
      graph: graph.export(),
    },
  });
  t.after(() => worker.terminate());
  const [result] = await once(worker, 'message');
  assert.equal(result.type, 'done');
  assert.deepEqual(Object.keys(result.positions).sort(), graph.nodes().sort());
  assert.ok(Object.values(result.positions).every(
    ({ x, y }) => Number.isFinite(x) && Number.isFinite(y),
  ));
  assert.ok(graph.someNode((id, { x, y }) => (
    Math.hypot(result.positions[id].x - x, result.positions[id].y - y) > 0.1
  )));
});
