import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
	checkRegistry,
	chooseDistTag,
	prepareRelease,
	writeRelease,
} from "../scripts/prepare-release.mjs";

const manifest = {
	name: "@monarcode/session-kit",
	version: "0.1.0-alpha.1",
	repository: { url: "git+https://github.com/monarcode/session-kit.git" },
	publishConfig: {
		access: "public",
		registry: "https://registry.npmjs.org/",
	},
};
const changelog =
	"# Changelog\n\n## 0.1.0-alpha.1\n\nNew fix.\n\n### Tests\n\nVerified.\n\n## 0.1.0-alpha.0\n\nOld notes.\n";

test("release notes contain only the selected version, including subsections", () => {
	assert.deepEqual(prepareRelease(manifest, changelog, manifest.version), {
		version: manifest.version,
		tag: "v0.1.0-alpha.1",
		prerelease: true,
		notes: "New fix.\n\n### Tests\n\nVerified.",
	});
	assert.equal(
		prepareRelease(
			manifest,
			changelog.replaceAll("\n", "\r\n"),
			manifest.version,
		).tag,
		"v0.1.0-alpha.1",
	);
});

test("release accepts stable versions and alpha, beta and rc prereleases", () => {
	for (const [version, prerelease] of [
		["0.1.0", false],
		["1.0.0", false],
		["0.1.0-alpha.3", true],
		["0.1.0-beta.0", true],
		["0.1.0-rc.0", true],
		["0.1.0-rc.12", true],
	] as const) {
		assert.deepEqual(
			prepareRelease(
				{ ...manifest, version },
				`# Changelog\n\n## ${version}\n\nNotes.\n`,
				version,
			),
			{ version, tag: `v${version}`, prerelease, notes: "Notes." },
		);
	}
});

test("release rejects invalid versions and a package version mismatch", () => {
	for (const version of [
		"v0.1.0",
		"v0.1.0-alpha.1",
		"0.1",
		"0.1.0-rc",
		"0.1.0-rc.0.1",
		"0.1.0-pre.1",
		"0.1.0-RC.1",
		"0.1.0-rc.01",
		"0.1.0-alpha.01",
		"01.1.0-alpha.1",
		"0.1.0+build.1",
		" 0.1.0-alpha.1",
		"0.1.0-alpha.1\n",
		"$(echo bad)",
		undefined,
	]) {
		assert.throws(
			() => prepareRelease(manifest, changelog, version),
			/Use a version such as/,
		);
	}
	assert.throws(
		() => prepareRelease(manifest, changelog, "0.1.0-alpha.2"),
		/match package/,
	);
});

test("release requires the expected package identity and publishing settings", () => {
	for (const change of [
		{ name: "other" },
		{ repository: {} },
		{ publishConfig: { access: "restricted" } },
	]) {
		assert.throws(
			() =>
				prepareRelease(
					{ ...manifest, ...change },
					changelog,
					manifest.version,
				),
			/configuration/,
		);
	}
});

test("release requires unique, nonempty notes for the version", () => {
	for (const notes of [
		"# Changelog",
		`${changelog}\n## 0.1.0-alpha.1\nDuplicate`,
		"## 0.1.0-alpha.1\n\n## 0.1.0-alpha.0\nOld",
	]) {
		assert.throws(
			() => prepareRelease(manifest, notes, manifest.version),
			/heading|empty/,
		);
	}
});

test("a stable release goes to latest, and a prerelease to next once a stable one exists", () => {
	for (const [version, published, tag] of [
		["0.1.0", [], "latest"],
		["0.1.0", ["0.1.0-rc.3"], "latest"],
		["0.2.0", ["0.1.0"], "latest"],
		["0.1.0-rc.0", [], "latest"],
		["0.1.0-rc.4", ["0.1.0-alpha.8", "0.1.0-rc.3"], "latest"],
		["0.1.0-rc.10", ["0.1.0-rc.9"], "latest"],
		["0.2.0-rc.0", ["0.1.0-rc.3", "0.1.0"], "next"],
		["0.2.0-rc.0", ["0.1.0", "0.2.0-beta.3", "0.2.0-alpha.9"], "next"],
		// A stable release doesn't wait for a newer line's prerelease.
		["0.1.1", ["0.1.0", "0.2.0-rc.0"], "latest"],
	] as const) {
		assert.equal(chooseDistTag(version, published), tag);
	}
});

