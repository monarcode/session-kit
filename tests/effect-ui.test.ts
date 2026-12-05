import { test } from "node:test";

import { installedAtLeast } from "../scripts/docs-pages.mjs";

// `./effect-ui` needs effect 4.2. CI's job for the oldest peers installs
// 4.1, where `effect/ui` doesn't exist, so the tests load only past it. The
// path is a variable, so this file's type check doesn't follow it.
const cases = "./effect-ui/owner.ts";
if (installedAtLeast("effect", "4.2")) await import(cases);
else test.skip("./effect-ui: it needs effect 4.2 or later");
