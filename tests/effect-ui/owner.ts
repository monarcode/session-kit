// The owner on Effect UI's test host, without a DOM. Loaded by
// `tests/effect-ui.test.ts`, which skips it before effect 4.2.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createMirrorAuth } from "@monarcode/session-kit";
import { Auth } from "@monarcode/session-kit/effect";
import { createAuthOwner } from "@monarcode/session-kit/effect-ui";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { Html } from "effect/ui/html";
import { TestHost } from "effect/ui/testing";
import { z } from "zod";

import { client, code, useBrowserMocks } from "../helpers.ts";

useBrowserMocks();

const User = Schema.toStandardSchemaV1(
	Schema.Struct({ id: Schema.String, email: Schema.String }),
);
const AppAuth = createAuthOwner({ user: User });
const alice = { id: "alice", email: "alice@example.com" };
const bob = { id: "bob", email: "bob@example.com" };

/** A client typed by `User`, over the tests' storage. */
const newClient = () => client({ user: User });

/** Shows what the owner shares: its status, and the user's id when set. */
const Status = Html.component({
	name: "Status",
	model: Schema.Null,
	message: Schema.Never,
	reads: { auth: AppAuth },
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) => {
		const auth = h.reads.auth;
		return h.p(
			auth.status === "authenticated"
				? `authenticated:${auth.user.id}`
				: auth.status,
		);
	},
});

/** Shows the keys of what the owner shares. */
const Keys = Html.component({
	name: "Keys",
	model: Schema.Null,
	message: Schema.Never,
	reads: { auth: AppAuth },
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) => h.p(Object.keys(h.reads.auth).sort().join(",")),
});

const AppProps = Schema.Struct({
	initial: Schema.optional(
		Schema.Union([AppAuth.State, AppAuth.Session, Schema.Null]),
	),
	keys: Schema.optional(Schema.Boolean),
});

const App = Html.component({
	name: "App",
	props: AppProps,
	model: Schema.Null,
	message: Schema.Never,
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) =>
		AppAuth(h, {
			props:
				h.props.initial === undefined ? {} : { initial: h.props.initial },
			view: () => (h.props.keys ? Keys(h, {}) : Status(h, {})),
		}),
});

/** What the tests read of a mounted root. */
type Root = { text(): string; frames(): ReadonlyArray<string> };

/**
 * Mounts `App` with `auth` as the `Auth` service, runs `body` with its root,
 * and unmounts it.
 */
const mounted = <A>(
	auth: object,
	props: typeof AppProps.Type,
	body: (root: Root) => Effect.Effect<A, unknown, TestHost.TestHost>,
) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const root = yield* TestHost.mount(App, props);
			yield* TestHost.settle;
			return yield* body(root);
		}).pipe(
			Effect.provide(
				Layer.mergeAll(Auth.layer(auth as never), TestHost.layer()),
			),
			Effect.scoped,
		),
	);

/** Waits for the client's change to reach the tree. */
const after = (change: () => Promise<unknown>) =>
	Effect.promise(change).pipe(Effect.andThen(TestHost.settle));

test("createAuthOwner refuses a user that isn't an Effect Schema", () => {
	assert.throws(
		() => createAuthOwner({ user: z.object({ id: z.string() }) as never }),
		code("INVALID_OPTIONS"),
	);
	assert.throws(
		() => createAuthOwner(undefined as never),
		code("INVALID_OPTIONS"),
	);
});

test("the owner starts from initial, then follows the client", async () => {
	const auth = newClient();
	await auth.signIn({ accessToken: "access-1", user: alice });
	const firstFrame = (props: Parameters<typeof mounted>[1]) =>
		mounted(auth, props, (root) => Effect.succeed(root.frames()));

	const cases = [
		[{}, "initializing"],
		[{ initial: null }, "unauthenticated"],
		[{ initial: { sessionId: "s-bob", user: bob } }, "authenticated:bob"],
		[
			{ initial: { status: "locked", user: bob, sessionId: "s-bob" } },
			"locked",
		],
	] as const;
	for (const [props, seed] of cases) {
		const frames = await firstFrame(props);
		assert.equal(frames[0], seed);
		assert.equal(frames.at(-1), "authenticated:alice");
	}
});

test("the owner follows sign-in, an account switch and sign-out", async () => {
	const auth = newClient();
	const seen = await mounted(auth, { initial: null }, (root) =>
		Effect.gen(function* () {
			const texts = [root.text()];
			yield* after(() =>
				auth.signIn({ accessToken: "access-1", user: alice }),
			);
			texts.push(root.text());
			yield* after(() =>
				auth.signIn({ accessToken: "access-2", user: bob }),
			);
			texts.push(root.text());
			yield* after(() => auth.signOut());
			texts.push(root.text());
			return texts;
		}),
	);
	assert.deepEqual(seen, [
		"unauthenticated",
		"authenticated:alice",
		"authenticated:bob",
		"unauthenticated",
	]);
});

test("the owner follows a mirror client", async () => {
	const auth = createMirrorAuth<typeof User.Type>({
		name: "test",
		session: { sessionId: "s-alice", user: alice },
		revalidate: async () => null,
		signOut: async () => {},
	});
	const seen = await mounted(
		auth,
		{ initial: { sessionId: "s-alice", user: alice } },
		(root) =>
			Effect.gen(function* () {
				const before = root.frames();
				yield* after(async () =>
					auth.adopt({ sessionId: "s-bob", user: bob }),
				);
				return { before, after: root.text() };
			}),
	);
	assert.deepEqual(seen.before, ["authenticated:alice"]);
	assert.equal(seen.after, "authenticated:bob");
});

test("the owner mounts the client while it's on the page", async () => {
	const auth = newClient();
	let mounts = 0;
	let unmounts = 0;
	const counted = {
		...auth,
		mount: () => {
			mounts++;
			const unmount = auth.mount();
			return () => {
				unmounts++;
				unmount();
			};
		},
	};
	const whileMounted = await mounted(counted, {}, () =>
		Effect.succeed({ mounts, unmounts }),
	);
	assert.deepEqual(whileMounted, { mounts: 1, unmounts: 0 });
	assert.deepEqual({ mounts, unmounts }, { mounts: 1, unmounts: 1 });
});

test("a plain mount from a restored client shows no initializing frame", async () => {
	await newClient().signIn({ accessToken: "access-1", user: alice });
	// The next page load: a new client over the same storage, restored first.
	const auth = newClient();
	await auth.getSession();
	const frames = await mounted(auth, { initial: auth.state.get() }, (root) =>
		Effect.succeed(root.frames()),
	);
	assert.deepEqual(frames, ["authenticated:alice"]);
});

test("the owner shares status, user and sessionId, and nothing else", async () => {
	const auth = newClient();
	await auth.signIn({ accessToken: "access-1", user: alice });
	const keys = await mounted(
		auth,
		{ initial: auth.state.get(), keys: true },
		(root) => Effect.succeed(root.frames()),
	);
	assert.deepEqual(new Set(keys), new Set(["sessionId,status,user"]));
});
