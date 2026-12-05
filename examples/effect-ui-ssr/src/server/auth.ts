// Holds the secret and the tokens: only the server entry imports it.
import { fromAccessToken } from "@monarcode/session-kit";
import { Auth } from "@monarcode/session-kit/effect";
import {
	createServerAuth,
	type CookieJar,
} from "@monarcode/session-kit/server";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { ApiClientLive } from "../api";
import { SessionUser } from "../backend";
import { refreshSession } from "../refresh";

/**
 * Seals the cookie: set `SESSION_SECRET` to 32 or more random characters.
 * `vite dev` falls back to a development secret. Elsewhere, a missing one
 * makes every session call reject with `INVALID_OPTIONS`.
 */
function sessionSecret(): string {
	return (
		// `||`, so an empty variable falls back too.
		process.env.SESSION_SECRET ||
		(import.meta.env.DEV ? "development-only-secret-do-not-deploy" : "")
	);
}

/**
 * Keeps both tokens and the user in an encrypted, httpOnly cookie. With
 * `clientCredentials`, the browser can ask for the access token through the
 * session route, so its queries can call DummyJSON. The refresh token stays
 * here.
 */
export const serverAuth = createServerAuth({
	name: "session-kit-example",
	user: fromAccessToken(Schema.toStandardSchemaV1(SessionUser)),
	secret: sessionSecret(),
	refresh: ({ refreshToken, signal }) => refreshSession(refreshToken, signal),
	clientCredentials: true,
	// `vite dev` serves plain http; Safari drops Secure cookies there.
	cookie: { secure: !import.meta.env.DEV },
});

/**
 * What one request's Effects run with: its session as the `Auth` service,
 * and the API client that reads its access token. Built for each request,
 * so one request's session never reaches another.
 */
export const requestLayer = (jar: CookieJar) =>
	ApiClientLive.pipe(
		Layer.provideMerge(Auth.layer(serverAuth.forRequest(jar))),
		Layer.provide(FetchHttpClient.layer),
	);
