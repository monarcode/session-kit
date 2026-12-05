import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Component, Subscription, UiSchema } from "effect/ui";

import { AuthError } from "../core/errors.js";
import type { UserOf } from "../core/infer.js";
import type { RegisteredAuth } from "../core/register.js";
import type { AuthState, Session } from "../core/types.js";
import { Auth } from "../effect/auth.js";

/**
 * The auth state an {@link AuthOwner} shares with the components that read
 * it: who is signed in, and where the session stands. It's `AuthState`
 * without `error` and `version`, so it can travel in a server-rendered page.
 *
 * Check `status` to narrow `user`, as on `AuthState`: it's set while
 * `authenticated`, `refreshing` or `locked`, and `null` otherwise.
 *
 * @example
 * ```ts
 * import type { SharedAuthState } from "@monarcode/session-kit/effect-ui";
 *
 * type User = { id: string; name: string };
 *
 * export const greeting = (auth: SharedAuthState<User>) =>
 * 	auth.status === "authenticated" ? `Hello, ${auth.user.name}` : "Hello";
 * ```
 *
 * @since 0.1.1
 */
export type SharedAuthState<U> =
	| {
			readonly status: "authenticated" | "refreshing" | "locked";
			readonly user: U;
			readonly sessionId: string;
	  }
	| {
			readonly status: "initializing" | "unauthenticated";
			readonly user: null;
			readonly sessionId: null;
	  }
	| {
			readonly status: "unavailable";
			readonly user: null;
			readonly sessionId: string | null;
	  };

/**
 * The props of an {@link AuthOwner}.
 *
 * @example
 * ```ts
 * import type { AuthOwnerProps } from "@monarcode/session-kit/effect-ui";
 *
 * type User = { id: string; name: string };
 *
 * // The server rendered the page for this session.
 * export const props: AuthOwnerProps<User> = {
 * 	initial: { sessionId: "4f1c…", user: { id: "1", name: "Ada" } },
 * };
 * ```
 *
 * @since 0.1.1
 */
export type AuthOwnerProps<U> = {
	/**
	 * The auth state to start from, until the client's own reaches the owner
	 * in the browser. Pass what you have:
	 *
	 * - On the server, the request's session, or `null` when signed out.
	 * - On a plain mount in the browser, the client's state,
	 *   `auth.state.get()`. Mount the client first, so it has restored.
	 * - Nothing, when the server can't know, such as when the tokens are kept
	 *   in the browser. The owner starts `initializing`.
	 */
	initial?: SharedAuthState<U> | Session<U> | null | undefined;
};

/**
 * The options of {@link createAuthOwner}.
 *
 * @example
 * ```ts
 * import * as Schema from "effect/Schema";
 * import type { AuthOwnerOptions } from "@monarcode/session-kit/effect-ui";
 *
 * const User = Schema.Struct({ id: Schema.String, name: Schema.String });
 *
 * export const options: AuthOwnerOptions<typeof User> = { user: User };
 * ```
 *
 * @since 0.1.1
 */
export type AuthOwnerOptions<S> = {
	/**
	 * The Effect Schema of your user. It types `user` for the components that
	 * read the owner, and encodes it into a server-rendered page. Pass the
	 * same Schema your client validates, through `Schema.toStandardSchemaV1`.
	 */
	user: S;
};

/**
 * The owner of the auth state in an Effect UI app, from
 * {@link createAuthOwner}. It's a headless component: place it once, near
 * the root, and components below it read its {@link SharedAuthState} through
 * `reads`.
 *
 * Keep it on the page for as long as the page is open. Each time it mounts,
 * it starts from `initial` until your client's state reaches it.
 *
 * @example
 * ```ts
 * import * as Schema from "effect/Schema";
 * import { Html } from "effect/ui/html";
 * import { createAuthOwner } from "@monarcode/session-kit/effect-ui";
 *
 * const User = Schema.Struct({ id: Schema.String, name: Schema.String });
 * const AppAuth = createAuthOwner({ user: User });
 *
 * // The root places the owner, and starts it from the server's session.
 * export const App = Html.component({
 * 	name: "App",
 * 	props: Schema.Struct({ session: Schema.NullOr(AppAuth.Session) }),
 * 	model: Schema.Null,
 * 	message: Schema.Never,
 * }).make({
 * 	init: () => null,
 * 	update: ($) => $.model,
 * 	view: (h) =>
 * 		AppAuth(h, {
 * 			props: { initial: h.props.session },
 * 			view: () => h.main("…"),
 * 		}),
 * });
 * ```
 *
 * @since 0.1.1
 */
export interface AuthOwner<U> extends Component.Headless<
	AuthOwnerProps<U>,
	never,
	{},
	Auth,
	never,
	Component.Shared<"SessionKitAuth">,
	SharedAuthState<U>,
	never,
	never,
	SharedAuthState<U>,
	unknown,
	{}
> {
	/**
	 * The Schema of a signed-in session, `{ sessionId, user }`: for a root's
	 * props that carry the server's session to the browser.
	 */
	readonly Session: Schema.Codec<Session<U>, unknown>;
	/**
	 * The Schema of a {@link SharedAuthState}: for a root's props that carry
	 * the client's state on a plain mount.
	 */
	readonly State: Schema.Codec<SharedAuthState<U>, unknown>;
}

/**
 * The type error {@link createAuthOwner} gives when its user Schema doesn't
 * describe the registered client's user.
 */
type UserMismatch = {
	readonly "~error": "The user Schema must describe the user of the client registered in Register";
};

/**
 * `unknown` when `S` describes the registered client's user, or when no client
 * is registered.
 */
