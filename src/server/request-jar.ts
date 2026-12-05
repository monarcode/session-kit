import {
	refreshesSettled,
	type CookieJar,
	type CookieOptions,
} from "./cookies.js";

/**
 * A request's cookie jar, and the function that answers the request with
 * the cookies set on it. {@link requestJar} gives you one.
 *
 * @example
 * ```ts
 * import type { RequestJar } from "@monarcode/session-kit/server";
 *
 * // Answers with a redirect, and whatever cookies the jar has collected.
 * export const redirectHome = ({ respond }: RequestJar) =>
 * 	respond(async () => Response.redirect("https://example.com/", 303));
 * ```
 *
 * @since 0.1.1
 */
export type RequestJar = {
	/**
	 * Reads the request's `Cookie` header and records `Set-Cookie` lines, the
	 * last write to each name winning. Read-only once the response is out.
	 */
	readonly jar: CookieJar;
	/**
	 * Runs `render`, waits for refreshes under way on the jar so their tokens
	 * are saved, then makes the jar read-only and returns the response with
	 * its cookies. A response whose headers can't change, such as
	 * `Response.redirect()`'s, is copied.
	 *
	 * If `render` throws, `respond` rejects with its error, and the cookies
	 * set so far are lost, a refreshed session's among them. Catch errors
	 * inside `render`, and return your error page from it.
	 */
	respond: (render: () => Promise<Response>) => Promise<Response>;
};

const SAME_SITE = { lax: "Lax", strict: "Strict", none: "None" } as const;

function setCookieLine(
	name: string,
	value: string,
	options: CookieOptions,
): string {
	return [
		`${name}=${value}`,
		`Path=${options.path}`,
		...(options.domain === undefined ? [] : [`Domain=${options.domain}`]),
		...(options.maxAge === undefined
			? ["Max-Age=0", "Expires=Thu, 01 Jan 1970 00:00:00 GMT"]
			: [`Max-Age=${options.maxAge}`]),
		`SameSite=${SAME_SITE[options.sameSite]}`,
		...(options.secure ? ["Secure"] : []),
		"HttpOnly",
	].join("; ");
}

/**
 * The `Cookie` header's values by name, the first of each as servers read them.
 */
function parseCookies(header: string | null): Map<string, string> {
	const cookies = new Map<string, string>();
	for (const pair of header?.split(";") ?? []) {
		const equals = pair.indexOf("=");
		if (equals === -1) continue;
		const name = pair.slice(0, equals).trim();
		if (name && !cookies.has(name))
			cookies.set(name, pair.slice(equals + 1).trim());
	}
	return cookies;
}

/**
 * `response` after `change` to its headers, or a copy when they can't
 * change, as on `Response.redirect()` or a `fetch` response.
 */
export function withHeaders(
	response: Response,
	change: (headers: Headers) => void,
): Response {
	try {
		change(response.headers);
		return response;
	} catch {
		const copy = new Response(response.body, response);
		change(copy.headers);
		return copy;
	}
}

/** `response` with `lines` as `Set-Cookie` headers. */
function withCookies(response: Response, lines: string[]): Response {
	return withHeaders(response, (headers) => {
		for (const line of lines) headers.append("Set-Cookie", line);
	});
}

/**
 * Creates the cookie jar for a server without an adapter: one that takes a
 * `Request` and returns a `Response`. Pass `jar` to your server auth's
 * methods, and build the response inside `respond`, which sets the session
 * cookie on it.
 *
 * Make a new jar for each request. Calls with one jar share what it read and
 * wrote, so a jar kept between requests would show one user's session to the
 * next.
 *
 * @example
 * ```ts
 * import {
 * 	requestJar,
 * 	type ServerAuth,
 * } from "@monarcode/session-kit/server";
 *
 * declare const serverAuth: ServerAuth<{ id: number }, { id: number }>;
 * declare function renderPage(user: { id: number } | null): Promise<Response>;
 *
 * export function handle(request: Request): Promise<Response> {
 * 	const { jar, respond } = requestJar(request);
 * 	return respond(async () => {
 * 		// While the response can still set the cookie.
 * 		await serverAuth.refreshIfDue(jar).catch(() => {});
 * 		const session = await serverAuth.getSession(jar);
 * 		// Caught here, so the error page still saves a refreshed session.
 * 		return renderPage(session?.user ?? null).catch(
 * 			() => new Response("Something went wrong", { status: 500 }),
 * 		);
 * 	});
 * }
 * ```
 *
 * @since 0.1.1
 */
export function requestJar(request: Request): RequestJar {
	let sent: Map<string, string> | undefined;
	const written = new Map<string, string>();
	let committed = false;
	const jar: CookieJar = {
		get writable() {
			return !committed;
		},
		// The request's cookies only, never those written since. `jarStorage`
		// keeps its own copy of what it writes.
		get: (name) =>
			(sent ??= parseCookies(request.headers.get("cookie"))).get(name),
		set(name, value, options) {
			if (!committed) written.set(name, setCookieLine(name, value, options));
		},
		delete(name, options) {
			if (!committed)
				written.set(
					name,
					setCookieLine(name, "", { ...options, maxAge: undefined }),
				);
		},
	};
	return {
		jar,
		async respond(render) {
			let response: Response;
			try {
				response = await render();
			} finally {
				// Even when `render` throws: no response will carry later writes,
				// so the jar turns read-only and calls that would write reject.
				await refreshesSettled(jar);
				committed = true;
			}
			return written.size === 0
				? response
				: withCookies(response, [...written.values()]);
		},
	};
}
