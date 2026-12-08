import assert from 'node:assert/strict';
import test from 'node:test';

import { buildGraph, groupBySubject, shortenIri } from './model.js';
import { parseRdf } from './parse.js';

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
