const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const FACET_LIMIT = 10;

function countTerm(counts, term) {
  const entry = counts.get(term.id);
  if (entry) entry.count++;
  else counts.set(term.id, { term, count: 1 });
}

function topEntries(entries) {
  return [...entries.values()]
    .sort((a, b) => b.count - a.count || a.term.id.localeCompare(b.term.id))
    .slice(0, FACET_LIMIT)
    .map(({ term, count }) => ({ id: term.id, term: term.toJSON(), count }));
}

export function summarizeOverview(store) {
  const subjects = new Set();
  const objects = new Set();
  const properties = new Map();
  const classes = new Map();
  for (const { subject, predicate, object } of store) {
    subjects.add(subject.id);
    objects.add(object.id);
    countTerm(properties, predicate);
    if (predicate.value === RDF_TYPE && (object.termType === 'NamedNode' || object.termType === 'BlankNode')) {
      if (!classes.has(object.id)) classes.set(object.id, { term: object, members: new Set() });
      classes.get(object.id).members.add(subject.id);
    }
  }
  return {
    subjects: subjects.size,
    predicates: properties.size,
    objects: objects.size,
    classes: topEntries([...classes.values()].map(({ term, members }) => ({ term, count: members.size }))),
    properties: topEntries(properties),
  };
}

export function queryOverview(store, summary, classId, propertyId) {
  const members = classId === null ? null : store.getSubjects(RDF_TYPE, classId);
  function* matchingQuads(predicate) {
    if (members === null) yield* store.match(null, predicate);
    else for (const subject of members) yield* store.match(subject, predicate);
  }

  let properties = summary.properties;
  if (members !== null) {
    const counts = new Map();
    for (const { predicate } of matchingQuads(null)) countTerm(counts, predicate);
    properties = topEntries(counts);
  }
  const values = new Map();
  if (propertyId !== null) {
    for (const { object } of matchingQuads(propertyId)) {
      if (object.termType === 'Literal') countTerm(values, object);
    }
  }
  return { classId, propertyId, properties, values: topEntries(values), valueCount: values.size };
}
