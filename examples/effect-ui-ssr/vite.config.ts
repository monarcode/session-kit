import { plugin as effectUi } from "effect/ui/html/HtmlServerVite";
import { defineConfig } from "vite";

export default defineConfig({
	// Renders each page on the server in `vite dev`, from the server entry.
	plugins: [effectUi({ entry: "/src/entry.server.ts" })],
	// session-kit is a workspace link: keep one copy of Effect.
	resolve: { dedupe: ["effect", "@monarcode/effetch"] },
});