type MatchesRegisteredUser<S extends Schema.Codec<any, any>> =
	unknown extends UserOf<RegisteredAuth>
		? unknown
		: [Schema.Schema.Type<S>] extends [UserOf<RegisteredAuth>]
			? [UserOf<RegisteredAuth>] extends [Schema.Schema.Type<S>]
				? unknown
				: UserMismatch
			: UserMismatch;

/** What only a browser client has. A request's session can't be mounted. */
type Mountable = { mount?: (() => () => void) | undefined };

const SIGNED_IN = ["authenticated", "refreshing", "locked"] as const;

/**
 * Creates the owner of the auth state for an Effect UI app: a headless
 * component that shares who is signed in with the components below it.
 *
 * Components name it in `reads`, and get a {@link SharedAuthState}. In the
 * browser the owner follows your client, so they re-render when someone
 * signs in or out, or the session changes. It also mounts the client while
 * it's on the page, as `AuthProvider` does in React.
 *
 * Throws `INVALID_OPTIONS` when `user` isn't an Effect Schema. Once a client
 * is registered in `Register`, a Schema for another user is a type error.
 *
 * On the server, it renders with the state you pass as `initial`, such as
 * the request's session ({@link AuthOwnerProps}). The page carries that
 * state, never tokens. Provide `Auth` from `@monarcode/session-kit/effect`
 * on both sides, with your client in the browser and the request's session
 * on the server.
 *
 * @example
 * ```ts
 * import * as Schema from "effect/Schema";
 * import { Html } from "effect/ui/html";
 * import { createAuthOwner } from "@monarcode/session-kit/effect-ui";
 *
 * const User = Schema.Struct({ id: Schema.String, name: Schema.String });
 * export const AppAuth = createAuthOwner({ user: User });
 *
 * export const Greeting = Html.component({
 * 	name: "Greeting",
 * 	model: Schema.Null,
 * 	message: Schema.Never,
 * 	reads: { auth: AppAuth },
 * }).make({
 * 	init: () => null,
 * 	update: ($) => $.model,
 * 	view: (h) =>
 * 		h.reads.auth.status === "authenticated"
 * 			? h.p(`Signed in as ${h.reads.auth.user.name}`)
 * 			: h.p("Signed out"),
 * });
 * ```
 *
 * @since 0.1.1
 */
export function createAuthOwner<S extends Schema.Codec<any, any>>(
	options: AuthOwnerOptions<S> & MatchesRegisteredUser<S>,
): AuthOwner<Schema.Schema.Type<S>> {
	if (!Schema.isSchema(options?.user))
		throw new AuthError(
			"INVALID_OPTIONS",
			"createAuthOwner needs an Effect Schema as user, such as Schema.Struct({ … })",
		);
	type U = Schema.Schema.Type<S>;
	const user = options.user as unknown as Schema.Codec<U, unknown>;
	const SessionSchema = Schema.Struct({ sessionId: Schema.String, user });
	const State = Schema.Union([
		Schema.Struct({
			status: Schema.Literals(SIGNED_IN),
			user,
			sessionId: Schema.String,
		}),
		Schema.Struct({
			status: Schema.Literals(["initializing", "unauthenticated"]),
			user: Schema.Null,
			sessionId: Schema.Null,
		}),
		Schema.Struct({
			status: Schema.Literal("unavailable"),
			user: Schema.Null,
			sessionId: Schema.NullOr(Schema.String),
		}),
	]) as unknown as Schema.Codec<SharedAuthState<U>, unknown>;
	const Message = UiSchema.TaggedEnum({ Changed: { state: State } });

	// Only these three: the page's state is public, and `error` holds causes.
	const shared = (
		state: SharedAuthState<U> | AuthState<U>,
	): SharedAuthState<U> =>
		({
			status: state.status,
			user: state.user,
			sessionId: state.sessionId,
		}) as SharedAuthState<U>;

	// Mounted first, so a client restoring from synchronous storage sends its
	// restored state as the first message. The stream's scope unmounts it.
	const following = Stream.unwrap(
		Effect.gen(function* () {
			const client = (yield* Auth.useSync((auth) => auth)) as Mountable;
			yield* Effect.acquireRelease(
				Effect.sync(() => client.mount?.()),
				(unmount) => Effect.sync(() => unmount?.()),
			);
			return Auth.changes.pipe(
				Stream.map((state) =>
					Message.Changed({ state: shared(state as AuthState<U>) }),
				),
			);
		}),
	);

	const owner = Component.define({
		// Keys the owner's entry in a server-rendered page's state.
		name: "SessionKitAuth",
		props: Schema.Struct({
			initial: Schema.optional(
				Schema.Union([State, SessionSchema, Schema.Null]),
			),
		}),
		model: State,
		message: Message,
		shares: { value: ({ model }) => model },
		// Back and forward never bring back an old auth state.
		restore: false,
	}).make({
		init: ($): SharedAuthState<U> => {
			const initial = $.props.initial as
				| SharedAuthState<U>
				| Session<U>
				| null
				| undefined;
			if (initial === undefined)
				return { status: "initializing", user: null, sessionId: null };
			if (initial === null)
				return { status: "unauthenticated", user: null, sessionId: null };
			if ("status" in initial) return shared(initial);
			return {
				status: "authenticated",
				user: initial.user,
				sessionId: initial.sessionId,
			};
		},
		update: (_, message) => message.state,
		subscriptions: () => [Subscription.make("session-kit/auth", following)],
	});
	// Schema's views of a generic `S` don't reduce to `U`; the shapes match.
	return Object.assign(owner, {
		Session: SessionSchema as unknown as Schema.Codec<Session<U>, unknown>,
		State,
	}) as unknown as AuthOwner<U>;
}
