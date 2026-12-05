import { Auth } from "@monarcode/session-kit/effect";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { Command } from "effect/ui";

import type { ApiClient } from "./api";
import { errorMessage, SignInFailed } from "./errors";
import { login } from "./login";

/**
 * Signs in: DummyJSON checks the password, and the client saves the tokens
 * it returns in web storage. The sign-in form issues it.
 */
export class SignIn extends Command.Service<SignIn>()("SignIn", {
	args: { username: Schema.String, password: Schema.Redacted(Schema.String) },
	success: Schema.Void,
	error: SignInFailed,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const services = yield* Effect.context<ApiClient | Auth>();
			return ({ username, password }) =>
				login(username, Redacted.value(password)).pipe(
					// The tokens carry the user, so they are all the client needs.
					Effect.flatMap((tokens) => Auth.signIn(tokens)),
					Effect.mapError(
						(error) => new SignInFailed({ message: errorMessage(error) }),
					),
					Effect.provideContext(services),
				);
		}),
	);
}
