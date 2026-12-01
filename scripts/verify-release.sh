#!/usr/bin/env bash
# Checks that a release tag carries a working build (run by .github/workflows/release.yml).
#
# Usage: scripts/verify-release.sh <version>
#
# Fails unless:
# 1. v<version> has dist/index.js, identical to the dist/index.js in the working tree;
# 2. v<major> points at the same commit (stable releases only);
# 3. the tag's dist/index.js runs against the self-test fixture and reports the
#    expected outputs (has-changed=true, total-size=5250). Its token can't
#    publish anything, so the report stays in the (discarded) job summary.
set -euo pipefail

if [[ $# -ne 1 ]]; then
	echo "usage: $0 <version>" >&2
	exit 1
fi

version="$1"
tag="v${version}"
major="v${version%%.*}"
fail() {
	echo "::error::$*" >&2
	exit 1
}

git fetch --quiet --force origin "refs/tags/${tag}:refs/tags/${tag}" || fail "${tag} is not on origin"
git cat-file -e "${tag}:dist/index.js" 2> /dev/null || fail "${tag} has no dist/index.js; the release didn't commit the build"
git show "${tag}:dist/index.js" | cmp --silent - dist/index.js || fail "dist/index.js on ${tag} differs from this build"
echo "ok: ${tag} carries dist/index.js from this build"

if [[ "${version}" != *-* ]]; then
	git fetch --quiet --force origin "refs/tags/${major}:refs/tags/${major}" || fail "${major} is not on origin"
	[[ "$(git rev-parse "${major}^{commit}")" == "$(git rev-parse "${tag}^{commit}")" ]] || fail "${major} doesn't point at ${tag}"
	echo "ok: ${major} points at ${tag}"
fi

scratch="$(mktemp -d)"
trap 'git worktree remove --force "${scratch}/tag" > /dev/null 2>&1 || true; rm -rf "${scratch}"' EXIT
git worktree add --quiet --detach "${scratch}/tag" "${tag}"
"$(dirname "$0")/make-fixture.sh" "${scratch}/fixture" > /dev/null
touch "${scratch}/output"
env \
	"INPUT_HEAD-PATH=${scratch}/fixture/head" \
	"INPUT_BASE-PATH=${scratch}/fixture/base" \
	"INPUT_FILE-GLOB-PATTERN=**/dist/**" \
	"INPUT_COMMENT=false" \
	"INPUT_REPORT=summary" \
	"INPUT_TOKEN=no-access" \
	"GITHUB_REPOSITORY=${GITHUB_REPOSITORY:-allonsy-studio/actions-file-diff}" \
	"GITHUB_OUTPUT=${scratch}/output" \
	"GITHUB_STEP_SUMMARY=" \
	node "${scratch}/tag/dist/index.js" > /dev/null || fail "dist/index.js on ${tag} failed to run"
grep -q "^true$" <(sed -n '/^has-changed<</,/^ghadelimiter/{//!p}' "${scratch}/output") || fail "dist/index.js on ${tag} didn't report has-changed=true"
grep -q "^5250$" <(sed -n '/^total-size<</,/^ghadelimiter/{//!p}' "${scratch}/output") || fail "dist/index.js on ${tag} didn't report total-size=5250"
echo "ok: dist/index.js on ${tag} runs and reports the expected outputs"
