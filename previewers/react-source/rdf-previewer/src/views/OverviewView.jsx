import { termLabel } from '../core/model';
import { FACET_LIMIT } from '../core/overview';

export default function OverviewView({ data, prefixes, loading, error, onRequest }) {
  const { summary, facets } = data ?? {};
  const selectedClass = summary?.classes.find(({ id }) => id === facets.classId);
  const selectedProperty = facets?.properties.find(({ id }) => id === facets.propertyId);
  const pathIds = facets?.path.map(({ id }) => id);
  const selectionPath = selectedProperty ? [...pathIds, selectedProperty.id] : pathIds;
  const moreValues = facets ? Math.min(FACET_LIMIT, facets.valueCount - facets.values.length) : 0;

  return (
    <div>
      <div className="view-toolbar"><h2>Overview</h2></div>
      {loading && <p className="view-help" role="status">Calculating RDF facets…</p>}
      {error && <p className="diagnostics" role="alert">{error}</p>}
      {summary && (
        <div className="overview-content" aria-busy={loading}>
          <div className="summary" aria-label="Unique RDF terms">
            <span><strong>{summary.subjects.toLocaleString()}</strong> unique subjects</span>
            <span><strong>{summary.predicates.toLocaleString()}</strong> unique predicates</span>
            <span><strong>{summary.objects.toLocaleString()}</strong> unique objects</span>
          </div>
          <p>Counts cover all loaded quads. Classes are ranked by distinct subjects; properties and literal values by quad count.</p>
          <div className="overview-facets">
            <Facet
              title="Top 10 classes"
              entries={summary.classes}
              empty="No RDF classes found."
              selected={facets.classId}
              onSelect={(id) => onRequest(id === facets.classId ? null : id)}
              onAction={facets.classId === null ? undefined : () => onRequest()}
              actionLabel="All classes"
              prefixes={prefixes}
              loading={loading}
            />
            <Facet
              title={facets.allProperties ? 'All properties' : 'Top 10 properties'}
              scope={(selectedClass || pathIds.length > 0) && (
                <PropertyPath
                  selectedClass={selectedClass}
                  path={facets.path}
                  prefixes={prefixes}
                  loading={loading}
                  onNavigate={(depth) => onRequest(facets.classId, pathIds.slice(0, depth))}
                />
              )}
              entries={facets.properties}
              empty={pathIds.length ? 'No properties found on these linked resources.' : 'No properties found.'}
              selected={facets.propertyId}
              onSelect={(id) => onRequest(
                facets.classId, id === facets.propertyId ? pathIds : [...pathIds, id], facets.allProperties,
              )}
              onAction={facets.propertyCount > facets.properties.length ? () => onRequest(
                facets.classId, selectionPath, true, facets.values.length || undefined,
              ) : undefined}
              actionLabel="All properties"
              prefixes={prefixes}
              loading={loading}
            />
            <section className="overview-facet">
              <h3>Literal values</h3>
              {selectedProperty ? (
                <>
                  <p title={selectedProperty.term.value}>
                    {termLabel(selectedProperty.term, prefixes)}: showing {facets.values.length.toLocaleString()} of {facets.valueCount.toLocaleString()} distinct literal values
                  </p>
                  {facets.values.length ? (
                    <ol>
                      {facets.values.map(({ id, term, count }) => (
                        <li key={id}>
                          <span>
                            <code>{`"${term.value}"`}</code>
                            {term.language ? ` @${term.language}` : <> <small title={term.datatype.value}>{termLabel(term.datatype, prefixes)}</small></>}
                          </span>
                          <strong>{count.toLocaleString()}</strong>
                        </li>
                      ))}
                    </ol>
                  ) : <p>No literal values in this selection.</p>}
                  {moreValues > 0 && (
                    <button
                      type="button"
                      className="overview-clear"
                      disabled={loading}
                      onClick={() => onRequest(
                        facets.classId, selectionPath, facets.allProperties, facets.values.length + FACET_LIMIT,
                      )}
                    >
                      Show {moreValues} more
                    </button>
                  )}
                </>
              ) : <p>Select a property to see its literal values or explore linked resources.</p>}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function PropertyPath({ selectedClass, path, prefixes, loading, onNavigate }) {
  const terms = [selectedClass?.term, ...path.map(({ term }) => term)];
  return (
    <nav className="overview-path" aria-label="Property path">
      <ol>
        {terms.map((term, depth) => {
          const label = term ? termLabel(term, prefixes) : 'All properties';
          return (
            <li key={depth}>
              {depth > 0 && <span aria-hidden="true"> / </span>}
              {depth === path.length ? (
                <span aria-current="location" title={term?.value}>{label}</span>
              ) : (
                <button type="button" disabled={loading} onClick={() => onNavigate(depth)} title={term?.value}>
                  {label}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Facet({ title, scope, entries, empty, selected, onSelect, onAction, actionLabel, prefixes, loading }) {
  return (
    <section className="overview-facet">
      <h3>{title}</h3>
      {scope}
      {entries.length ? (
        <ol>
          {entries.map(({ id, term, count }) => (
            <li key={id}>
              <button type="button" aria-pressed={id === selected} disabled={loading} onClick={() => onSelect(id)} title={term.value}>
                <span>{termLabel(term, prefixes)}</span>
                <strong>{count.toLocaleString()}</strong>
              </button>
            </li>
          ))}
        </ol>
      ) : <p>{empty}</p>}
      {onAction && (
        <button type="button" className="overview-clear" disabled={loading} onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </section>
  );
}
