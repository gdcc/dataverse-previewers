import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { Store } from 'n3';

import { buildGraph, groupBySubject, shortenIri } from './model.js';
import { parseRdf } from './parse.js';
import { queryOverview, summarizeOverview } from './overview.js';
import {
  createGraphIndex, createGraphPreview, expandNode, getNodeRelationships, hiddenNeighborCount,
  revealNode, searchNodes,
} from './graph.js';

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

test('ranks RDF facets and counts typed literals only within the selected class', () => {
  const { quads, errors } = parseRdf(`
    <urn:alice> a <urn:Person>; <urn:score> 3, "3", <urn:other> .
    <urn:bob> a <urn:Person>; <urn:score> 3 .
    <urn:other> a <urn:Other>; <urn:score> 9; <urn:exclusive> "hidden" .
    <urn:g> { <urn:alice> a <urn:Person> . }
    ${Array.from({ length: 11 }, (_, i) => `<urn:extra${i}> a <urn:Class${i}> .`).join('\n')}
  `, { format: 'TriG' });
  assert.deepEqual(errors, []);
  const store = new Store(quads);
  const summary = summarizeOverview(store);
  assert.deepEqual([summary.subjects, summary.predicates, summary.objects], [14, 3, 18]);
  assert.equal(summary.classes.length, 10);
  assert.deepEqual(summary.classes.slice(0, 1).map(({ id, count }) => [id, count]), [['urn:Person', 2]]);
  const scoped = queryOverview(store, summary, 'urn:Person', ['urn:score']);
  assert.ok(!scoped.properties.some(({ id }) => id === 'urn:exclusive'));
  assert.deepEqual(scoped.path, [], 'a property with both literals and links stays in the value preview');
  assert.equal(scoped.propertyId, 'urn:score');
  assert.equal(scoped.valueCount, 2);
  assert.deepEqual(scoped.values.map(({ term, count }) => [term.datatype.value, count]), [
    ['http://www.w3.org/2001/XMLSchema#integer', 2],
    ['http://www.w3.org/2001/XMLSchema#string', 1],
  ]);
  assert.ok(queryOverview(store, summary, null, ['urn:score']).values.some(({ term }) => term.value === '9'));
});

test('follows structured property paths to the properties of distinct linked resources', () => {
  const { quads, errors } = parseRdf(`
    <urn:alice> a <urn:Person>; <urn:profile> _:shared, <urn:public> .
    <urn:bob> a <urn:Person>; <urn:profile> _:shared .
    <urn:staff> a <urn:Staff>; <urn:profile> [ <urn:secret> "Private" ] .
    _:shared <urn:name> "Shared"; <urn:address> [ <urn:city> "Delft" ] .
    <urn:public> <urn:name> "Public"; <urn:missing> <urn:undescribed> .
  `);
  assert.deepEqual(errors, []);
  const store = new Store(quads);
  const summary = summarizeOverview(store);
  const profile = queryOverview(store, summary, 'urn:Person', ['urn:profile']);
  assert.deepEqual(profile.path.map(({ id }) => id), ['urn:profile']);
  assert.deepEqual(profile.properties.map(({ id, count }) => [id, count]), [
    ['urn:name', 2], ['urn:address', 1], ['urn:missing', 1],
  ]);
  assert.equal(profile.propertyId, null);

  const city = queryOverview(store, summary, 'urn:Person', ['urn:profile', 'urn:address', 'urn:city']);
  assert.deepEqual(city.path.map(({ id }) => id), ['urn:profile', 'urn:address']);
  assert.deepEqual(city.properties.map(({ id }) => id), ['urn:city']);
  assert.equal(city.propertyId, 'urn:city');
  assert.deepEqual(city.values.map(({ term }) => term.value), ['Delft']);

  const missing = queryOverview(store, summary, 'urn:Person', ['urn:profile', 'urn:missing']);
  assert.deepEqual(missing.path.map(({ id }) => id), ['urn:profile', 'urn:missing']);
  assert.deepEqual(missing.properties, []);
});