test("a release older than one already out is refused", () => {
	for (const [version, published] of [
		["0.1.5", ["0.1.0", "0.2.0"]],
		["0.1.0-rc.4", ["0.1.0-rc.3", "0.1.0"]],
		["0.2.0-rc.0", ["0.1.0", "0.2.0"]],
		["0.1.1-rc.0", ["0.1.0", "0.2.0-rc.1"]],
		// Prereleases of one version: by stage, then by number.
		["0.2.0-alpha.9", ["0.1.0", "0.2.0-rc.0"]],
		["0.1.0-beta.0", ["0.1.0-rc.0"]],
		["0.1.0-rc.0", ["0.1.0-rc.1"]],
		["0.1.0-rc.9", ["0.1.0-rc.10"]],
	] as const) {
		assert.throws(
			() => chooseDistTag(version, published),
			/isn't newer than/,
		);
	}
});

/**
 * A fetch stand-in answering with only what `checkRegistry` reads: the
 * status, and the package document's published versions.
 */
function registry(status: number, versions: string[] = []) {
	const urls: string[] = [];
	const request = (async (url: string) => {
		urls.push(url);
		return {
			status,
			ok: status >= 200 && status < 300,
			json: async () => ({
				versions: Object.fromEntries(versions.map((v) => [v, {}])),
			}),
		};
	}) as unknown as typeof fetch;
	return { urls, request };
}

test("registry preflight allows only an unpublished version and picks its dist-tag", async () => {
	const answer = registry(200, ["0.1.0-rc.3"]);
	assert.deepEqual(await checkRegistry("0.1.0", answer.request), {
		distTag: "latest",
	});
	assert.deepEqual(answer.urls, [
		"https://registry.npmjs.org/@monarcode%2Fsession-kit",
	]);
	assert.deepEqual(
		await checkRegistry("0.2.0-rc.0", registry(200, ["0.1.0"]).request),
		{ distTag: "next" },
	);
	await assert.rejects(
		checkRegistry("0.1.0-rc.3", registry(200, ["0.1.0-rc.3"]).request),
		/already published/,
	);
});

test("registry preflight fails when it can't see what's published", async () => {
	// The package is on npm, so a 404 is the registry failing.
	await assert.rejects(
		checkRegistry(manifest.version, registry(404).request),
		/HTTP 404/,
	);
	await assert.rejects(
		checkRegistry(manifest.version, registry(503).request),
		/HTTP 503/,
	);
	const noVersions = (async () => ({
		status: 200,
		ok: true,
		json: async () => ({ error: "not found" }),
	})) as unknown as typeof fetch;
	await assert.rejects(
		checkRegistry(manifest.version, noVersions),
		/no list of versions/,
	);
	await assert.rejects(
		checkRegistry(manifest.version, async () => {
			throw new Error("Network unavailable");
		}),
		/Network unavailable/,
	);
});

test("release.json carries the dist-tag and prerelease flag the workflow reads", async (t) => {
	const directory = await mkdtemp(join(tmpdir(), "session-kit-release-"));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const version = "0.2.0-rc.0";
	const prepared = prepareRelease(
		{ ...manifest, version },
		`# Changelog\n\n## ${version}\n\nNotes.\n`,
		version,
	);
	await writeRelease(
		directory,
		prepared,
		await checkRegistry(version, registry(200, ["0.1.0"]).request),
	);
	const written = JSON.parse(
		await readFile(join(directory, "release.json"), "utf8"),
	);
	assert.equal(written.distTag, "next");
	assert.equal(written.prerelease, true);
	assert.equal(
		await readFile(join(directory, "release-notes.md"), "utf8"),
		"Notes.\n",
	);
});
