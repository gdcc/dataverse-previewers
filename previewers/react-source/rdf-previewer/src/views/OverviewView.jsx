import { termLabel } from '../core/model';

export default function OverviewView({ data, prefixes, loading, error, onRequest }) {
  const { summary, facets } = data ?? {};
  const selectedClass = summary?.classes.find(({ id }) => id === facets.classId);
  const selectedProperty = facets?.properties.find(({ id }) => id === facets.propertyId);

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
              clearLabel="All classes"
              prefixes={prefixes}
              loading={loading}
            />
            <Facet
              title="Top 10 properties"
              scope={selectedClass && `For ${termLabel(selectedClass.term, prefixes)}`}
              entries={facets.properties}
              empty="No properties found."
              selected={facets.propertyId}
              onSelect={(id) => onRequest(facets.classId, id === facets.propertyId ? null : id)}
              clearLabel="Clear property"
              prefixes={prefixes}
              loading={loading}
            />
            <section className="overview-facet">
              <h3>Top 10 literal values</h3>
              {selectedProperty ? (
                <>
                  <p title={selectedProperty.term.value}>
                    {termLabel(selectedProperty.term, prefixes)}: {facets.valueCount.toLocaleString()} distinct literal values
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
                </>
              ) : <p>Select a property to see its literal values.</p>}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function Facet({ title, scope, entries, empty, selected, onSelect, clearLabel, prefixes, loading }) {
  return (
    <section className="overview-facet">
      <h3>{title}</h3>
      {scope && <p>{scope}</p>}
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
      {selected !== null && (
        <button type="button" className="overview-clear" disabled={loading} onClick={() => onSelect(selected)}>
          {clearLabel}
        </button>
      )}
    </section>
  );
}
