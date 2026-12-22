#!/usr/bin/env bash
set -euo pipefail

source_dir=$1
if [[ ! -f "$source_dir/index.html" ]]; then
  echo "::error::Preview artifact has no index.html"
  exit 1
fi
invalid=$(find "$source_dir" \( ! -type d ! -type f -o -iname '_worker.js' \) -print -quit)
if [[ -n "$invalid" ]]; then
  echo "::error::Preview contains a Pages Worker or a non-static file"
  exit 1
fi

if [[ -e dist ]]; then
  echo "::error::Expected a clean Pages output directory"
  exit 1
fi
for policy in _headers _redirects _routes.json; do
  rm -f "$source_dir/$policy"
  cp "packages/web/public/$policy" "$source_dir/$policy"
done
mv "$source_dir" dist
