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
# printed. A list with more than 200 entries comes in pages: the script follows `_links.next`
# (only within the same page's REST path, at most MAX_PAGES pages) and writes one response
# holding every entry, with no next link. jq is needed only then.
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

MAX_PAGES=50
COMMENT_EXPAND="body.storage,version,history,container,extensions.inlineProperties,extensions.resolution"

# One GET. The Bearer header is read from a file descriptor, so the token is never in argv.
fetch() {
  curl --fail --silent --show-error --proto '=https' \
    --header @<(printf 'Authorization: Bearer %s\n' "$CONFLUENCE_TOKEN") \
    --header 'Accept: application/json' \
    --output "$2" "$1"
}

# A list: fetch the first page, follow `_links.next` and merge every page's results into one.
# A next link must stay under /rest/api/content/<page-id>/ on the same server.
fetch_all() {
  local url="$1" out="$2" part="$2.part" pages=1 next
  fetch "$url" "$out"
  while next=$(jq -r '._links.next // empty' "$out") && [ -n "$next" ]; do
    if ! [[ "$next" =~ ^/rest/api/content/$page_id/[A-Za-z0-9._~%/?\&=,+-]*$ ]] || [[ "$next" == *..* ]]; then
      echo "fetch-comments.sh: refusing a next link outside page $page_id" >&2
      exit 1
    fi
    pages=$((pages + 1))
    if [ "$pages" -gt "$MAX_PAGES" ]; then
      echo "fetch-comments.sh: more than $MAX_PAGES pages; refusing" >&2
      exit 1
    fi
    fetch "$base_url$next" "$part"
    jq -s '.[0] as $all | .[1] as $page
      | $all + {results: ($all.results + $page.results), size: (($all.results + $page.results) | length)}
      | ._links = (($all._links // {}) | del(.next)) + (if $page._links.next then {next: $page._links.next} else {} end)' \
      "$out" "$part" > "$out.merged"
    mv "$out.merged" "$out"
    rm -f "$part"
  done
}

content="$base_url/rest/api/content/$page_id"
fetch "$content?expand=history,version" "$out_dir/page.json"
fetch_all "$content/child/comment?expand=$COMMENT_EXPAND&depth=all&limit=200" "$out_dir/comments.json"
fetch_all "$content/version?limit=200" "$out_dir/versions.json"
echo "fetched page $page_id into $out_dir"
