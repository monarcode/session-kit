import { defineConfig } from "vite";

export default defineConfig({
	// session-kit is a workspace link: keep one copy of Effect.
	resolve: { dedupe: ["effect", "@monarcode/effetch"] },
});
