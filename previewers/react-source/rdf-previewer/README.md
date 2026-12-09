# Dataverse RDF Previewer

A React-based previewer for RDF files hosted by Dataverse. It retrieves the file
using Dataverse's external-tool parameters and renders it through three views:

- **Source**: syntax-highlighted Turtle/RDF with inline parse errors.
- **Resources**: subject cards with shortened IRIs, linked resources, literals,
  and nested blank nodes.
- **Graph**: a filterable graph overview for exploring relationships without
  overwhelming the view when an RDF file contains many nodes.

RDF parsing and the source model are powered by N3. The application is built with
Vite and produces the stable `RDFPreview.html`, `rdf.js`, and `rdf.css` files
configured in `previewer-meta.yml`.

Note that the formats are limited to what the N3 library can parse, so it is Turtle and other formats (N-Triple, N-Quads, TriG) but no RDF/XML or JSON-LD support yet!

## Design

The React-independent logic lives in `src/core/`:

- `dataverse.js` resolves callback or direct parameters and retrieves the file.
- `parse.js` parses RDF with N3 and returns quads, prefixes, and diagnostics.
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