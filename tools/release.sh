#!/bin/bash
# Prepares a release: checks the project, sets the version, builds from scratch,
# checks the package, then commits and tags. It does not push or upload anything.
#
# Usage: tools/release.sh 1.0.1
set -euo pipefail
cd "$(dirname "$0")/.."

# The store matches updates to the app by this ID, so it must never change.
UUID="72b9a76a-a5af-421c-bcaf-9d64a86524ab"
PLATFORMS="emery gabbro"
CONDA_BIN="/opt/anaconda3/envs/pebble/bin"

fail() { echo "Error: $*" >&2; exit 1; }

[ $# -eq 1 ] || fail "give the new version, for example: tools/release.sh 1.0.1"
version="$1"
tag="v$version"

command -v pebble >/dev/null || PATH="$CONDA_BIN:$PATH"
command -v pebble >/dev/null || fail "the pebble tool was not found. Run: conda activate pebble"
[ "$(git branch --show-current)" = "main" ] || fail "switch to the main branch first"
[ -z "$(git status --porcelain)" ] || fail "commit or discard your changes first (see: git status)"
git fetch --quiet --tags origin || fail "could not reach GitHub"
[ "$(git rev-list --count HEAD..origin/main)" = "0" ] || fail "GitHub has newer commits. Run: git pull"
! git rev-parse -q --verify "refs/tags/$tag" >/dev/null || fail "$tag already exists"

# The version must be new. The current one is allowed only if nothing was released yet.
released="$(git tag --list 'v*')"
node - "$version" "$released" <<'JS' || exit 1
const [version, released] = process.argv.slice(2);
const parse = text => text.split(".").map(Number);
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const fail = message => { console.error(`Error: ${message}`); process.exit(1); };
if (!/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(version) || parse(version).some(part => part > 255))
	fail("the version must look like 1.0.1, with each number 255 or less");
const current = require("./package.json").version;
const order = compare(parse(version), parse(current));
if (order < 0 || (order === 0 && released))
	fail(`${version} must be higher than the current version, ${current}`);
JS

# From here on, put package.json back if anything goes wrong.
trap 'git checkout --quiet HEAD -- package.json; echo "Release stopped. package.json was restored." >&2' ERR INT TERM
node -e '
	const fs = require("fs");
	const text = fs.readFileSync("package.json", "utf8");
	fs.writeFileSync("package.json", text.replace(/("version":\s*")[^"]*/, "$1" + process.argv[1]));
' "$version"

echo "Building $version..."
log="$(mktemp)"
rm -rf build
pebble build >"$log" 2>&1 || { tail -30 "$log" >&2; false; }

# The package takes its name from the project folder.
package="build/$(basename "$PWD").pbw"
unzip -p "$package" appinfo.json | node -e '
	const app = JSON.parse(require("fs").readFileSync(0, "utf8"));
	const [version, uuid, platforms] = process.argv.slice(1);
	const wrong = [];
	if (app.versionLabel !== version) wrong.push(`version is ${app.versionLabel}`);
	if (app.uuid !== uuid) wrong.push(`uuid is ${app.uuid}, not ${uuid}`);
	for (const name of platforms.split(" "))
		if (!app.targetPlatforms.includes(name)) wrong.push(`${name} is missing`);
	if (wrong.length) { console.error("Error: wrong package: " + wrong.join("; ")); process.exit(1); }
' "$version" "$UUID" "$PLATFORMS"

git diff --quiet || git commit --quiet -m "Release $version" -- package.json
trap - ERR INT TERM
git tag -a "$tag" -m "Astronomy $version"

cat <<DONE

Astronomy $version is ready: $PWD/$package

Next:
  1. Test it on your watch:  pebble install --cloudpebble
  2. Push the code and tag:  git push origin main $tag
  3. Publish to the store:   https://github.com/ptp28/pebble-astronomy/actions/workflows/publish.yml
DONE
