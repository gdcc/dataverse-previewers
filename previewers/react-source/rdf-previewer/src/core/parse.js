import { Parser } from 'n3';

export function parserFormat(contentType) {
  if (/n-quads/i.test(contentType)) return 'N-Quads';
  if (/trig/i.test(contentType)) return 'TriG';
  if (/n-triples/i.test(contentType)) return 'N-Triples';
  return 'Turtle';
}

export function diagnosticFromError(error) {
  // extracts a source line number from an N3 parser error message
  const lineMatch = error?.message?.match(/line\s+(\d+)(?:\s+at|[,:])/i);
  const contextLine = error?.context?.line;
  return {
    line: Number.isFinite(contextLine) ? contextLine : Number(lineMatch?.[1] ?? 1),
    message: error?.message ?? 'The RDF could not be parsed.',
  };
}

export function parseRdf(source, options = {}) {
  const parser = new Parser({
    format: options.format ?? parserFormat(options.contentType ?? ''),
    baseIRI: options.baseIRI,
  });
  try {
    const quads = parser.parse(source);
    return {
      quads,
      errors: [],
      prefixes: { ...commonPrefixes, ...parser._prefixes },
    };
  } catch (error) {
    return {
      quads: [],
      errors: [diagnosticFromError(error)],
      prefixes: commonPrefixes,
    };
  }
}

export const commonPrefixes = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
  owl: 'http://www.w3.org/2002/07/owl#',
  dcterms: 'http://purl.org/dc/terms/',
  schema: 'https://schema.org/',
};
