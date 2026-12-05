import type { Fetch } from "@monarcode/effetch";
import type { AuthFailure } from "@monarcode/session-kit/effect";
import * as Match from "effect/Match";
import * as Schema from "effect/Schema";

import type { ApiError } from "./backend";

// Effect UI carries a failure as data, so each is a Schema with a message.

/** A sign-in that failed, such as with a wrong password. */
export class SignInFailed extends Schema.TaggedError<SignInFailed>()(
	"SignInFailed",
	{ message: Schema.String },
) {}

/** The todos didn't load. */
export class TodosFailed extends Schema.TaggedError<TodosFailed>()(
	"TodosFailed",
	{ message: Schema.String },
) {}

type ApiCallError =
	| Fetch.HttpError.With<ApiError>
	| Fetch.NetworkError
	| Fetch.DecodeError
	| AuthFailure;

/** The message to show for a failed API call, preferring DummyJSON's own. */
export const errorMessage = (error: ApiCallError) =>
	Match.valueTags(error, {
		HttpError: (error) => error.body?.message ?? `HTTP ${error.status}`,
		NetworkError: () => "Check your network connection",
		DecodeError: () => "Unexpected response from the server",
		// The session's failure, not the request's: `REFRESH_FAILED`, for one,
		// when an expired token couldn't be replaced.
		AuthFailure: (error) => error.message,
	});
