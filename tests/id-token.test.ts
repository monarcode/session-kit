import assert from "node:assert/strict";
import { test } from "node:test";

import { fromIdToken } from "@monarcode/session-kit";
import { z } from "zod";

import {
	broadcast,
	cleanups,
	client,
	code,
	credentialsOf,
	flush,
	jwt,
	saved,
	SESSION,
	sessionOf,
	useBrowserMocks,
	values,
} from "./helpers.ts";

useBrowserMocks();

const idUser = fromIdToken(
	z.object({ sub: z.string(), email: z.string() }),
	(claims) => ({ id: claims.sub, email: claims.email }),
);
const alice = { sub: "alice", email: "alice@example.com" };

/** A provider whose refreshes return a new ID token only when asked to. */
const provider = () => {
	const backend = {
		refreshes: 0,
		idToken: undefined as string | undefined,
		refresh: async () => ({
			accessToken: `opaque-access-${++backend.refreshes}`,
			...(backend.idToken !== undefined && { idToken: backend.idToken }),
		}),
	};
	return backend;
};

test("fromIdToken reads the user from the ID token and saves no user", async () => {
	const auth = client({ user: idUser });
	await auth.signIn({
		accessToken: "opaque-access",
		idToken: jwt(alice),
		refreshToken: "refresh-1",
	});
	const expected = { id: "alice", email: "alice@example.com" };
	assert.deepEqual(auth.state.get().user, expected);
	assert.equal("user" in saved(), false);
	assert.equal(saved().idToken, jwt(alice));
	assert.equal(saved().v, 4);
	assert.equal("updateUser" in auth, false);
	assert.equal((await credentialsOf(auth)).idToken, jwt(alice));
	const restored = client({ user: idUser });
	assert.deepEqual((await sessionOf(restored)).user, expected);
	assert.equal((await credentialsOf(restored)).idToken, jwt(alice));
});

test("fromIdToken refuses a sign-in without a readable ID token", async () => {
	const auth = client({ user: idUser });
	await assert.rejects(
		auth.signIn({ accessToken: jwt(alice) }),
		code("USER_VALIDATION_FAILED"),
	);
	await assert.rejects(
		auth.signIn({ accessToken: "access", idToken: "not-a-jwt" }),
		code("USER_VALIDATION_FAILED"),
	);
	await assert.rejects(
		auth.signIn({ accessToken: "access", idToken: jwt({ sub: "alice" }) }),
		code("USER_VALIDATION_FAILED"),
	);
	// A blank ID token counts as none, as 0.1.0 ignored it.
	await assert.rejects(
		auth.signIn({ accessToken: "access", idToken: " " }),
		code("USER_VALIDATION_FAILED"),
	);
	await assert.rejects(
		// @ts-expect-error: an ID token is a string.
		auth.signIn({ accessToken: "access", idToken: 42 }),
		code("INVALID_SESSION"),
	);
	assert.equal(await auth.getSession(), null);
	assert.equal(saved(), null);
});

test("a refresh without an ID token keeps the last one and the user", async () => {
	const backend = provider();
	const auth = client({ user: idUser, refresh: backend.refresh });
	await auth.signIn({
		accessToken: "opaque-access",
		idToken: jwt(alice),
		refreshToken: "refresh-1",
	});
	const before = auth.state.get();
	await auth.refresh();
	const credentials = await credentialsOf(auth);
	assert.equal(credentials.accessToken, "opaque-access-1");
	assert.equal(credentials.idToken, jwt(alice));
	assert.equal(auth.state.get().user, before.user);
	assert.equal(auth.state.get().version, before.version);
	assert.equal(saved().idToken, jwt(alice));

	backend.idToken = jwt({ ...alice, email: "alice@new.example" });
	await auth.refresh();
	assert.equal(auth.state.get().user?.email, "alice@new.example");
	assert.equal((await credentialsOf(auth)).idToken, backend.idToken);
});

