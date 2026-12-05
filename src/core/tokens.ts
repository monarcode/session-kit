import { AuthError } from "./errors.js";
import { isRecord } from "./json.js";
import type { Tokens } from "./types.js";

/** Session tokens with `expiresAt` measured on this browser's clock. */
export type SessionTokens = Omit<Tokens, "expiresIn">;

/** Copies only the token fields, dropping a stored session's other data. */
export function tokensOf(saved: SessionTokens): SessionTokens {
	return {
		accessToken: saved.accessToken,
		refreshToken: saved.refreshToken,
		expiresAt: saved.expiresAt,
		idToken: saved.idToken,
	};
}

/**
 * Decodes UTF-8, throwing on malformed input. Uses `TextDecoder` where the
 * runtime has one that supports `fatal`; older Hermes builds in React Native
 * have none, and some polyfills reject the option.
 */
function decodeUtf8(bytes: Uint8Array): string {
	let decoder: TextDecoder | undefined;
	try {
		decoder = new globalThis.TextDecoder("utf-8", { fatal: true });
	} catch {
		// No TextDecoder, or one without `fatal`: decode below instead.
	}
	if (decoder) return decoder.decode(bytes);
	// `decodeURIComponent` rejects malformed UTF-8 the same way.
	return decodeURIComponent(
		Array.from(
			bytes,
			(byte) => `%${byte.toString(16).padStart(2, "0")}`,
		).join(""),
	);
}

/**
 * A JWT's payload, decoded without verifying its signature, or `undefined`
 * when `token` is not a JWT with a JSON object payload in UTF-8.
 */
export function decodeJwtPayload(
	token: string,
): Record<string, unknown> | undefined {
	try {
		const parts = token.split(".");
		if (parts.length !== 3) return undefined;
		const encoded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
		const bytes = Uint8Array.from(
			atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")),
			(c) => c.charCodeAt(0),
		);
		const payload: unknown = JSON.parse(decodeUtf8(bytes));
		return isRecord(payload) ? payload : undefined;
	} catch {
		return undefined;
	}
}

function jwtClaims(token: string): {
	exp?: number | undefined;
	iat?: number | undefined;
} {
	const payload = decodeJwtPayload(token);
	if (!payload) return {};
	// A claim too large to turn into milliseconds counts as missing.
	const seconds = (value: unknown) =>
		typeof value === "number" && Number.isFinite(value * 1000)
			? value
			: undefined;
	return { exp: seconds(payload.exp), iat: seconds(payload.iat) };
}

function positive(value: unknown, message: string): number | undefined {
	if (
		value !== undefined &&
		(typeof value !== "number" || !Number.isFinite(value) || value <= 0)
	) {
		throw new AuthError("INVALID_SESSION", message);
	}
	return value;
}

/**
 * Checks the token fields, keeping an explicit `expiresAt` as is, as restoring
 * a saved session needs. Newly issued tokens go through `receiveTokens`.
 */
export function validateTokens(value: unknown): SessionTokens {
	if (
		!isRecord(value) ||
		typeof value.accessToken !== "string" ||
		!value.accessToken.trim()
	) {
		throw new AuthError(
			"INVALID_SESSION",
			"A nonempty access token is required",
		);
	}
	if (
		value.refreshToken !== undefined &&
		(typeof value.refreshToken !== "string" || !value.refreshToken.trim())
	) {
		throw new AuthError(
			"INVALID_SESSION",
			"Refresh token must be a nonempty string",
		);
	}
	// 0.1.0 ignored `idToken`, so a backend's `null` or blank one still means
	// there's none.
	if (
		value.idToken !== undefined &&
		value.idToken !== null &&
		typeof value.idToken !== "string"
	) {
		throw new AuthError("INVALID_SESSION", "ID token must be a string");
	}
	const idToken =
		typeof value.idToken === "string" && value.idToken.trim()
			? value.idToken
			: undefined;
	return {
		accessToken: value.accessToken,
		refreshToken: value.refreshToken,
		expiresAt: positive(
			value.expiresAt,
			"expiresAt must be positive Unix milliseconds",
		),
		idToken,
	};
}

/**
 * `saved` with `current`'s ID token when it has none. A refresh never drops
 * the ID token, so a save of the same session without one comes from an
 * older version, and the last one still holds.
 */
export function withLastIdToken<T extends SessionTokens>(
	saved: T,
	current: SessionTokens,
): T {
	return saved.idToken !== undefined || current.idToken === undefined
		? saved
		: { ...saved, idToken: current.idToken };
}

/**
 * Accepts newly issued tokens. Lifetimes are measured from receipt so a skewed
 * browser clock cannot expire them early: `expiresIn`, then JWT `exp - iat`.
 * Only explicit `expiresAt` and JWT `exp` without `iat` use absolute time.
 */
export function receiveTokens(value: unknown): SessionTokens {
	const tokens = validateTokens(value);
	const expiresIn = positive(
		isRecord(value) ? value.expiresIn : undefined,
		"expiresIn must be positive seconds",
	);
	if (expiresIn !== undefined && tokens.expiresAt !== undefined) {
		throw new AuthError(
			"INVALID_SESSION",
			"Provide expiresAt or expiresIn, not both",
		);
	}
	if (tokens.expiresAt !== undefined) return tokens;
	if (expiresIn !== undefined)
		return { ...tokens, expiresAt: Date.now() + expiresIn * 1000 };
	const { exp, iat } = jwtClaims(tokens.accessToken);
	if (exp === undefined) return tokens;
	return {
		...tokens,
		// The lifetime `exp - iat` ignores this device's clock; `exp` alone is
		// the fallback.
		expiresAt:
			iat !== undefined && exp > iat
				? Date.now() + (exp - iat) * 1000
				: exp * 1000,
	};
}
