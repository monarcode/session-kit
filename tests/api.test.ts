import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { apiSnapshot, SNAPSHOT } from "../scripts/api-snapshot.mjs";

/** The lines of `from` that `to` doesn't have, each marked with `sign`. */
function missingLines(from: string[], to: string[], sign: string) {
	const left = new Map<string, number>();
	for (const line of to) left.set(line, (left.get(line) ?? 0) + 1);
	return from.flatMap((line) => {
		const count = left.get(line) ?? 0;
		left.set(line, count - 1);
		return count > 0 ? [] : [`${sign} ${line}`];
	});
}

test(
	"the published declarations match the API snapshot",
	{
		// Some declarations are types tsc infers from a peer's, such as
		// Effect's service classes, so the snapshot holds for the lockfile's
		// peers. CI's job on the oldest supported peers turns it off.
		skip:
			process.env.SESSION_KIT_API_SNAPSHOT === "off" &&
			"SESSION_KIT_API_SNAPSHOT is off",
	},
	() => {
		const actual = apiSnapshot();
		const expected = readFileSync(SNAPSHOT, "utf8").replaceAll("\r\n", "\n");
		if (actual === expected) return;
		const [now, before] = [actual, expected].map((text) => text.split("\n"));
		const changed = [
			...missingLines(before!, now!, "-"),
			...missingLines(now!, before!, "+"),
		];
		assert.fail(
			[
				"The published API changed:",
				"",
				...(changed.length > 0
					? changed
					: ["(Only the order of the declarations changed.)"]),
				"",
				"If that's intended, run `pnpm run api:update` and check the diff of tests/public-api.snapshot: within 0.1.x, it may only add to the API, or the update breaks the versioning promise. A declaration that moved to another file shows as removed and added.",
			].join("\n"),
		);
	},
);
