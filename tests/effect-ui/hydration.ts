// Server rendering and hydration with the owner. Loaded by
// `tests/effect-ui-hydration.test.ts`, which skips it before effect 4.2.
import "./dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

import { createMirrorAuth } from "@monarcode/session-kit";
import { Auth } from "@monarcode/session-kit/effect";
import { createAuthOwner } from "@monarcode/session-kit/effect-ui";
import { createServerAuth, requestJar } from "@monarcode/session-kit/server";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { Html, HtmlServer } from "effect/ui/html";
import { ssr } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";

import { cookieHeader, SECRET } from "../helpers.ts";

const User = Schema.toStandardSchemaV1(
	Schema.Struct({ id: Schema.String, email: Schema.String }),
);
const AppAuth = createAuthOwner({ user: User });
const alice = { id: "alice", email: "alice@example.com" };

const Status = Html.component({
	name: "Status",
	model: Schema.Null,
	message: Schema.Never,
	reads: { auth: AppAuth },
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) =>
		h.reads.auth.status === "authenticated"
			? h.p(`Signed in as ${h.reads.auth.user.id}`)
			: h.a.attr("href", "/login").children("Sign in"),
});

const App = Html.component({
	name: "App",
	props: Schema.Struct({ session: Schema.NullOr(AppAuth.Session) }),
	model: Schema.Null,
	message: Schema.Never,
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) =>
		AppAuth(h, {
			props: { initial: h.props.session },
			view: () => h.main(Status(h, {})),
		}),
});

const serverAuth = createServerAuth({
	name: "test",
	user: User,
	secret: SECRET,
});

/** A browser's `Cookie` header after signing in as Alice. */
async function signedIn() {
	const { jar, respond } = requestJar(new Request("https://app.test/login"));
	const response = await respond(async () => {
		await serverAuth.signIn(jar, {
			accessToken: "access-1",
			refreshToken: "refresh-1",
			expiresIn: 900,
			user: alice,
		});
		return new Response("Signed in");
	});
	return cookieHeader(response);
}

/** The page handler: renders `App` with the request's session. */
function handle(request: Request) {
	const { jar, respond } = requestJar(request);
	return respond(async () => {
		await serverAuth.refreshIfDue(jar).catch(() => {});
		const session = await serverAuth.getSession(jar);
		const page = await Effect.runPromise(
			HtmlServer.renderToHtml(App, { session }, { includeProps: true }).pipe(
				Effect.provide(Auth.layer(serverAuth.forRequest(jar))),
			),
		);
		const state = HtmlServer.serializeState(page.state);
		return Response.json({ html: page.html, state, session });
	});
}

test("a page rendered for the request's session carries no tokens", async () => {
	const cookie = await signedIn();
	const response = await handle(
		new Request("https://app.test/", { headers: { cookie } }),
	);
	const page: { html: string; state: string } = await response.json();
	assert.match(page.html, /Signed in as alice/);
	assert.match(page.state, /SessionKitAuth/);
	assert.doesNotMatch(page.state, /access-1|refresh-1/);

	const signedOut = await handle(new Request("https://app.test/"));
	const empty: { html: string } = await signedOut.json();
	assert.match(empty.html, /Sign in/);
});

test("a mirror seeded with the page's session hydrates without a change", async () => {
	const session = { sessionId: "s-alice", user: alice };
	const auth = createMirrorAuth<typeof User.Type>({
		name: "test",
		session,
		revalidate: async () => session,
		signOut: async () => {},
	});
	const frames = await Effect.runPromise(
		Effect.gen(function* () {
			const result = yield* ssr(App, { session });
			yield* TestHost.settle;
			return result.root.frames();
		}).pipe(
			Effect.provide(
				Layer.mergeAll(
					Auth.layer(auth as never),
					TestHost.layer(),
					TestClock.layer(),
				),
			),
			Effect.scoped,
		),
	);
	assert.deepEqual(frames, ["Signed in as alice"]);
});
