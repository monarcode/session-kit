import { Auth } from "@monarcode/session-kit/effect";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { Command } from "effect/ui";

import { SignInFailed } from "./errors";

/**
 * Signs in on the server, through the client's `signIn` option: the server
 * asks DummyJSON and keeps the tokens in its cookie. The sign-in form
 * issues it.
 */
export class SignIn extends Command.Service<SignIn>()("SignIn", {
	args: { username: Schema.String, password: Schema.Redacted(Schema.String) },
	success: Schema.Void,
	error: SignInFailed,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const services = yield* Effect.context<Auth>();
			return ({ username, password }) =>
				Auth.signIn({ username, password: Redacted.value(password) }).pipe(
					Effect.mapError(
						(failure) =>
							new SignInFailed({
								// `Auth.signIn` keeps what `signIn` threw, such as
								// DummyJSON's "Invalid credentials", as its failure's
								// cause.
								message:
									failure.cause.cause instanceof Error
										? failure.cause.cause.message
										: failure.message,
							}),
					),
					Effect.provideContext(services),
				);
		}),
	);
}
