import { test } from "node:test";

import { installedAtLeast } from "../scripts/docs-pages.mjs";

// See `effect-ui.test.ts`: these need effect 4.2 too.
const cases = "./effect-ui/hydration.ts";
if (installedAtLeast("effect", "4.2")) await import(cases);
else test.skip("./effect-ui: it needs effect 4.2 or later");
