import { Auth } from "@monarcode/session-kit/effect";
import type { SharedAuthState } from "@monarcode/session-kit/effect-ui";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { Command, Component, Query, UiSchema, Validation } from "effect/ui";
import { Html } from "effect/ui/html";

import { ApiClient } from "./api";
import { errorMessage, TodosFailed } from "./errors";
import { AppAuth } from "./owner";
import { SignIn } from "./sign-in";

// ── The header: who is signed in, and sign-out.

/** Signs out. A failure keeps the session, so the header stays as it is. */
class SignOut extends Command.Service<SignOut>()("SignOut", {}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const services = yield* Effect.context<Auth>();
			return () =>
				Auth.signOut.pipe(Effect.ignore, Effect.provideContext(services));
		}),
	);
}

const HeaderMessage = UiSchema.TaggedEnum({ ClickedSignOut: {} });

export const Header = Html.component({
	name: "Header",
	model: Schema.Null,
	message: HeaderMessage,
	reads: { auth: AppAuth },
})
	.make({
		init: () => null,
		update: { ClickedSignOut: ($) => $.run(SignOut.make()) },
		view: (h) => {
			const auth = h.reads.auth;
			switch (auth.status) {
				case "initializing":
					return h.header(h.p("Checking your session…"));
				case "unavailable":
					return h.header(
						h.p
							.attr("role", "alert")
							.children(
								"Couldn't check your session. Reload to try again, or sign in.",
							),
					);
				case "unauthenticated":
					return h.header(h.p("Signed out"));
				case "authenticated":
				case "refreshing":
				case "locked":
					return h.header(
						h.p(
							`Signed in as ${auth.user.firstName} ${auth.user.lastName} `,
							h.button
								.attr("type", "button")
								.disabled(h.isRunning(SignOut))
								.on("click", HeaderMessage.ClickedSignOut())
								.children("Sign out"),
						),
					);
			}
		},
	})
	.pipe(Component.provide(SignOut.layer));

// ── The sign-in form, prefilled with DummyJSON's documented test user.

const Secret = Schema.Redacted(Schema.String);

const SignInValidation = Validation.make({
	username: { required: "Enter your username" },
	password: { value: Secret, required: "Enter your password" },
});

const SignInFormMessage = UiSchema.TaggedEnum({
	ChangedUsername: { value: Schema.String },
	// `Redacted`, so the message log shows `<redacted>`, not the password.
	ChangedPassword: { value: Secret },
	SubmittedForm: {},
	SucceededSignIn: {},
	FailedSignIn: { message: Schema.String },
});

/**
 * Signs in with `SignIn`. It doesn't navigate: the owner follows the
 * client, so the page shows the todos once the session is saved. The
 * password is `Redacted`, which also keeps this form out of the page's
 * state and the browser's history.
 */
export const SignInForm = Html.component({
	name: "SignInForm",
	model: Schema.Struct({
		form: SignInValidation.State,
		error: Schema.NullOr(Schema.String),
	}),
	message: SignInFormMessage,
})
	.make({
		init: () => ({
			form: SignInValidation.init({
				username: "emilys",
				password: Redacted.make("emilyspass"),
			}),
			error: null,
		}),
		update: {
			ChangedUsername: ($, { value }) =>
				$.evolve({ form: SignInValidation.change("username", value) }),
			ChangedPassword: ($, { value }) =>
				$.evolve({ form: SignInValidation.change("password", value) }),
			SubmittedForm: ($) => {
				const form = SignInValidation.submit($.model.form);
				return Option.match(SignInValidation.validate(form).value, {
					onNone: () => $.set({ form, error: null }),
					onSome: ({ username, password }) =>
						$.set({ form, error: null }).run(
							SignIn.make({ username, password }).pipe(
								Command.match({
									onSuccess: () => SignInFormMessage.SucceededSignIn(),
									onFailure: ({ message }) =>
										SignInFormMessage.FailedSignIn({ message }),
								}),
							),
						),
				});
			},
			SucceededSignIn: ($) => $.model,
			FailedSignIn: ($, { message }) => $.evolve({ error: message }),
		},
		view: (h, model) => {
			const { fields } = SignInValidation.validate(model.form);
			const signingIn = h.isRunning(SignIn);
			const problem = (field: (typeof fields)[keyof typeof fields]) =>
				field._tag === "Invalid"
					? h.p.attr("role", "alert").children(field.errors[0])
					: null;
			return h.form
				.attr("novalidate", "")
				.on("submit", SignInFormMessage.SubmittedForm())
				.children(
					h.h2("Sign in"),
					h.label(
						"Username ",
						h.input
							.attrs({ autocomplete: "username" })
							.value(fields.username.value)
							.on("input", ({ value }) =>
								SignInFormMessage.ChangedUsername({ value }),
							),
					),
					problem(fields.username),
					h.label(
						"Password ",
						h.input
							.attrs({
								type: "password",
								autocomplete: "current-password",
							})
							.value(Redacted.value(fields.password.value))
							.on("input", ({ value }) =>
								SignInFormMessage.ChangedPassword({
									value: Redacted.make(value),
								}),
							),
					),
					problem(fields.password),
					model.error === null
						? null
						: h.p.attr("role", "alert").children(model.error),
					h.button
						.attr("type", "submit")
						.disabled(signingIn)
						.children(signingIn ? "Signing in…" : "Sign in"),
				);
		},
	})
	.pipe(Component.provide(SignIn.layer));

