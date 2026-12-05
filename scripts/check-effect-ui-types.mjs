import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { installedAtLeast } from "./docs-pages.mjs";

// `./effect-ui` needs effect 4.2. The CI job for the oldest supported peers
// installs 4.1, where `effect/ui` doesn't exist.
if (!installedAtLeast("effect", "4.2")) {
	console.log(
		"- tests/effect-ui-consumer*.ts and tests/effect-ui/ skipped: they need effect 4.2 or later",
	);
} else {
	const tsc = fileURLToPath(
		new URL("../node_modules/typescript/bin/tsc", import.meta.url),
	);
	for (const args of [
		["-p", "tests/tsconfig.effect-ui.json"],
		["-p", "tests/tsconfig.effect-ui.bundler.json"],
		[
			"-p",
			"tests/tsconfig.effect-ui.json",
			"--exactOptionalPropertyTypes",
			"false",
		],
		["-p", "tests/tsconfig.effect-ui.unregistered.json"],
		["-p", "tests/tsconfig.effect-ui-tests.json"],
	])
		execFileSync(process.execPath, [tsc, ...args], { stdio: "inherit" });
}
