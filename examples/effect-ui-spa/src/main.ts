import { Auth } from "@monarcode/session-kit/effect";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import { BrowserHost } from "effect/ui/html";

import { ApiClientLive } from "./api";
import { App } from "./app";
import { auth } from "./auth";

// Mounting restores the saved session at once from web storage, so the
// first frame already shows who is signed in. The owner keeps it mounted.
auth.mount();

BrowserHost.mount(
	App,
	{ auth: auth.state.get() },
	document.getElementById("app")!,
).pipe(
	// The session as the `Auth` service, and the API client that reads its
	// access token, made once for the page.
	Layer.provide(ApiClientLive.pipe(Layer.provideMerge(Auth.layer(auth)))),
	Layer.provide(FetchHttpClient.layer),
	Layer.launch,
	Effect.runFork,
);
