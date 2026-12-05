import * as Schema from "effect/Schema";
import { Html } from "effect/ui/html";

import { AppAuth } from "./owner";
import { Page } from "./ui";

/**
 * The root. It places the owner of the auth state, starting from the
 * session the server rendered the page with: the request's on the server,
 * and the same one, read back from the page, in the browser.
 */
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
			view: () => Page(h, {}),
		}),
});
