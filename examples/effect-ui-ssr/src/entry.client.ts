import { Auth } from "@monarcode/session-kit/effect";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import { HtmlHydrate } from "effect/ui/html";

import { ApiClientLive } from "./api";
import { App } from "./app";
import { createAppAuth } from "./auth";

// The browser entry: adopts the page the server rendered, its todos
// included, so nothing is fetched again.
const state = JSON.parse(document.getElementById("state")?.textContent ?? "{}");

const Main = Layer.unwrap(
	Effect.map(HtmlHydrate.decodeProps(App, state), (props) => {
		// The client starts from the session the page was rendered with, as
		// the owner does, so the two agree from the first frame.
		const auth = createAppAuth(props.session);
		return HtmlHydrate.hydrate(
			App,
			props,
			document.getElementById("app")!,
			state,
		).pipe(
			Layer.provide(
				ApiClientLive.pipe(Layer.provideMerge(Auth.layer(auth))),
			),
		);
	}),
);

Layer.launch(Main.pipe(Layer.provide(FetchHttpClient.layer))).pipe(
	Effect.runFork,
);
