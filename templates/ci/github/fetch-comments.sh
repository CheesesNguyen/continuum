#!/usr/bin/env bash
# Continuum: the trusted Sign-off fetch (Confluence Data Center). Copy to
# `.github/continuum/fetch-comments.sh` in your repo, next to `continuum-handoff.yml`.
#
#   fetch-comments.sh <confluence-base-url> <page-id> <out-dir>
#
# Saves the three raw REST responses `continuum ready --evidence <out-dir>` reads, as they came:
#   page.json      GET /rest/api/content/{id}?expand=history,version
#   comments.json  GET /rest/api/content/{id}/child/comment (footer and inline, replies included)
#   versions.json  GET /rest/api/content/{id}/version?limit=200 (who saved each page version)
# The token is a read-only service token in CONFLUENCE_TOKEN, sent as a DC Personal Access Token
# (`Authorization: Bearer`). It is read from the environment, never from an argument, and never
# printed. A response with a next page is refused later by `continuum ready`: fetch again.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "usage: fetch-comments.sh <confluence-base-url> <page-id> <out-dir>" >&2
  exit 3
fi
base_url="${1%/}"
page_id="$2"
out_dir="$3"
: "${CONFLUENCE_TOKEN:?set CONFLUENCE_TOKEN to a read-only Confluence token}"

if ! [[ "$base_url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._/-]*)?$ ]]; then
  echo "fetch-comments.sh: the base URL must be https://<host>[:port][/path]" >&2
  exit 3
fi
if ! [[ "$page_id" =~ ^[1-9][0-9]{0,19}$ ]]; then
  echo "fetch-comments.sh: the page ID must be a Confluence content ID" >&2
  exit 3
fi
mkdir -p "$out_dir"

COMMENT_EXPAND="body.storage,version,history,container,extensions.inlineProperties,extensions.resolution"

# One GET. The Bearer header is read from a file descriptor, so the token is never in argv.
fetch() {
  curl --fail --silent --show-error --proto '=https' \
    --header @<(printf 'Authorization: Bearer %s\n' "$CONFLUENCE_TOKEN") \
    --header 'Accept: application/json' \
    --output "$2" "$1"
}

content="$base_url/rest/api/content/$page_id"
fetch "$content?expand=history,version" "$out_dir/page.json"
fetch "$content/child/comment?expand=$COMMENT_EXPAND&depth=all&limit=200" "$out_dir/comments.json"
fetch "$content/version?limit=200" "$out_dir/versions.json"
echo "fetched page $page_id into $out_dir"
