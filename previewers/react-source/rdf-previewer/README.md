# Dataverse RDF Previewer

A React-based previewer for RDF files hosted by Dataverse. It retrieves the file
using Dataverse's external-tool parameters and renders it through four views:

- **Overview** (default): counts unique subjects, predicates, and objects across
  all loaded quads, including those outside the Resources preview. The top ten
  RDF classes are ranked by distinct subjects and properties by quad count.
  Select a class to see properties of its members, then select a property to see
  its top literal values and their frequencies. Use **Show more** below the list
  to load up to ten additional values at a time. If the property only links to resources,
  the property list switches to the outgoing properties of those resources.
  Use the path above the list to return to an earlier level. If more than ten
  properties are available, **All properties** expands the list without changing
  the class, path, or property selection.
  Without a class selection, exploration starts from the entire loaded dataset.
- **Source**: syntax-highlighted Turtle/RDF with inline parse errors.
- **Resources**: subject cards with shortened IRIs, linked resources, literals,
  and nested blank nodes. External links end with a small external-link icon.
- **Graph**: a Sigma.js (WebGL2) graph with an initial circular layout of up to
  60 nodes. Use the Layout selector to switch to **Force directed**, with
  all matching nodes from a selectable number of Store quads: **10,000 by default**,
  with options for 25,000, 50,000, 100,000, 150,000, and 200,000. Higher limits may be
  slow. The quad limit is applied before building, transferring, or laying out the
  graph. ForceAtlas2 runs 100
  iterations in an inline background worker; a status message indicates computation,
  and changing the filter/layout or leaving the tab cancels the previous worker.
  Filter nodes by label to choose the starting nodes, scroll to zoom, and drag the
  background to pan. Arrows show relationship direction. Hover nodes or edges for
  full values or predicate IRIs. Exploration tools:
  - **Type styling**: resources are colored by their most common `rdf:type` (top 8
    types; others share one color), classes used as `rdf:type` objects are dark and
    larger, untyped resources are blue circles, literals orange squares, and blank
    nodes diamonds. Node size grows with the number of connections. Click a legend
    entry to highlight that type.
  - **Focus and dim**: click a node to bring it, its neighbors, and connecting edges
    and labels in front of the dimmed graph. Hover a node or edge to bring its label
    to the front, even if the item is dimmed. Click the background or press Escape
    to clear the selection.
  - **Inspector**: select a node or edge to see its RDF details beside the graph
    (below it on narrow screens). Node details include the full value, RDF types,
    literal language and datatype, and a paged list of incoming and outgoing
    relationships from the current graph model, including hidden neighbors. Edge
    details show the subject, predicate, object, and graph name. Select an endpoint
    or neighbor to jump to it.
  - **Neighborhood expansion**: double-click a node, or use the inspector button, to add
    up to 50 hidden neighbors at a time from the loaded graph model around it.
  - **Search and jump**: search any node of the loaded graph model by label or full
    value; selecting a result reveals it if hidden, focuses it, and centers the view.
  - **Reset graph** discards expansions and revealed nodes.

RDF parsing and the source model are powered by N3. The application is built with
Vite and produces the stable `RDFPreview.html`, `rdf.js`, and `rdf.css` files
configured in `previewer-meta.yml`.

Note that the formats are limited to what the N3 library can parse, so it is Turtle and other formats (N-Triple, N-Quads, TriG) but no RDF/XML or JSON-LD support yet!

## Large files

The response is decoded and parsed incrementally in an inline Web Worker, keeping
the UI responsive without requiring an extra deployed worker file. Quads are loaded
into an N3 Store in that worker; reading stops and the response stream is cancelled
at **200,000 distinct quads**. The header shows loading progress, the loaded count,
and whether this limit was reached. Closing the preview terminates the worker.

Resources and the circular Graph preview use only the **first 10,000 distinct
quads**; filtering applies to that subset. Blank nodes expand only at their first
reference and at most seven levels deep to avoid repeated or excessively deep
rendering. The graph defaults to a 60-node circular overview. Force directed removes
the node limit but starts with the same **10,000-quad subset**. Its Quad limit
selector allows larger subsets, up to the **200,000-quad Store limit** (or the
number actually loaded, if smaller). Larger graph models are prepared on demand in
the loading worker; the most recent model is cached for its selected limit without
downloading or parsing the file again. Returning to 10,000 uses the original
preview subset. The Store remains in that worker until the preview closes.

Source preserves the original text, but stops retaining it at approximately 10,000
quads (rounded to a parsing chunk), 10,000 lines, or 1,000,000 characters, whichever
comes first. A notice identifies partial source previews. Parse errors stop loading
and show diagnostics for the original file, including errors outside the retained
source. Syntax beyond the 200,000-quad loading limit is not validated. Use a full RDF
tool for complete exploration of larger files.

## Design

The React-independent logic lives in `src/core/`:

- `dataverse.js` resolves callback or direct parameters and retrieves the file.
- `parse.js` parses RDF with N3 and returns quads, prefixes, and diagnostics.
- `load.js` streams decoded RDF into a capped Store and prepares bounded view data.
- `rdf.worker.js` retrieves and parses the file off the main thread.
- `model.js` groups resources, formats RDF terms, and builds graph data.
- `graph.js` indexes graph models (labels, neighbors, `rdf:type` styling) and prepares,
  expands, and searches the Graphology graph used by Sigma.
- `layout.worker.js` computes the force-directed node positions.
- `model.test.js` verifies the parser/model behavior.


## Development

```bash
npm install
npm start
npm test
npm run build
```

In normal use, Dataverse opens `RDFPreview.html` with a base64-encoded
`callback` URL. The previewer calls that URL to obtain the signed URL for the
file. Older integrations may pass `siteUrl` and `fileid` directly; these remain
supported as a development and compatibility fallback.

For local development, run `npm start` and open the Vite URL with the fallback
parameters, for example:

```text
http://localhost:5173/RDFPreview.html?siteUrl=https://demo.dataverse.org&fileid=123
```

This local URL may not retrieve the file unless the Dataverse server permits the
Vite development origin through its CORS configuration. The deployed previewer
has the same browser CORS requirements.