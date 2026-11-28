import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const number = "(?:0|[1-9][0-9]*)";
const release = new RegExp(
	`^${number}\\.${number}\\.${number}(?:-(?:alpha|beta|rc)\\.${number})?$`,
);
const stable = new RegExp(`^${number}\\.${number}\\.${number}$`);

export function prepareRelease(manifest, changelog, version) {
	if (
		typeof version !== "string" ||
		version.trim() !== version ||
		!release.test(version)
	) {
		throw new Error(
			"Use a version such as 0.1.0, 0.1.0-rc.0 or 0.1.0-alpha.3, without a v prefix.",
		);
	}
	if (manifest.version !== version)
		throw new Error("Version must match package.json.");
	if (
		manifest.name !== "@monarcode/session-kit" ||
		manifest.repository?.url !==
			"git+https://github.com/monarcode/session-kit.git" ||
		manifest.publishConfig?.access !== "public" ||
		manifest.publishConfig?.registry !== "https://registry.npmjs.org/"
	) {
		throw new Error(
			"Package identity or publishing configuration does not match session-kit.",
		);
	}
	const sections = [...changelog.matchAll(/^## (.+)\r?$/gm)];
	const matching = sections.filter((section) => section[1].trim() === version);
	if (matching.length !== 1)
		throw new Error(
			"CHANGELOG.md must contain exactly one heading for this version.",
		);
	const section = matching[0];
	const next = sections[sections.indexOf(section) + 1];
	const notes = changelog
		.slice(section.index + section[0].length, next?.index)
		.trim();
	if (!notes) throw new Error("Release notes must not be empty.");
	return {
		version,
		tag: `v${version}`,
		prerelease: !stable.test(version),
		notes,
	};
}

const stages = ["alpha", "beta", "rc"];

/**
 * A version's parts in npm's order: major, minor and patch, then the stage,
 * where a stable version comes after its prereleases, then the prerelease
 * number.
 */
function precedence(version) {
	const [base, prerelease] = version.split("-");
	const [stage, number] = prerelease?.split(".") ?? [];
	return [
		...base.split(".").map(Number),
		stage === undefined ? stages.length : stages.indexOf(stage),
		Number(number ?? 0),
	];
}

/** Whether version `a` comes after `b` on npm. */
function isAfter(a, b) {
	const [x, y] = [a, b].map(precedence);
	const index = x.findIndex((part, i) => part !== y[i]);
	return index !== -1 && x[index] > y[index];
}

/**
 * The npm dist-tag a release goes to. A stable version goes to `latest`. A
 * prerelease does too until a stable version exists, then it goes to `next`,
 * so `npm install` keeps getting the stable one.
 */
export function chooseDistTag(version, published) {
	const stables = published.filter((existing) => stable.test(existing));
	// A release older than a stable one would take `latest` and move the docs
	// back to its line, and a prerelease older than another one would move
	// `next` back. That needs a dist-tag of its own, not built yet.
	const newer = (stable.test(version) ? stables : published).find(
		(existing) => !isAfter(version, existing),
	);
	if (newer)
		throw new Error(
			`Version ${version} isn't newer than ${newer}, which is released. The workflow releases only newer versions.`,
		);
	if (stable.test(version)) return "latest";
	return stables.length > 0 ? "next" : "latest";
}

export async function checkRegistry(version, request = fetch) {
	const response = await request(
		"https://registry.npmjs.org/@monarcode%2Fsession-kit",
	);
	if (!response.ok)
		throw new Error(
			`npm registry check failed with HTTP ${response.status}.`,
		);
	const { versions } = await response.json();
	// The dist-tag depends on what's published, so an answer without the
	// versions mustn't pass for a package with none.
	if (typeof versions !== "object" || versions === null)
		throw new Error("npm registry check found no list of versions.");
	const published = Object.keys(versions);
	if (published.includes(version))
		throw new Error(`Version ${version} is already published.`);
	return { distTag: chooseDistTag(version, published) };
}

/**
 * Writes the release notes, and `release.json`, which the workflow reads the
 * dist-tag and the prerelease flag from.
 */
export async function writeRelease(directory, prepared, registry = {}) {
	await mkdir(directory, { recursive: true });
	await writeFile(
		resolve(directory, "release-notes.md"),
		`${prepared.notes}\n`,
	);
	await writeFile(
		resolve(directory, "release.json"),
		`${JSON.stringify({ ...prepared, ...registry }, null, 2)}\n`,
	);
}

// Runs only as a script (the Release workflow), so tests can import the
// functions above.
if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
	const [version, directory, registryFlag] = process.argv.slice(2);
	if (!directory || (registryFlag && registryFlag !== "--check-registry")) {
		throw new Error(
			"Usage: node scripts/prepare-release.mjs VERSION OUTPUT_DIRECTORY [--check-registry]",
		);
	}
	const manifest = JSON.parse(await readFile("package.json", "utf8"));
	const changelog = await readFile("CHANGELOG.md", "utf8");
	const prepared = prepareRelease(manifest, changelog, version);
	const registry = registryFlag ? await checkRegistry(prepared.version) : {};
	await writeRelease(directory, prepared, registry);
}
