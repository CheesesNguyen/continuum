# Fixture A: directory-search

An anonymised, end-to-end restructuring of a real BA document into a Contract; the mapping from the source stays private.
`as-found/` keeps the document's real gaps and must fail the Readiness Gate with exactly the failures in `expected-gate.yaml`.
`resolved/` closes every gap and must pass the Gate.
Every Decision in `resolved/decisions/` is invented: its `why` starts with `[fixture-only]`.
`expected-gate.yaml` was derived by script before the Gate existed and is checked by P1-21.
