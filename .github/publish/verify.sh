#!/usr/bin/env bash
# Verify a versioned GitHub release against the signed build. Do not execute extension code.
set -euo pipefail
repo=EltsinDS/aevo-project-composer
file=aevo-project-composer.vsix
[[ "$GITHUB_REPOSITORY" == "$repo" && "$GITHUB_REPOSITORY_ID" == 1515267371 ]] || exit 2
[[ "$GITHUB_REF" == refs/heads/main && "$GITHUB_RUN_ATTEMPT" == 1 ]] || exit 2
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$DIGEST" =~ ^[0-9a-f]{64}$ ]] || exit 2
case "$CHANNEL" in both|microsoft|open-vsx) ;; *) exit 2 ;; esac
api="repos/$repo"
test "$(gh api "$api/commits/main" -q .sha)" = "$GITHUB_SHA"
tag="v$VERSION"
source_sha=$(gh api "$api/commits/$tag" -q .sha)
[[ "$source_sha" =~ ^[0-9a-f]{40}$ ]] || exit 2
gh api "$api/releases/tags/$tag" | jq -e --arg tag "$tag" --arg file "$file" --arg digest "sha256:$DIGEST" '
    (.draft == false and .prerelease == false and .tag_name == $tag) and
    ([.assets[] | select(.name==$file and .digest==$digest and .size>0 and .size<16777216)]|length==1)' >/dev/null
for revision in "$GITHUB_SHA" "$source_sha"; do
  test "$(gh api "$api/actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=$revision&per_page=1" -q '.workflow_runs[0].conclusion')" = success
done
mkdir -m 700 "$RUNNER_TEMP/verified"
cd "$RUNNER_TEMP/verified"
gh release download "$tag" --repo "$repo" --pattern "$file"
printf '%s  %s\n' "$DIGEST" "$file" | sha256sum --check -
gh attestation verify "$file" --repo "$repo" --source-ref refs/heads/main --source-digest "$source_sha" \
  --signer-workflow "$repo/.github/workflows/rehearsal.yml" --deny-self-hosted-runners
python3 - "$file" "$VERSION" <<'PY'
import json,sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    if z.namelist().count('extension/package.json')!=1 or z.getinfo('extension/package.json').file_size>512*1024:
        sys.exit('Invalid manifest')
    package=json.loads(z.read('extension/package.json'))
    if [package.get(k) for k in ('publisher','name','version','license')]!=['aevo','aevo-project-composer',sys.argv[2],'MIT']:
        sys.exit('Unexpected extension identity')
PY
test "$(gh api "$api/commits/main" -q .sha)" = "$GITHUB_SHA"
test "$(gh api "$api/commits/$tag" -q .sha)" = "$source_sha"
printf 'Verified %s for %s\n\nSource %s\n\nSHA-256 %s\n' "$tag" "$CHANNEL" "$source_sha" "$DIGEST" >> "$GITHUB_STEP_SUMMARY"
