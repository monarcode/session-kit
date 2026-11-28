import { rehypeCodeDefaultOptions } from "fumadocs-core/mdx-plugins";
import {
	findPath,
	flattenTree,
	getPageTreeRoots,
	visit,
	type Folder,
	type Item,
	type Node,
} from "fumadocs-core/page-tree";
import { llms, loader } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/lucide-icons";
import { applyMdxPreset } from "fumadocs-mdx/config";
import { defineDocs } from "fumadocs-mdx/macro";
import { transformerTwoslash } from "fumadocs-twoslash";
import { createGenerator, remarkAutoTypeTable } from "fumadocs-typescript";

import { onTwoslashError, rehypePageApps, twoslashOptions } from "./page-apps";
import {
	codeThemes,
	docsRoute,
	getPageMarkdownUrl,
	LATEST,
	latestLabel,
	SITE_URL,
	versionOfPath,
} from "./shared";

const SHELLS = new Set(["sh", "bash", "shell", "zsh"]);
// Tags a hover leaves out: the page around it is the example.
const PAGE_TAGS = new Set(["example", "since"]);

export const docs = defineDocs({
	dir: "content/docs",
	docs: {
		async: true,
		postprocess: { includeProcessedMarkdown: true },
		mdxOptions: applyMdxPreset({
			rehypeCodeOptions: {
				...rehypeCodeDefaultOptions,
				...codeThemes,
				transformers: [
					...(rehypeCodeDefaultOptions.transformers ?? []),
					// Type hovers on blocks marked `twoslash`, which every titled
					// example is (see `rehypePageApps`). A type error in an example
					// fails the build. No cache: it's keyed by the block, so it
					// would hide a change to the types.
					transformerTwoslash({ twoslashOptions, onTwoslashError }),
					// A hover shows a name's type and its docs' first paragraph,
					// which session-kit's docs keep standalone, with the tags that
					// say how to use it, such as `@default` and `@see`. The rest of
					// the docs, the export's own example and its version stay out:
					// the page is the example, and every hover ships in the page.
					// Runs before Twoslash renders its popups.
					{
						name: "hover-docs",
						tokens() {
							for (const node of this.meta.twoslash?.nodes ?? []) {
								if (node.type !== "hover") continue;
								if (node.docs)
									node.docs = node.docs.split(/\n\s*\n/)[0];
								if (node.tags)
									node.tags = node.tags.filter(
										([name]) => !PAGE_TAGS.has(name),
									);
							}
						},
					},
					// Marks each line of a shell block that starts a command, so
					// the docs' styles can give it a `$` prompt. Comments, blank
					// lines and continuations after a `\` get none.
					{
						name: "shell-prompt",
						line(node, line) {
							if (!SHELLS.has(this.options.lang)) return;
							const lines = this.source.split("\n");
							const text = lines[line - 1]?.trim() ?? "";
							const previous = lines[line - 2]?.trimEnd() ?? "";
							if (
								text &&
								!text.startsWith("#") &&
								!previous.endsWith("\\")
							)
								node.properties["data-command"] = "";
						},
					},
				],
			},
			// Before `rehypeCode`, which highlights what it leaves.
			rehypePlugins: (plugins) => [rehypePageApps, ...plugins],
			remarkPlugins: [
				[
					remarkAutoTypeTable,
					{
						// No cache: it's keyed by the page, not the types, so it
						// would keep showing an API that changed.
						generator: createGenerator({ tsconfigPath: "tsconfig.json" }),
					},
				],
			],
		}),
	},
});

export const source = loader({
	source: docs.toFumadocsSource(),
	baseUrl: docsRoute,
	plugins: [
		lucideIconsPlugin(),
		{
			// The current line is named by the package's version, so the label
			// moves from "prerelease" to stable when the release ships.
			transformPageTree: {
				folder: (node, folderPath) =>
					node.root && versionOfPath(folderPath) === LATEST
						? { ...node, name: latestLabel() }
						: node,
			},
		},
	],
});

// Full URLs throughout: these files are read away from the site.
export const docsLlms = llms(source, {
	renderUrl: (node: Item) => {
		const page = source.getNodePage(node);
		return SITE_URL + (page ? getPageMarkdownUrl(page).url : node.url);
	},
	renderPage: async (page) =>
		`# ${page.data.title} (${SITE_URL}${page.url})\n\n${plainMarkdown(await page.data.getText("processed"))}`,
});

/**
 * Rewrites what the processed Markdown keeps of the MDX: headings lose their
 * anchor IDs, a type table loses the heading and description it repeats, a
 * page's cards become a list, the Introduction's figure keeps its text
 * diagram without the tags around it, and links to the site's pages get its
 * URL.
 */
