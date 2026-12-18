# Dataverse RDF Previewer

A React-based previewer for RDF files hosted by Dataverse. It retrieves the file
using Dataverse's external-tool parameters and renders it through three views:

- **Source**: syntax-highlighted Turtle/RDF with inline parse errors.
- **Resources**: subject cards with shortened IRIs, linked resources, literals,
  and nested blank nodes. External links end with a small external-link icon.
- **Graph**: a filterable graph overview for exploring relationships without
  overwhelming the view when an RDF file contains many nodes.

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

Resources and Graph receive only the **first 10,000 distinct quads**; filtering
applies to that subset. Blank nodes expand only at their first reference and at most
seven levels deep to avoid repeated or excessively deep rendering. The graph also
retains its 60-node overview limit.

Source preserves the original text, but stops retaining it at approximately 10,000
quads (rounded to a parsing chunk), 10,000 lines, or 1,000,000 characters, whichever
comes first. A notice identifies partial source previews. Parse errors stop loading
and show diagnostics for the original file, including errors outside the retained
source. Syntax beyond the 100,000-quad loading limit is not validated. Use a full RDF
tool for complete exploration of larger files.

## Design

The React-independent logic lives in `src/core/`:

- `dataverse.js` resolves callback or direct parameters and retrieves the file.
- `parse.js` parses RDF with N3 and returns quads, prefixes, and diagnostics.
- `load.js` streams decoded RDF into a capped Store and prepares bounded view data.
- `rdf.worker.js` retrieves and parses the file off the main thread.
- `model.js` groups resources, formats RDF terms, and builds graph data.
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