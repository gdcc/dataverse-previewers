import { useMemo, useState } from 'react';

import { groupBySubject, termLabel } from '../core/model';

/**
 * @description Combines statements about a subject into a single card. 
 * Shows subject cards with shortened IRIs, linked resources, literals,
  and nested blank nodes. Provides links to local subjects and external resources.
 */
export default function ResourceView({ quads, prefixes }) {
  const [filter, setFilter] = useState('');
  const allGroups = useMemo(() => groupBySubject(quads), [quads]);
  const subjectGroups = useMemo(
    () => new Map(allGroups.map((group) => [group.term.id, group])),
    [allGroups],
  );
  const blankNodeParents = useMemo(() => {
    const parents = new Map();
    for (const quad of quads) {
      if (quad.object.termType === 'BlankNode' && !parents.has(quad.object.id)) {
        parents.set(quad.object.id, quad);
      }
    }
    return parents;
  }, [quads]);
  const subjectIds = useMemo(() => new Set(allGroups.map((group) => group.term.id)), [allGroups]);
  const topLevelGroups = useMemo(() => {
    const referencedBlankNodes = new Set(
      quads
        .filter((quad) => quad.object.termType === 'BlankNode')
        .map((quad) => quad.object.id),
    );
    return allGroups.filter(
      (group) => group.term.termType !== 'BlankNode'
        || !referencedBlankNodes.has(group.term.id),
    );
  }, [allGroups, quads]);
  const groups = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return topLevelGroups;
    return topLevelGroups.filter((group) => (
      termLabel(group.term, prefixes).toLowerCase().includes(needle)
      || group.rows.some((quad) => (
        termLabel(quad.predicate, prefixes).toLowerCase().includes(needle)
        || termLabel(quad.object, prefixes).toLowerCase().includes(needle)
      ))
    ));
  }, [topLevelGroups, prefixes, filter]);

  return (
    <div className="resource-view">
      <div className="view-toolbar">
        <h2>Resources</h2>
        <label className="filter-control">
          <span>Filter</span>
          <input
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Subject, predicate, or value"
          />
        </label>
      </div>
      <p className="view-help">
        {groups.length.toLocaleString()} of {topLevelGroups.length.toLocaleString()} top-level resources
      </p>
      <div className="resource-list">
        {groups.map((group) => (
          <ResourceCard
            key={group.term.id}
            group={group}
            prefixes={prefixes}
            subjectGroups={subjectGroups}
            blankNodeParents={blankNodeParents}
            subjectIds={subjectIds}
          />
        ))}
      </div>
      {!groups.length && <EmptyState />}
    </div>
  );
}

function ResourceCard({
  group,
  prefixes,
  subjectGroups,
  blankNodeParents,
  subjectIds,
  nested = false,
  visited = new Set(),
}) {
  const nextVisited = new Set(visited);
  nextVisited.add(group.term.id);

  return (
    <article className={nested ? 'resource-card nested' : 'resource-card'} id={anchorId(group.term)}>
      <h3 title={group.term.value}>
        <Term term={group.term} prefixes={prefixes} subjectIds={subjectIds} />
      </h3>
      <dl>
        {group.rows.map((quad, index) => (
          <div className="property-row" key={`${quad.predicate.id}-${index}`}>
            <dt title={quad.predicate.value}>
              <Term term={quad.predicate} prefixes={prefixes} subjectIds={subjectIds} />
            </dt>
            <dd>
              {quad.object.termType === 'BlankNode' && !nextVisited.has(quad.object.id)
                && nextVisited.size < 8 && blankNodeParents.get(quad.object.id) === quad
                && subjectGroups.has(quad.object.id)
                ? (
                  <ResourceCard
                    group={subjectGroups.get(quad.object.id)}
                    prefixes={prefixes}
                    subjectGroups={subjectGroups}
                    blankNodeParents={blankNodeParents}
                    subjectIds={subjectIds}
                    nested
                    visited={nextVisited}
                  />
                )
                : <Term term={quad.object} prefixes={prefixes} subjectIds={subjectIds} />}
            </dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function Term({ term, prefixes, subjectIds }) {
  if (term.termType === 'NamedNode') {
    const isLocalSubject = subjectIds.has(term.id);
    return (
      <a
        href={isLocalSubject ? `#${anchorId(term)}` : term.value}
        target={isLocalSubject ? undefined : '_blank'}
        rel={isLocalSubject ? undefined : 'noreferrer'}
        title={term.value}
      >
        {termLabel(term, prefixes)}
        {!isLocalSubject && (
          <svg
            className="external-link-icon"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M9 2h5v5M14 2 7 9M6 3H3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-3" />
          </svg>
        )}
      </a>
    );
  }
  if (term.termType === 'Literal') {
    return (
      <span className="literal" title={term.datatype?.value}>
        “{term.value}”
        {term.language && <span className="term-tag">@{term.language}</span>}
        {!term.language && term.datatype?.value && (
          <span className="term-tag">^^{termLabel(term.datatype, prefixes)}</span>
        )}
      </span>
    );
  }
  return <span className="blank-node">_:{term.value}</span>;
}

function anchorId(term) {
  return `subject-${encodeURIComponent(term.id)}`;
}

function EmptyState() {
  return <p className="empty-state">No resources match this filter.</p>;
}
