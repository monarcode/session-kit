import * as Effect from "effect/Effect";

import { ApiClient } from "./api";
import { expiresInMins, SessionTokens } from "./backend";

/**
 * Signs in with DummyJSON, and returns its tokens, which carry the user.
 * Sent without a token, as it's how one is got.
 */
export const login = (username: string, password: string) =>
	Effect.gen(function* () {
		const client = yield* ApiClient;
		return yield* client.post("/auth/login", {
			body: { username, password, expiresInMins },
			output: SessionTokens,
			plugins: { sessionBearer: false },
		});
	});
