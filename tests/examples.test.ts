import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const examples = join(import.meta.dirname, "..", "examples");

// Each example app stands alone, so these files are copies rather than
// imports. Edit one, then copy it to the rest.
const copies = {
	"the TanStack Router UI": [
		"tanstack-router/src/ui.tsx",
		"tanstack-start-spa/src/ui.tsx",
	],
	"the React Router UI": [
		"react-router-declarative/src/ui.tsx",
		"react-router-data/src/ui.tsx",
		"react-router-framework-spa/app/ui.tsx",
	],
	"auth with the user from the sign-in response": [
		"tanstack-router/src/auth.ts",
		"react-router-declarative/src/auth.ts",
		"react-router-framework-spa/app/auth.ts",
	],
	// Start's server-rendered app reports a failed read in its root route, so
	// its guarded layout has no error component.
	"the TanStack Router guarded layout": [
		"tanstack-router/src/routes/_authenticated.tsx",
		"tanstack-start-spa/src/routes/_authenticated.tsx",
		"tanstack-start-spa-effetch/src/routes/_authenticated.tsx",
	],
	"the TanStack Router login route": [
		"tanstack-router/src/routes/login.tsx",
		"tanstack-start-spa/src/routes/login.tsx",
		"tanstack-start-spa-effetch/src/routes/login.tsx",
		"tanstack-start-ssr/src/routes/login.tsx",
	],
	"the TanStack Router home page": [
		"tanstack-router/src/routes/_authenticated/index.tsx",
		"tanstack-start-spa/src/routes/_authenticated/index.tsx",
		"tanstack-start-spa-effetch/src/routes/_authenticated/index.tsx",
	],
	"the TanStack Start SPA router": [
		"tanstack-start-spa/src/router.tsx",
		"tanstack-start-spa-effetch/src/router.tsx",
	],
	"the TanStack Start SPA settings": [
		"tanstack-start-spa/src/start.ts",
		"tanstack-start-spa-effetch/src/start.ts",
	],
	"the DummyJSON address": [
		"tanstack-start-ssr/src/auth/api.ts",
		"next-app/lib/auth/api.ts",
		"react-router-framework-ssr/app/auth/api.ts",
	],
	"the server's DummyJSON sign-in and refresh": [
		"tanstack-start-ssr/src/auth/backend.ts",
		"next-app/lib/auth/backend.ts",
		"react-router-framework-ssr/app/auth/backend.ts",
	],
	"auth with the user from the access token": [
		"tanstack-start-spa/src/auth.ts",
		"react-router-data/src/auth.ts",
	],
	"the Effect apps' DummyJSON schemas": [
		"tanstack-start-spa-effetch/src/backend.ts",
		"effect-ui-spa/src/backend.ts",
		"effect-ui-ssr/src/backend.ts",
	],
	"the Effect apps' refresh": [
		"tanstack-start-spa-effetch/src/refresh.ts",
		"effect-ui-spa/src/refresh.ts",
		"effect-ui-ssr/src/refresh.ts",
	],
	"the Effect apps' API client": [
		"tanstack-start-spa-effetch/src/api.ts",
		"effect-ui-spa/src/api.ts",
		"effect-ui-ssr/src/api.ts",
	],
	"the Effect apps' browser client": [
		"tanstack-start-spa-effetch/src/auth.ts",
		"effect-ui-spa/src/auth.ts",
	],
	"the Effect UI apps' error messages": [
		"effect-ui-spa/src/errors.ts",
		"effect-ui-ssr/src/errors.ts",
	],
	"the Effect UI apps' DummyJSON sign-in": [
		"effect-ui-spa/src/login.ts",
		"effect-ui-ssr/src/login.ts",
	],
	"the Effect UI apps' auth owner": [
		"effect-ui-spa/src/owner.ts",
		"effect-ui-ssr/src/owner.ts",
	],
	"the Effect UI apps' components": [
		"effect-ui-spa/src/ui.ts",
		"effect-ui-ssr/src/ui.ts",
	],
};

for (const [name, files] of Object.entries(copies)) {
	test(`example apps share one copy of ${name}`, () => {
		const [first, ...rest] = files.map((file) => ({
			file,
			text: readFileSync(join(examples, file), "utf8"),
		}));
		for (const copy of rest)
			assert.equal(
				copy.text,
				first!.text,
				`${copy.file} differs from ${first!.file}`,
			);
	});
}
