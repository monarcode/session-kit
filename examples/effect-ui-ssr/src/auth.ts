import { createMirrorAuth, type Session } from "@monarcode/session-kit";
import * as Schema from "effect/Schema";

import { SessionUser } from "./backend";

const SignedIn = Schema.Struct({ sessionId: Schema.String, user: SessionUser });

/** What the sign-in route answers with: the session, or why it failed. */
const SignInAnswer = Schema.Union([
	SignedIn,
	Schema.Struct({ message: Schema.String }),
]);

/**
 * The browser's client. It mirrors the session the server keeps in its
 * cookie, starting from the one the page was rendered with, and calls the
 * session route at `/api/session` to sign out and to get the access token.
 * `entry.client.ts` creates it once per page load.
 */
export function createAppAuth(
	session: Session<typeof SessionUser.Type> | null,
) {
	return createMirrorAuth({
		name: "session-kit-example",
		session,
		endpoint: "/api/session",
		// The server signs in with DummyJSON and sets the cookie. A wrong
		// password rejects with DummyJSON's message.
		signIn: async (input: { username: string; password: string }) => {
			const response = await fetch("/api/sign-in", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(input),
			});
			const answer = await response
				.json()
				.then(Schema.decodeUnknownSync(SignInAnswer))
				// Such as a server error's page, which isn't JSON.
				.catch(() => ({
					message: `Couldn't sign in (HTTP ${response.status})`,
				}));
			if ("message" in answer) throw new Error(answer.message);
			return answer;
		},
	});
}

// Registered once, so every `Auth` Effect and the owner carry this client's
// user, on the server too.
declare module "@monarcode/session-kit" {
	interface Register {
		auth: ReturnType<typeof createAppAuth>;
	}
}