function plainMarkdown(text: string) {
	return dropRepeatedTableHeadings(
		text.replace(/^(#+ .*) \[#[\w-]+\]$/gm, "$1"),
	)
		.replace(/^<\/?(?:Cards|HowItWorks)>\n?/gm, "")
		.replace(/<Card\s([\s\S]*?)\/>/g, (_, attributes: string) => {
			const value = (name: string) =>
				new RegExp(`${name}="([^"]*)"`).exec(attributes)?.[1] ?? "";
			const description = value("description");
			return `- [${value("title")}](${SITE_URL}${value("href")})${description ? `: ${description}` : ""}`;
		})
		.replace(/\]\(\/(?!\/)/g, `](${SITE_URL}/`);
}

/**
 * A type table's Markdown starts with the type's name as a heading and its
 * description, which a reference page has just given above it. Drops that
 * second heading and description, down to the table.
 */
function dropRepeatedTableHeadings(text: string) {
	const lines = text.split("\n");
	const kept: string[] = [];
	let heading: string | undefined;
	let fenced = false;
	for (let index = 0; index < lines.length; index++) {
		const line = lines[index]!;
		if (line.startsWith("```")) fenced = !fenced;
		const title = fenced ? undefined : headingTitle(line);
		if (title !== undefined) {
			const table = title === heading ? tableBelow(lines, index) : -1;
			if (table !== -1) {
				index = table - 1;
				continue;
			}
			heading = title;
		}
		kept.push(line);
	}
	return kept.join("\n");
}

const headingTitle = (line: string) => /^#+ (.+)$/.exec(line)?.[1];

/**
 * The line a heading's type table starts on, or -1. The table must come
 * before the next heading, so a type without members keeps its text.
 */
function tableBelow(lines: string[], heading: number) {
	for (let index = heading + 1; index < lines.length; index++) {
		if (lines[index]!.startsWith("| Prop ")) return index;
		if (headingTitle(lines[index]!) !== undefined) return -1;
	}
	return -1;
}

/**
 * The current release line's root folder in the sidebar. `llms.txt` lists
 * only its pages, so readers and LLMs don't get an older line's API beside
 * the current one.
 */
export function currentFolder(): Folder {
	const folder = getPageTreeRoots(source.getPageTree()).find(
		(root): root is Folder => {
			if (root.type !== "folder") return false;
			const first = flattenTree([root])[0];
			const page = first && source.getNodePage(first);
			return versionOfPath(page?.path ?? "") === LATEST;
		},
	);
	if (!folder) throw new Error("The docs have no current release line");
	return folder;
}

/** The current release line's pages, in the sidebar's order. */
export function currentPages() {
	return flattenTree([currentFolder()]).flatMap(
		(node) => source.getNodePage(node) ?? [],
	);
}

/**
 * Where a page sits in the sidebar: the separator it's listed under, such
 * as "Setups", then the folders it's in, such as "Using the client". A
 * folder's name is left out where the page's own title repeats it. The
 * link-preview images show it.
 */
export function pageSection(page: { url: string; title: string }): string[] {
	function find(nodes: Node[], trail: string[]): string[] | undefined {
		let separator: string | undefined;
		for (const node of nodes) {
			if (node.type === "separator") separator = String(node.name ?? "");
			const here = separator ? [...trail, separator] : trail;
			if (node.type === "page" && node.url === page.url) return here;
			if (node.type !== "folder") continue;
			const inFolder = [...here, String(node.name)];
			if (node.index?.url === page.url) return inFolder;
			const found = find(node.children, inFolder);
			if (found) return found;
		}
		return undefined;
	}
	for (const root of getPageTreeRoots(source.getPageTree())) {
		const found = find(root.children, []);
		if (found)
			return found.at(-1) === page.title ? found.slice(0, -1) : found;
	}
	return [];
}

/**
 * The steps above a page: the breadcrumb trail search results show. Each
 * folder it sits in, with the URL of the folder's first page, and the index
 * page of a section the sidebar spreads into its parent, such as
 * Reference. Sidebar separators aren't pages, so they're left out, and so
 * is a step that is this page.
 */
export function pageFolders(url: string): { name: string; url: string }[] {
	const path = findPath(
		source.getPageTree().children,
		(node) => node.type === "page" && node.url === url,
	);
	const steps = (path ?? []).flatMap((node) => {
		if (node.type !== "folder" || node.root) return [];
		const first = node.index ?? flattenTree(node.children)[0];
		if (!first || first.url === url) return [];
		return [{ name: String(node.name), url: first.url }];
	});
	const slugs = url.split("/").filter(Boolean).slice(1);
	for (let depth = 1; depth < slugs.length; depth++) {
		const page = source.getPage(slugs.slice(0, depth));
		if (page && !steps.some((step) => step.url === page.url))
			steps.push({ name: page.data.title ?? "", url: page.url });
	}
	const depth = (step: { url: string }) => step.url.split("/").length;
	return steps.sort((a, b) => depth(a) - depth(b));
}

/**
 * The name of the folder whose first page this is, such as "Server
 * rendering" for its "Overview": the page's step in a breadcrumb trail.
 */
export function indexFolderName(url: string): string | undefined {
	let name: string | undefined;
	visit(source.getPageTree(), (node) => {
		if (node.type !== "folder" || node.root) return;
		const first = node.index ?? flattenTree(node.children)[0];
		if (first?.url !== url) return;
		name = String(node.name);
		return "break";
	});
	return name;
}
