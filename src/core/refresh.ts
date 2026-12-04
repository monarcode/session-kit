import { AuthError } from "./errors.js";
import { isRecord } from "./json.js";
import type { StoredSession } from "./persistence.js";
import type { UserResolver } from "./sources.js";
import {
	receiveTokens,
	tokensOf,
	withLastIdToken,
	type SessionTokens,
} from "./tokens.js";
import type { RefreshFn } from "./types.js";

/** The shortest remaining lifetime worth installing or adopting a token for. */
const MIN_TOKEN_LIFETIME_MS = 5_000;

export type ObtainedTokens<U> = {
	tokens: SessionTokens;
	/** The replacement user, or `undefined` to keep the current one. */
	user: U | undefined;
	/** Whether the tokens came from another tab's save, not the callback. */
	adopted: boolean;
};

/**
 * Gets tokens to replace `current`'s: another tab's newer saved tokens while
 * they stay usable, otherwise the refresh callback's. Resolves `null` when the
 * backend rejected the refresh token.
 */
export async function obtainTokens<U>(input: {
	current: SessionTokens & { user: U };
	/** What storage holds for this session; `undefined` when unreadable. */
	stored: StoredSession | undefined;
	refresh: RefreshFn<unknown>;
	users: UserResolver<U>;
	/** An access token the backend refused, which must not be adopted. */
	rejectedToken: string | undefined;
	signal: AbortSignal;
}): Promise<ObtainedTokens<U> | null> {
	const { current, stored, refresh, users, rejectedToken, signal } = input;
	const savedUser = async (saved: StoredSession) =>
		users.unchanged(saved, current) ? current.user : users.restore(saved);
	if (
		stored &&
		stored.accessToken !== current.accessToken &&
		stored.accessToken !== rejectedToken &&
		(stored.expiresAt === undefined ||
			stored.expiresAt >= Date.now() + MIN_TOKEN_LIFETIME_MS)
	) {
		const saved = withLastIdToken(stored, current);
		return {
			tokens: tokensOf(saved),
			user: await savedUser(saved),
			adopted: true,
		};
	}
	// Another tab may have rotated the refresh token since this one read it.
	const refreshToken = stored?.refreshToken ?? current.refreshToken!;
	const value = await refresh({ refreshToken, signal });
	if (value === null) return null;
	const received = receiveTokens(value);
	// OpenID Connect lets a refresh leave out the ID token: keep the last one.
	const tokens = {
		...received,
		refreshToken: received.refreshToken ?? refreshToken,
		idToken: received.idToken ?? stored?.idToken ?? current.idToken,
	};
	if (
		tokens.expiresAt !== undefined &&
		tokens.expiresAt < Date.now() + MIN_TOKEN_LIFETIME_MS
	) {
		throw new AuthError(
			"INVALID_SESSION",
			"Refreshed access token must last at least five seconds",
		);
	}
	let user: U | undefined;
	// A user read from the token always follows the new token.
	if (!users.saved)
		// An unchanged ID token keeps its user without being read again.
		user = users.unchanged(tokens, current)
			? current.user
			: await users.receive(tokens, undefined);
	else if (isRecord(value) && value.user !== undefined)
		user = await users.receive(tokens, value.user);
	// Keep a profile update another tab saved.
	else if (stored) user = await savedUser(stored);
	return { tokens, user, adopted: false };
}