test('expands properties beyond the top ten without changing the property path or literal selection', () => {
  const { quads } = parseRdf(`
    <urn:alice> a <urn:Person>; <urn:profile> <urn:details> .
    <urn:details> <urn:name> "Alice" .
    ${Array.from({ length: 10 }, (_, i) => `<urn:details> <urn:p${i}> "${i}" .`).join('\n')}
    <urn:unrelated> <urn:extra> "Outside path" .
  `);
  const store = new Store(quads);
  const summary = summarizeOverview(store);
  const selection = ['urn:profile', 'urn:name'];
  const limited = queryOverview(store, summary, 'urn:Person', selection);
  const expanded = queryOverview(store, summary, 'urn:Person', selection, true);

  assert.equal(limited.propertyCount, 11);
  assert.equal(limited.properties.length, 10);
  assert.equal(expanded.properties.length, 11);
  assert.deepEqual(expanded.properties.slice(0, 10), limited.properties);
  assert.ok(!expanded.properties.some(({ id }) => id === 'urn:extra'));
  assert.deepEqual(expanded.path, limited.path);
  assert.equal(expanded.classId, 'urn:Person');
  assert.equal(expanded.propertyId, 'urn:name');
  assert.deepEqual(expanded.values.map(({ term }) => term.value), ['Alice']);

  const classScope = queryOverview(store, summary, 'urn:Person', []);
  assert.equal(classScope.propertyCount, classScope.properties.length);
});

test('returns successively larger ranked literal lists without changing the property scope', () => {
  const { quads } = parseRdf(`
    <urn:alice> a <urn:Person>; <urn:profile> <urn:details> .
    ${Array.from({ length: 23 }, (_, i) => `<urn:details> <urn:tag> "tag${i}" .`).join('\n')}
    <urn:bob> a <urn:Other>; <urn:profile> [ <urn:tag> "outside scope" ] .
  `);
  const store = new Store(quads);
  const summary = summarizeOverview(store);
  const selection = ['urn:profile', 'urn:tag'];
  const first = queryOverview(store, summary, 'urn:Person', selection);
  const next = queryOverview(store, summary, 'urn:Person', selection, false, 20);
  const last = queryOverview(store, summary, 'urn:Person', selection, false, 30);
  assert.deepEqual([first.values.length, next.values.length, last.values.length], [10, 20, 23]);
  assert.deepEqual(first.values, next.values.slice(0, 10));
  assert.deepEqual(next.values, last.values.slice(0, 20));
  assert.equal(last.valueCount, 23);
  assert.ok(!last.values.some(({ term }) => term.value === 'outside scope'));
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
  const literal = graph.findNode((id) => id.startsWith('Literal:'));
  assert.equal(graph.getNodeAttribute(literal, 'color'), '#d58a20');
  const blank = graph.findNode((id) => id.startsWith('BlankNode:'));
  assert.equal(graph.getNodeAttribute(blank, 'color'), '#8652ac');
  assert.deepEqual(graph.outEdges(a, b).map(
    (edge) => graph.getEdgeAttribute(edge, 'label'),
  ).sort(), ['ex:p', 'ex:q']);
});

test('styles graph nodes by rdf:type and term kind with a legend', () => {
  const { quads, prefixes } = parseRdf(`
    @prefix ex: <https://example.org/> .
    ex:a a ex:Person ; ex:name "Ada" ; ex:knows ex:b, _:c .
    ex:b a ex:Person, ex:Agent .
    _:c a ex:Agent .
    ex:d ex:p ex:a .
  `);
  const index = createGraphIndex(buildGraph(quads), prefixes);
  const node = (id) => index.nodes.get(id);
  const a = node('NamedNode:https://example.org/a');
  const b = node('NamedNode:https://example.org/b');
  const c = [...index.nodes.values()].find(({ term }) => term.termType === 'BlankNode');
  assert.equal(a.styleKey, 'type:NamedNode:https://example.org/Person');
  assert.equal(b.styleKey, 'type:NamedNode:https://example.org/Agent', 'frequency ties are broken by IRI');
  assert.notEqual(a.color, b.color);
  assert.equal(c.shape, 'diamond');
  assert.notEqual(c.color, '#8652ac');
  assert.equal([...index.nodes.values()].find(({ term }) => term.termType === 'Literal').shape, 'square');
  assert.equal(node('NamedNode:https://example.org/Person').styleKey, 'class');
  assert.equal(node('NamedNode:https://example.org/d').styleKey, 'resource');
  assert.ok(node('NamedNode:https://example.org/Person').size > node('NamedNode:https://example.org/d').size);
  assert.deepEqual(index.legend.map(({ key }) => key), [
    'type:NamedNode:https://example.org/Agent', 'type:NamedNode:https://example.org/Person',
    'resource', 'class', 'literal',
  ]);
  const { graph } = createGraphPreview(index.model, prefixes, '', 'circular', index);
  assert.equal(graph.getNodeAttribute(c.id, 'shape'), 'diamond');
  assert.equal(graph.getNodeAttribute(a.id, 'styleKey'), a.styleKey);
});

