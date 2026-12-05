// `./effect-ui` as an app types it, with its client registered. A program of
// its own, since it needs effect 4.2: `scripts/check-effect-ui-types.mjs`
// compiles it, and skips it before then.
import * as Schema from "effect/Schema";
import { Html } from "effect/ui/html";
import { z } from "zod";

import {
	createAuthOwner,
	type AuthOwner,
	type AuthOwnerProps,
	type SharedAuthState,
} from "../dist/effect-ui/index.js";
import {
	createAuth,
	webStorage,
	type AuthState,
	type Session,
} from "../dist/index.js";
import type { RequestJar } from "../dist/server/index.js";

const User = Schema.toStandardSchemaV1(
	Schema.Struct({ id: Schema.String, name: Schema.String }),
);
type User = typeof User.Type;

// One Schema for the client and the owner.
const auth = createAuth({
	name: "effect-ui-types",
	user: User,
	storage: webStorage(),
});

declare module "../dist/index.js" {
	interface Register {
		auth: typeof auth;
	}
}

const AppAuth: AuthOwner<User> = createAuthOwner({ user: User });

// @ts-expect-error The Schema must describe the registered client's user.
createAuthOwner({ user: Schema.Struct({ id: Schema.Number }) });
// The registered user, through another Schema of the same shape, is fine.
createAuthOwner({
	user: Schema.Struct({ id: Schema.String, name: Schema.String }),
});

// Readers narrow `user` by `status`.
export const Greeting = Html.component({
	name: "Greeting",
	model: Schema.Null,
	message: Schema.Never,
	reads: { auth: AppAuth },
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) => {
		const shared: SharedAuthState<User> = h.reads.auth;
		if (shared.status === "authenticated") return h.p(shared.user.name);
		// @ts-expect-error Signed out, there's no user.
		void shared.user.name;
		return h.p("Signed out");
	},
});

// `initial` takes a session, null, a client's state, or nothing.
declare const session: Session<User>;
declare const state: AuthState<User>;
const props: Array<AuthOwnerProps<User>> = [
	{ initial: session },
	{ initial: null },
	{ initial: state },
	{},
];
const missing = { user: { id: "1", name: "A" } };
// @ts-expect-error Not a session or a state.
const wrong: AuthOwnerProps<User> = { initial: missing };

// The statics type a root's props.
export const App = Html.component({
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
			view: () => Greeting(h, {}),
		}),
});
const stateSchema: Schema.Codec<SharedAuthState<User>, unknown> = AppAuth.State;

// `requestJar`'s `respond` takes a function that builds the response.
declare const jar: RequestJar;
const answered: Promise<Response> = jar.respond(async () => new Response("ok"));
// @ts-expect-error A response, not a function that builds one.
jar.respond(new Response("ok"));

void [props, wrong, stateSchema, answered, z];
