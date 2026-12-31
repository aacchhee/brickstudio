# Offline JSXGraph sources

The two runtime files come from [JSXGraph b9e4ea3](https://github.com/jsxgraph/jsxgraph/tree/b9e4ea3ccdea20f3b2433ccbd8258f7e603e7c5b).
This is a development build with post-1.14.4 fixes. The version string alone
does not distinguish it from the npm release. To reproduce, check out that
commit, run `npm ci --ignore-scripts` and `make core` with Node 24 on Linux,
and copy `distrib/jsxgraphcore.js` and `distrib/jsxgraph.css` here.
Keep the copyright header added by make. Both MIT licences are in NOTICE.

The authoritative robot-field.js lives in jsxgraph-quarto under
`_extensions/jsxgraph/`. Refresh it from the reviewed commit, never by editing
the staged copies. Update the recorded revision and hashes together. Keeping
the files here lets a classroom build work offline with a CTM bundle from
before the field extension. There is no CDN or runtime dependency on Quarto.
