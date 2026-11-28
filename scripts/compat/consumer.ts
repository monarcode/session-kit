// The package as an app installs it, with no peers: a client signs in and
// out, `authFetch` sends its token, and the server seals the session in a
// cookie and reads it back. `scripts/compat.sh` typechecks it with a
// TypeScript version, and runs it with the Node.js on PATH.
import {
	createAuth,
	memoryStorage,
	type Session,
} from "@monarcode/session-kit";
import { createAuthFetch } from "@monarcode/session-kit/http";
import {
	type CookieJar,
	createServerAuth,
} from "@monarcode/session-kit/server";
import type { StandardSchemaV1 } from "@standard-schema/spec";

type User = { id: string };

// A hand-written Standard Schema, so no schema library is installed.
const user: StandardSchemaV1<unknown, User> = {
	"~standard": {
		version: 1,
		vendor: "compat",
		validate: (value) =>
			typeof value === "object" &&
			value !== null &&
			typeof (value as { id?: unknown }).id === "string"
				? { value: { id: (value as User).id } }
				: { issues: [{ message: "Expected a user with an id" }] },
	},
};

function check(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

const auth = createAuth({ name: "compat", user, storage: memoryStorage() });
const unmount = auth.mount();
await auth.signIn({
	accessToken: "access",
	expiresIn: 3600,
	user: { id: "1" },
});
const session: Session<User> | null = await auth.getSession();
check(session?.user.id === "1", "signIn didn't save the user");

let sent: string | null = null;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
	sent = new Request(input, init).headers.get("Authorization");
	return new Response("{}");
}) as typeof fetch;
const authFetch = createAuthFetch(auth, { baseUrl: "https://api.example.com" });
const response = await authFetch("/me");
check(
	response.ok && sent === "Bearer access",
	"authFetch didn't send the token",
);

await auth.signOut();
check((await auth.getSession()) === null, "signOut didn't clear the session");
unmount();

const cookies = new Map<string, string>();
const jar: CookieJar = {
	get: (name) => cookies.get(name),
	set: (name, value) => void cookies.set(name, value),
	delete: (name) => void cookies.delete(name),
	writable: true,
};
const serverAuth = createServerAuth({
	name: "compat",
	user,
	secret: "a compat secret of at least 32 characters",
});
await serverAuth.signIn(jar, {
	accessToken: "access",
	expiresIn: 3600,
	user: { id: "2" },
});
const restored = await serverAuth.getSession(jar);
check(restored?.user.id === "2", "the server couldn't read its cookie back");

console.log("✓ Signed in and out, sent a token, and sealed a server session");
