// jsdom's window as this process's globals, for Effect UI's `ssr`, which
// hydrates into a document. Imported before Effect UI, so it finds them.
import { JSDOM } from "jsdom";

const { window } = new JSDOM("<!doctype html><html><body></body></html>", {
	url: "https://app.test/",
});
for (const name of Object.getOwnPropertyNames(window)) {
	if (name in globalThis) continue;
	try {
		Object.defineProperty(globalThis, name, {
			configurable: true,
			writable: true,
			value: (window as unknown as Record<string, unknown>)[name],
		});
	} catch {
		// Some of jsdom's properties can't be read off the window. None of
		// them are needed.
	}
}