test('expands hidden neighbors in batches and reveals or searches any indexed node', () => {
  const { quads, prefixes } = parseRdf([
    ...Array.from({ length: 70 }, (_, i) => `<urn:hub> <urn:p> <urn:leaf${i}> .`),
    '<urn:leaf69> <urn:q> <urn:far> .',
    '<urn:leaf0> <urn:q> <urn:leaf1> .',
  ].join('\n'));
  const index = createGraphIndex(buildGraph(quads), prefixes);
  const { graph } = createGraphPreview(index.model, prefixes, 'hub', 'circular', index);
  const hub = 'NamedNode:urn:hub';
  assert.equal(graph.order, 1);
  assert.equal(hiddenNeighborCount(graph, index, hub), 70);

  assert.equal(expandNode(graph, index, hub).length, 50);
  assert.equal(graph.order, 51);
  assert.equal(graph.size, 51, 'edges between newly added neighbors are included');
  assert.equal(hiddenNeighborCount(graph, index, hub), 20);
  assert.equal(expandNode(graph, index, hub).length, 20);
  assert.deepEqual(expandNode(graph, index, hub), []);
  graph.forEachNode((id, { x, y }) => assert.ok(Number.isFinite(x) && Number.isFinite(y)));

  assert.deepEqual(searchNodes(index, 'FAR').map(({ id }) => id), ['NamedNode:urn:far']);
  assert.equal(searchNodes(index, 'leaf').length, 8);
  assert.equal(revealNode(graph, index, 'NamedNode:urn:far'), true);
  assert.equal(revealNode(graph, index, 'NamedNode:urn:far'), false);
  assert.equal(graph.outEdges('NamedNode:urn:leaf69', 'NamedNode:urn:far').length, 1);
});

test('keeps literal language and datatype distinct for graph inspection', () => {
  const { quads } = parseRdf('<urn:a> <urn:p> "1"@en, "1"@fr, "1"^^<urn:number>, "1" .');
  const model = buildGraph(quads);
  const literals = model.nodes.filter(({ term }) => term.termType === 'Literal');
  assert.equal(literals.length, 4);
  assert.equal(new Set(model.edges.map(({ target }) => target)).size, 4);
  assert.deepEqual(literals.map(({ term }) => term.language || term.datatype.value), [
    'en', 'fr', 'urn:number', 'http://www.w3.org/2001/XMLSchema#string',
  ]);
});

test('inspects paged incoming, outgoing and self-loop relationships, including hidden edges', () => {
  const { quads, prefixes, errors } = parseRdf(`
    <urn:context> { <urn:apple> <urn:likes> <urn:pear> . }
    <urn:peach> <urn:knows> <urn:apple> .
    <urn:apple> <urn:same> <urn:apple> .
  `, { format: 'TriG' });
  assert.deepEqual(errors, []);
  const model = buildGraph(quads);
  const index = createGraphIndex(model, prefixes);
  const node = index.nodes.get('NamedNode:urn:apple');
  const { graph } = createGraphPreview(model, prefixes, 'apple', 'circular', index);
  const first = getNodeRelationships(graph, index, node, 0, 2);
  const last = getNodeRelationships(graph, index, node, 2, 2);
  assert.deepEqual([...first, ...last].map(({ direction, other, shown }) => [direction, other.term.value, shown]), [
    ['Outgoing', 'urn:pear', false],
    ['Incoming', 'urn:peach', false],
    ['Self-loop', 'urn:apple', true],
  ]);
  assert.equal(first[0].predicate.value, 'urn:likes');
  assert.equal(first[0].graphName, 'urn:context');
  revealNode(graph, index, first[0].other.id);
  assert.equal(getNodeRelationships(graph, index, node, 0, 1)[0].shown, true);
  assert.equal(graph.getEdgeAttribute(first[0].key, 'graphName'), 'urn:context');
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
