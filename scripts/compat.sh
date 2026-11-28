#!/usr/bin/env bash
# Checks the packed package as an app installs it, outside this repository,
# with a TypeScript version or the Node.js on PATH. The app is
# scripts/compat/consumer.ts, which needs no peers. Build first, with
# `pnpm run build`.
#
#   bash scripts/compat.sh typescript 5.4   typecheck under NodeNext and Bundler
#   bash scripts/compat.sh runtime          run it with `node`
#
# The runtime check runs the app compiled to JavaScript, so Node.js versions
# without type stripping can run it too.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-}"
version="${2:-}"
if [ "$mode" != runtime ] && { [ "$mode" != typescript ] || [ -z "$version" ]; }; then
	echo "Usage: bash scripts/compat.sh typescript <version> | runtime" >&2
	exit 2
fi
if [ ! -f "$root/dist/index.d.ts" ]; then
	echo "✗ No build in dist: run \`pnpm run build\` first" >&2
	exit 1
fi

dir="$(mktemp -d "${TMPDIR:-/tmp}/session-kit-compat.XXXXXX")"
trap 'rm -rf "$dir"' EXIT
# Without scripts: `prepack` would run the whole check.
(cd "$root" && pnpm --config.ignore-scripts=true pack --pack-destination "$dir" >/dev/null)
tarball=("$dir"/monarcode-session-kit-*.tgz)
cp "$root/scripts/compat/consumer.ts" "$dir/"
cd "$dir"
echo '{ "name": "session-kit-compat", "private": true, "type": "module" }' >package.json
for resolution in NodeNext Bundler; do
	module="$([ "$resolution" = Bundler ] && echo ESNext || echo NodeNext)"
	name="$(echo "$resolution" | tr '[:upper:]' '[:lower:]')"
	cat >"tsconfig.$name.json" <<JSON
{
	"compilerOptions": {
		"target": "ES2022",
		"module": "$module",
		"moduleResolution": "$resolution",
		"lib": ["ES2022", "DOM"],
		"types": [],
		"strict": true,
		"exactOptionalPropertyTypes": true,
		"noEmit": true
	},
	"files": ["consumer.ts"]
}
JSON
done

if [ "$mode" = typescript ]; then
	echo "› Installing the package and typescript@$version"
	npm install --loglevel=error --no-audit --no-fund "${tarball[0]}" "typescript@$version" >/dev/null
	echo "› Typechecking with TypeScript $(./node_modules/.bin/tsc -v | sed 's/^Version //')"
	./node_modules/.bin/tsc -p tsconfig.nodenext.json
	./node_modules/.bin/tsc -p tsconfig.bundler.json
else
	typescript="$(cd "$root" && node -p 'require("./package.json").devDependencies.typescript')"
	echo "› Installing the package and typescript@$typescript"
	npm install --loglevel=error --no-audit --no-fund "${tarball[0]}" "typescript@$typescript" >/dev/null
	./node_modules/.bin/tsc -p tsconfig.nodenext.json --noEmit false --outDir out
	echo "› Running it with Node.js $(node --version)"
	node out/consumer.js
fi
