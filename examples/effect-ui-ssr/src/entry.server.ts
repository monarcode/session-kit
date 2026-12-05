import { AuthError } from "@monarcode/session-kit";
import {
	requestJar,
	sessionHandler,
	type CookieJar,
} from "@monarcode/session-kit/server";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HtmlServer } from "effect/ui/html";
import { document } from "virtual:effect/ui/document";

import { App } from "./app";
import { errorMessage } from "./errors";
import { login } from "./login";
import { requestLayer, serverAuth } from "./server/auth";

// The server entry: the routes the Vite plugin serves, on Effect's
// `HttpRouter`. Session kit's server side works with web `Request`s and
// `Response`s, so each route converts to them and back.

/**
 * Answers with `handle`'s `Response`, given the request's cookie jar:
 * `respond` adds the cookies the handler set. Each handler runs on its own,
 * so nothing it builds is shared with another request.
 */
const withJar = (
	handle: (request: Request, jar: CookieJar) => Effect.Effect<Response>,
) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest.toWeb(
			yield* HttpServerRequest.HttpServerRequest,
		);
		const { jar, respond } = requestJar(request);
		const response = yield* Effect.promise((signal) =>
			respond(() => Effect.runPromise(handle(request, jar), { signal })),
		);
		return HttpServerResponse.fromWeb(response);
	});

// It depends on who is signed in, so no cache may keep it.
const noStore = { "Cache-Control": "private, no-store" };

/**
 * Why the page couldn't read the session. `INVALID_OPTIONS` is the server's
 * setup, such as a `SESSION_SECRET` under 32 characters, which no reload
 * fixes. Otherwise the access token expired, and DummyJSON couldn't renew it.
 */
const sessionProblem = (error: unknown) =>
	Effect.logError("Couldn't read the session", error).pipe(
		Effect.as(
			error instanceof AuthError && error.code === "INVALID_OPTIONS"
				? new Response("The server's session isn't set up.", {
						status: 500,
						headers: noStore,
					})
				: new Response("Couldn't check your session. Reload to retry.", {
						status: 503,
						headers: noStore,
					}),
		),
	);

/** The page, rendered with the request's session and its todos. */
const page = (_: Request, jar: CookieJar) =>
	Effect.gen(function* () {
		// While the response can still save a renewed cookie. The example's
		// tokens live a minute: refresh in their last 15 seconds.
		yield* Effect.promise(() =>
			serverAuth.refreshIfDue(jar, { within: 15 }).catch(() => {}),
		);
		const session = yield* Effect.tryPromise({
			try: () => serverAuth.getSession(jar),
			catch: (error) => error,
		});
		// The page carries the session and the todos, never a token.
		const rendered = yield* HtmlServer.renderToHtml(
			App,
			{ session },
			{ includeProps: true, budget: "2 seconds" },
		).pipe(Effect.provide(requestLayer(jar)));
		return new Response(document(rendered), {
			headers: { "Content-Type": "text/html; charset=utf-8", ...noStore },
		});
	}).pipe(
		Effect.catch(sessionProblem),
		// Answered here, not thrown: `respond` then still saves a renewed cookie.
		Effect.catchCause((cause) =>
			Effect.logError("Couldn't render the page", cause).pipe(
				Effect.as(
					new Response("Something went wrong.", {
						status: 500,
						headers: noStore,
					}),
				),
			),
		),
	);

const SignInInput = Schema.Struct({
	username: Schema.String,
	password: Schema.String,
});

/** A failed sign-in, as the browser's client reads it. */
const refused = (status: number, message: string) =>
	Response.json({ message }, { status });

/**
 * Signs in with DummyJSON, then keeps its tokens in the cookie. Answers
 * with the session, which holds no tokens, or with why it failed. The
 * browser's client calls it from its `signIn` option.
 */
const signIn = (request: Request, jar: CookieJar) =>
	Effect.gen(function* () {
		// Another site's form can't send JSON, so only this site's pages sign in.
		if (!request.headers.get("content-type")?.startsWith("application/json"))
			return new Response(null, { status: 415 });
		const input = yield* Effect.tryPromise(() => request.json()).pipe(
			Effect.flatMap(Schema.decodeUnknownEffect(SignInInput)),
			Effect.option,
		);
		if (Option.isNone(input))
			return refused(400, "Send a username and a password.");
		const { username, password } = input.value;
		return yield* login(username, password).pipe(
			Effect.mapError((error) =>
				// DummyJSON refused the password, or couldn't be reached.
				error._tag === "HttpError" && error.status < 500
					? refused(401, errorMessage(error))
					: refused(502, errorMessage(error)),
			),
			Effect.flatMap((tokens) =>
				Effect.tryPromise({
					try: () => serverAuth.signIn(jar, tokens),
					// Such as a user the schema rejects (`USER_VALIDATION_FAILED`).
					catch: (error) =>
						refused(
							500,
							error instanceof Error
								? error.message
								: "Couldn't sign in.",
						),
				}),
			),
			Effect.map((session) => Response.json(session)),
			// A refusal is a response too.
			Effect.catch((response) => Effect.succeed(response)),
			Effect.provide(requestLayer(jar)),
		);
	});

/** The session route: the browser's client signs out and gets the token. */
const handleSession = sessionHandler(serverAuth);

export default Layer.mergeAll(
	HttpRouter.add("GET", "/", withJar(page)),
	HttpRouter.add("POST", "/api/sign-in", withJar(signIn)),
	HttpRouter.add(
		"*",
		"/api/session",
		withJar((request, jar) =>
			Effect.promise(() => handleSession(request, jar)),
		),
	),
);

// No pages are prerendered: each request renders its own.
export const prerender: ReadonlyArray<string> = [];
