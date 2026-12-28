#!/usr/bin/env bash
# Points projects.json at the newest commit on each project's main branch that
# changed its page. Prints the ids whose pin moved.
set -euo pipefail
cd "$(dirname "$0")/.."

for id in $(jq -r 'keys[]' projects.json); do
  repo=$(jq -r --arg id "$id" '.[$id].repo' projects.json)
  old=$(jq -r --arg id "$id" '.[$id].rev' projects.json)
  new=$(gh api "repos/$repo/commits?sha=main&path=theornet&per_page=1" --jq '.[0].sha // ""')
  if [ -z "$new" ]; then
    echo "$repo has no theornet/ folder on main" >&2
    exit 1
  fi
  if [ "$new" != "$old" ]; then
    jq --arg id "$id" --arg rev "$new" '.[$id].rev = $rev' projects.json > projects.json.tmp
    mv projects.json.tmp projects.json
    echo "$id"
  fi
done
