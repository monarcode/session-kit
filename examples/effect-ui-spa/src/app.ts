import * as Schema from "effect/Schema";
import { Html } from "effect/ui/html";

import { AppAuth } from "./owner";
import { Page } from "./ui";

/**
 * The root. It places the owner of the auth state, starting from the
 * client's state, which `main.ts` reads once the client has restored.
 */
export const App = Html.component({
	name: "App",
	props: Schema.Struct({ auth: AppAuth.State }),
	model: Schema.Null,
	message: Schema.Never,
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) =>
		AppAuth(h, {
			props: { initial: h.props.auth },
			view: () => Page(h, {}),
		}),
});
