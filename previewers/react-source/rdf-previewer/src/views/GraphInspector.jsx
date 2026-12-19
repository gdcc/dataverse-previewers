import { useState } from 'react';

import { getNodeRelationships, hiddenNeighborCount, MAX_EXPANSION_NODES } from '../core/graph';
import { termLabel } from '../core/model';

const RELATIONSHIPS_PER_PAGE = 25;
const TERM_KINDS = { NamedNode: 'IRI', BlankNode: 'Blank node', Literal: 'Literal', Variable: 'Variable' };

export default function GraphInspector({
  graph, index, node, edge, layingOut, onJumpTo, onInspectEdge, onExpand, onCenter, onClear,
}) {
  return (
    <aside className="graph-inspector" aria-label="Inspector">
      <header>
        <h3>Inspector</h3>
        {(node || edge) && (
          <button type="button" className="graph-button" onClick={onClear}>Clear selection</button>
        )}
      </header>
      <div className="graph-inspector-content" key={node?.id ?? edge}>
        {node ? (
          <NodeDetails
            graph={graph}
            index={index}
            node={node}
            layingOut={layingOut}
            onJumpTo={onJumpTo}
            onInspectEdge={onInspectEdge}
            onExpand={onExpand}
            onCenter={onCenter}
          />
        ) : edge ? (
          <EdgeDetails graph={graph} index={index} edge={edge} onJumpTo={onJumpTo} />
        ) : <p>Select a node or edge to see its RDF details.</p>}
      </div>
    </aside>
  );
}

function NodeDetails({ graph, index, node, layingOut, onJumpTo, onInspectEdge, onExpand, onCenter }) {
  const [offset, setOffset] = useState(0);
  const { id, term, types } = node;
  const hidden = hiddenNeighborCount(graph, index, id);
  const shown = graph.neighbors(id).filter((neighbor) => neighbor !== id).length;
  const relationships = getNodeRelationships(graph, index, node, offset, RELATIONSHIPS_PER_PAGE);
  const end = offset + relationships.length;
  const expansion = Math.min(hidden, MAX_EXPANSION_NODES);

  return (
    <>
      <h4>Node</h4>
      <dl>
        <dt>Term kind</dt>
        <dd>{TERM_KINDS[term.termType] ?? term.termType}</dd>
        <dt>{term.termType === 'NamedNode' ? 'Full IRI' : 'Value'}</dt>
        <dd><code>{termValue(node)}</code></dd>
        {term.language && <><dt>Language</dt><dd>{term.language}</dd></>}
        {term.datatype && <><dt>Datatype</dt><dd><code>{term.datatype.value}</code></dd></>}
        {types.length > 0 && (
          <>
            <dt>RDF types ({types.length.toLocaleString()})</dt>
            <dd>
              <ul>
                {types.slice(0, 5).map((typeId) => (
                  <li key={typeId}><code>{index.nodes.get(typeId).term.value}</code></li>
                ))}
              </ul>
              {types.length > 5 && <p>Additional types are listed under Relationships.</p>}
            </dd>
          </>
        )}
      </dl>
      <p>{shown.toLocaleString()} neighbors shown, {hidden.toLocaleString()} hidden.</p>
      <div className="graph-inspector-actions">
        <button
          type="button"
          className="graph-button"
          disabled={!hidden || layingOut}
          onClick={() => onExpand(id)}
        >
          {hidden ? `Expand ${expansion} hidden neighbor${expansion === 1 ? '' : 's'}` : 'All neighbors shown'}
        </button>
        <button type="button" className="graph-button" onClick={() => onCenter(id)}>Center</button>
      </div>
      <h4>Relationships ({node.edges.length.toLocaleString()})</h4>
      {node.edges.length > RELATIONSHIPS_PER_PAGE && (
        <div className="graph-inspector-actions">
          <span role="status">{(offset + 1).toLocaleString()}-{end.toLocaleString()} of {node.edges.length.toLocaleString()}</span>
          <button type="button" className="graph-button" disabled={!offset} onClick={() => setOffset(offset - RELATIONSHIPS_PER_PAGE)}>
            Previous
          </button>
          <button type="button" className="graph-button" disabled={end === node.edges.length} onClick={() => setOffset(end)}>
            Next
          </button>
        </div>
      )}
      <ul className="graph-relationships">
        {relationships.map(({ key, direction, other, predicate, graphName, shown: edgeShown }) => (
          <li key={key}>
            <small>{direction}{!edgeShown && ' (hidden)'}</small>
            {edgeShown ? (
              <button type="button" className="graph-term-button" onClick={() => onInspectEdge(key)} title={predicate.value}>
                {termLabel(predicate, index.prefixes)}
              </button>
            ) : <code title={predicate.value}>{termLabel(predicate, index.prefixes)}</code>}
            {other.id !== id && (
              <button
                type="button"
                className="graph-term-button"
                disabled={layingOut && !edgeShown}
                onClick={() => onJumpTo(other.id)}
                title={termValue(other)}
              >
                {other.label}{other.term.language && ` @${other.term.language}`}
              </button>
            )}
            {graphName !== undefined && <small>Graph: {graphName}</small>}
          </li>
        ))}
      </ul>
    </>
  );
}

function EdgeDetails({ graph, index, edge, onJumpTo }) {
  const [source, target] = graph.extremities(edge);
  const subject = index.nodes.get(source);
  const object = index.nodes.get(target);
  const attrs = graph.getEdgeAttributes(edge);

  return (
    <>
      <h4>Edge</h4>
      <dl>
        <dt>Subject</dt>
        <dd><Endpoint node={subject} onJumpTo={onJumpTo} /></dd>
        <dt>Predicate</dt>
        <dd><code>{attrs.title}</code></dd>
        <dt>Object</dt>
        <dd><Endpoint node={object} onJumpTo={onJumpTo} /></dd>
        <dt>Graph</dt>
        <dd>{attrs.graphName === undefined ? 'Default graph' : <code>{attrs.graphName}</code>}</dd>
      </dl>
    </>
  );
}

function Endpoint({ node, onJumpTo }) {
  return (
    <>
      <button type="button" className="graph-term-button" onClick={() => onJumpTo(node.id)}>
        <code>{termValue(node)}</code>
      </button>
      {node.term.language && <small>Language: {node.term.language}</small>}
      {node.term.datatype && <small>Datatype: <code>{node.term.datatype.value}</code></small>}
    </>
  );
}

function termValue({ term, label }) {
  return term.termType === 'NamedNode' ? term.value
    : term.termType === 'Literal' ? `"${term.value}"` : label;
}