// ── The signed-in user's todos, from an endpoint that needs the token.

/**
 * Whether the page asks to sign in: signed out, or the session couldn't be
 * checked, when signing in again is the way back.
 */
const signedOut = (status: SharedAuthState<unknown>["status"]) =>
	status === "unauthenticated" || status === "unavailable";

const Todo = Schema.Struct({
	id: Schema.Finite,
	todo: Schema.String,
	completed: Schema.Boolean,
});

/** One user's todos. `sessionBearer` sends the access token. */
export class UserTodos extends Query.Service<UserTodos>()("UserTodos", {
	args: { userId: Schema.Finite },
	success: Schema.Array(Todo),
	error: TodosFailed,
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* ApiClient;
			return ({ userId }) =>
				client
					.get(`/auth/todos/user/${userId}`, {
						output: Schema.Struct({ todos: Schema.Array(Todo) }),
					})
					.pipe(
						Effect.map(({ todos }) => todos),
						Effect.mapError(
							(error) =>
								new TodosFailed({ message: errorMessage(error) }),
						),
					);
		}),
	);
}

export const Todos = Html.component({
	name: "Todos",
	model: Schema.Null,
	message: Schema.Never,
	reads: { auth: AppAuth },
	queries: {
		todos: {
			query: UserTodos,
			// The user is in the args, so each account has its own entry.
			// Signed out, `undefined` turns the query off.
			args: ({ reads }) =>
				reads.auth.user === null
					? undefined
					: { userId: reads.auth.user.id },
			// Another account's todos never show while these load.
			dropPrevious: true,
		},
	},
})
	.make({
		init: () => null,
		update: ($) => $.model,
		view: (h) =>
			h.section(
				h.h2("Your todos"),
				// A query that's off is `Initial`, as one that's loading is, so
				// the auth state comes first.
				signedOut(h.reads.auth.status)
					? h.p("Sign in to see your todos.")
					: AsyncResult.matchWithError(h.queries.todos, {
							onInitial: () => h.p("Loading…"),
							onError: ({ message }) =>
								h.p.attr("role", "alert").children(message),
							onDefect: () =>
								h.p
									.attr("role", "alert")
									.children("Something went wrong."),
							onSuccess: ({ value }) =>
								h.ul(
									value.map((todo) =>
										h.li
											.key(String(todo.id))
											.children(
												`${todo.completed ? "✓" : "○"} ${todo.todo}`,
											),
									),
								),
						}),
			),
	})
	.pipe(Component.provide(UserTodos.layer));

// ── The page.

/** The header, the sign-in form while signed out, and the todos. */
export const Page = Html.component({
	name: "Page",
	model: Schema.Null,
	message: Schema.Never,
	reads: { auth: AppAuth },
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) =>
		h.div(
			Header(h, {}),
			h.main(
				signedOut(h.reads.auth.status) ? SignInForm(h, {}) : null,
				Todos(h, {}),
			),
		),
});