test("other tabs follow a new ID token", async () => {
	const backend = provider();
	const a = client({ user: idUser, refresh: backend.refresh });
	await a.signIn({
		accessToken: "opaque-access",
		idToken: jwt(alice),
		refreshToken: "refresh-1",
	});
	const b = client({ user: idUser, refresh: backend.refresh });
	cleanups.push(b.mount());
	await flush();
	backend.idToken = jwt({ ...alice, email: "alice@new.example" });
	await a.refresh();
	await broadcast();
	assert.equal(b.state.get().user?.email, "alice@new.example");
	assert.equal((await credentialsOf(b)).idToken, backend.idToken);
});

test("any user source keeps an ID token, and credentials have one only then", async () => {
	const backend = provider();
	const auth = client({ refresh: backend.refresh });
	await auth.signIn({
		accessToken: "access",
		refreshToken: "refresh-1",
		user: { id: "1", email: "a@example.com" },
	});
	assert.equal("idToken" in (await credentialsOf(auth)), false);
	assert.equal("idToken" in saved(), false);

	await auth.signIn({
		accessToken: "access",
		idToken: "opaque-id-token",
		refreshToken: "refresh-1",
		user: { id: "1", email: "a@example.com" },
	});
	await auth.refresh();
	assert.equal((await credentialsOf(auth)).idToken, "opaque-id-token");
});

test("fromIdToken can't be combined with locking", () => {
	assert.throws(
		// @ts-expect-error: locking needs a user schema.
		() => client({ user: idUser, locking: true }),
		code("INVALID_OPTIONS"),
	);
});

test("a refresh that keeps the ID token doesn't read it again", async () => {
	let decodes = 0;
	let expired = false;
	const backend = provider();
	const auth = client({
		user: fromIdToken(z.object({ sub: z.string() }), undefined, {
			decode: (idToken) => {
				decodes++;
				// A verifier that, wrongly, rejects the token once it expires.
				if (expired) throw new Error("ID token expired");
				return JSON.parse(atob(idToken.split(".")[1]!));
			},
		}),
		refresh: backend.refresh,
	});
	await auth.signIn({
		accessToken: "opaque-access",
		idToken: jwt({ sub: "alice" }),
		refreshToken: "refresh-1",
	});
	assert.equal(decodes, 1);
	expired = true;
	await auth.refresh();
	assert.equal(decodes, 1);
	assert.equal((await credentialsOf(auth)).accessToken, "opaque-access-1");
	assert.deepEqual(auth.state.get().user, { sub: "alice" });
});

test("a null ID token counts as none, from sign-in and from a refresh", async () => {
	const auth = client({
		// A backend's JSON, passed through as it arrives.
		refresh: async () =>
			JSON.parse('{"accessToken":"access-2","idToken":null}'),
	});
	await auth.signIn({
		accessToken: "access",
		refreshToken: "refresh-1",
		// @ts-expect-error: some backends send null for a missing ID token.
		idToken: null,
		user: { id: "1", email: "a@example.com" },
	});
	assert.equal("idToken" in (await credentialsOf(auth)), false);
	await auth.signIn({
		accessToken: "access",
		refreshToken: "refresh-1",
		idToken: "id-token",
		user: { id: "1", email: "a@example.com" },
	});
	await auth.refresh();
	const credentials = await credentialsOf(auth);
	assert.equal(credentials.accessToken, "access-2");
	assert.equal(credentials.idToken, "id-token");
});

test("a save without the ID token, as an older version writes, keeps the last one", async () => {
	const a = client({ user: idUser });
	await a.signIn({
		accessToken: "opaque-access",
		idToken: jwt(alice),
		refreshToken: "refresh-1",
	});
	const b = client({ user: idUser });
	cleanups.push(b.mount());
	await flush();
	const { idToken: _dropped, ...older } = saved();
	values.set(
		SESSION,
		JSON.stringify({ ...older, accessToken: "opaque-access-2" }),
	);
	await broadcast();
	const credentials = await credentialsOf(b);
	assert.equal(credentials.accessToken, "opaque-access-2");
	assert.equal(credentials.idToken, jwt(alice));
	assert.equal(b.state.get().user?.id, "alice");
});
