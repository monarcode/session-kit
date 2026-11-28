// The public API as the package publishes it: the subpaths, what each one
// exports, and every declaration their types reach, with the imports those
// declarations use, printed without comments, so a JSDoc edit leaves it
// alone. Internal declarations that share a file with public ones are left
// out, so changing them doesn't change it. `tests/api.test.ts` compares it
// with `tests/public-api.snapshot`, so a change to the API fails the tests
// until `pnpm run api:update` records it, and the diff shows what changed.
//
// It reads the forms tsc emits. A declaration form it doesn't follow throws,
// so the snapshot can't quietly miss part of the API.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import ts from "typescript";

const root = fileURLToPath(new URL("..", import.meta.url));

export const SNAPSHOT = join(root, "tests/public-api.snapshot");

const printer = ts.createPrinter({ removeComments: true });

const posix = (file) => relative(root, file).split(sep).join("/");

/** Each subpath and its declaration file, from `package.json`'s `exports`. */
function entryDeclarations() {
	const { exports } = JSON.parse(
		readFileSync(join(root, "package.json"), "utf8"),
	);
	return Object.entries(exports).flatMap(([subpath, target]) => {
		if (subpath === "./package.json") return [];
		// A subpath skipped here would leave its API out of the snapshot.
		if (typeof target?.types !== "string")
			throw new Error(
				`package.json's "${subpath}" export has no top-level types. Teach scripts/api-snapshot.mjs this form, so the snapshot covers it.`,
			);
		return [{ subpath, file: join(root, target.types) }];
	});
}

/** The declaration file a relative specifier names, or `undefined`. */
function target(from, specifier) {
	return specifier?.startsWith(".")
		? resolve(dirname(from), specifier.replace(/\.js$/, ".d.ts"))
		: undefined;
}

const isExported = (node) =>
	ts.canHaveModifiers(node) &&
	(ts.getModifiers(node) ?? []).some(
		(modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
	);

/** The names a top-level statement declares. */
function declaredNames(statement) {
	if (ts.isVariableStatement(statement))
		return statement.declarationList.declarations.map((declaration) =>
			ts.isIdentifier(declaration.name) ? declaration.name.text : undefined,
		);
	if (
		ts.isFunctionDeclaration(statement) ||
		ts.isClassDeclaration(statement) ||
		ts.isInterfaceDeclaration(statement) ||
		ts.isTypeAliasDeclaration(statement) ||
		ts.isEnumDeclaration(statement) ||
		ts.isModuleDeclaration(statement)
	)
		return [statement.name?.text];
	return [undefined];
}

/** What a declaration file declares, imports and re-exports, by name. */
function parse(file) {
	const source = ts.createSourceFile(
		file,
		readFileSync(file, "utf8"),
		ts.ScriptTarget.Latest,
		false,
		ts.ScriptKind.TS,
	);
	const unsupported = (statement) => {
		const line = source.getLineAndCharacterOfPosition(
			statement.getStart(source),
		).line;
		return new Error(
			`${posix(file)}:${line + 1}: the API snapshot doesn't follow a ${ts.SyntaxKind[statement.kind]} here. Teach scripts/api-snapshot.mjs this form, so the snapshot covers it.`,
		);
	};
	const declarations = new Map();
	const exported = new Map();
	// The `export { … }` statement that exports each name it lists.
	const exportLists = new Map();
	const imports = new Map();
	const reexports = [];
	const augmentations = [];
	for (const statement of source.statements) {
		if (ts.isImportDeclaration(statement)) {
			const clause = statement.importClause;
			// A bare `import "…"` can change types, and isn't followed.
			if (!clause) throw unsupported(statement);
			const from = target(file, statement.moduleSpecifier.text);
			if (!from) continue;
			if (clause.name)
				imports.set(clause.name.text, { from, name: "default" });
			const bindings = clause.namedBindings;
			if (bindings && ts.isNamespaceImport(bindings))
				imports.set(bindings.name.text, { from, name: "*" });
			else if (bindings)
				for (const element of bindings.elements)
					imports.set(element.name.text, {
						from,
						name: (element.propertyName ?? element.name).text,
					});
		} else if (ts.isExportDeclaration(statement)) {
			const from = target(file, statement.moduleSpecifier?.text);
			const external = Boolean(statement.moduleSpecifier && !from);
			const clause = statement.exportClause;
			if (!clause) reexports.push({ statement, from, external });
			else if (ts.isNamespaceExport(clause))
				reexports.push({
					statement,
					from,
					external,
					names: new Map([[clause.name.text, "*"]]),
				});
			else {
				const names = new Map(
					clause.elements.map((element) => [
						element.name.text,
						(element.propertyName ?? element.name).text,
					]),
				);
				if (statement.moduleSpecifier)
					reexports.push({ statement, from, external, names });
				else
					for (const [name, local] of names) {
						exported.set(name, local);
						exportLists.set(name, statement);
					}
			}
		} else if (
			ts.isModuleDeclaration(statement) &&
			(!ts.isIdentifier(statement.name) ||
				statement.flags & ts.NodeFlags.GlobalAugmentation)
		) {
			// `declare module "…"` and `declare global` change the consumer's
			// types wherever they are.
			augmentations.push(statement);
		} else {
			const names = declaredNames(statement);
			if (names.includes(undefined)) throw unsupported(statement);
			for (const name of names) {
				declarations.set(name, [
					...(declarations.get(name) ?? []),
					statement,
				]);
				if (isExported(statement)) exported.set(name, name);
			}
		}
	}
	return {
		source,
		declarations,
		exported,
		exportLists,
		imports,
		reexports,
		augmentations,
	};
}

/** Builds the snapshot's text from `dist`, which must be built first. */
export function apiSnapshot() {
	const files = new Map();
	const load = (file) => {
		if (!files.has(file)) files.set(file, parse(file));
		return files.get(file);
	};
	const kept = new Map();
	const queue = [];
	const keep = (file, statement) => {
		const statements = kept.get(file) ?? new Set();
		kept.set(file, statements);
		if (statements.has(statement)) return;
		statements.add(statement);
		queue.push({ file, statement });
	};

	const keepLocal = (file, name) => {
		const parsed = load(file);
		for (const statement of parsed.declarations.get(name) ?? [])
			keep(file, statement);
		const imported = parsed.imports.get(name);
		if (imported?.name === "*") keepAll(imported.from);
		else if (imported) keepExport(imported.from, imported.name);
	};
	const keepExport = (file, name) => {
		const parsed = load(file);
		const local = parsed.exported.get(name);
		if (local) {
			// It holds the exported name, which can differ from the local one.
			const list = parsed.exportLists.get(name);
			if (list) keep(file, list);
			return keepLocal(file, local);
		}
		for (const { statement, from, external, names } of parsed.reexports) {
			const original = names?.get(name);
			if (!original && (names || external || !exportedNames(from).has(name)))
				continue;
			keep(file, statement);
			if (external) return;
			if (original === "*") return keepAll(from);
			return keepExport(from, original ?? name);
		}
		// An `export *` from a package can hold the name.
		if (
			parsed.reexports.some(
				(reexport) => reexport.external && !reexport.names,
			)
		)
			return;
		throw new Error(
			`${posix(file)} doesn't export ${name}, which another declaration imports.`,
		);
	};
	const names = new Map();
	const exportedNames = (file) => {
		if (names.has(file)) return names.get(file);
		const parsed = load(file);
		const found = new Set(parsed.exported.keys());
		names.set(file, found);
		for (const { from, external, names: named } of parsed.reexports)
			for (const name of named?.keys() ??
				(external ? [] : exportedNames(from)))
				found.add(name);
		return found;
	};
	const keepAll = (file) => {
		for (const name of exportedNames(file)) keepExport(file, name);
	};

	const entries = entryDeclarations();
	for (const { file } of entries) {
		const parsed = load(file);
		for (const statement of parsed.source.statements)
			if (!ts.isImportDeclaration(statement)) keep(file, statement);
		keepAll(file);
	}

	/** Every name a statement mentions. */
	const mentions = (statement) => {
		const found = new Set();
		const visit = (node) => {
			if (ts.isIdentifier(node)) found.add(node.text);
			ts.forEachChild(node, visit);
		};
		visit(statement);
		return found;
	};

	/** Keeps what each `import("./…")` type in a statement names. */
	const keepImportTypes = (file, statement) => {
		const visit = (node) => {
			if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
				const from = target(file, node.argument.literal.text);
				let name = node.qualifier;
				while (name && ts.isQualifiedName(name)) name = name.left;
				if (from && name) keepExport(from, name.text);
				else if (from) keepAll(from);
			}
			ts.forEachChild(node, visit);
		};
		visit(statement);
	};

	// Follow every name a kept declaration mentions. A property that shares
	// a name with a declaration keeps that one too, which only adds.
	while (queue.length > 0) {
		const { file, statement } = queue.shift();
		for (const augmentation of load(file).augmentations)
			keep(file, augmentation);
		for (const name of mentions(statement)) keepLocal(file, name);
		keepImportTypes(file, statement);
	}

	/** A file's imports, narrowed to the names its kept statements use. */
	const usedImports = (file, statements) => {
		const { source } = files.get(file);
		const used = new Set(
			[...statements].flatMap((statement) => [...mentions(statement)]),
		);
		return source.statements.flatMap((statement) => {
			if (!ts.isImportDeclaration(statement)) return [];
			const clause = statement.importClause;
			const bindings = clause.namedBindings;
			const parts = [];
			if (clause.name && used.has(clause.name.text))
				parts.push(clause.name.text);
			if (bindings && ts.isNamespaceImport(bindings)) {
				if (used.has(bindings.name.text))
					parts.push(`* as ${bindings.name.text}`);
			} else if (bindings) {
				const elements = bindings.elements
					.filter((element) => used.has(element.name.text))
					.map((element) =>
						source.text.slice(element.getStart(source), element.end),
					);
				if (elements.length > 0) parts.push(`{ ${elements.join(", ")} }`);
			}
			if (parts.length === 0) return [];
			const type =
				clause.phaseModifier === ts.SyntaxKind.TypeKeyword ? "type " : "";
			return [
				`import ${type}${parts.join(", ")} from "${statement.moduleSpecifier.text}";`,
			];
		});
	};

	const subpaths = entries.map(
		({ subpath, file }) => `// "${subpath}": ${posix(file)}`,
	);
	const sections = [...kept]
		.map(([file, statements]) => {
			const { source } = files.get(file);
			const printed = source.statements
				.filter((statement) => statements.has(statement))
				.map((statement) =>
					printer.printNode(ts.EmitHint.Unspecified, statement, source),
				);
			return {
				path: posix(file),
				text: [...usedImports(file, statements), ...printed].join("\n"),
			};
		})
		.sort((a, b) => (a.path < b.path ? -1 : 1))
		.map(({ path, text }) => `// ${path}\n${text}\n`);
	return [`${subpaths.join("\n")}\n`, ...sections].join("\n");
}

// Runs only as a script (`pnpm run api:update`), so the test can import the
// functions above.
if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
	writeFileSync(SNAPSHOT, apiSnapshot());
	console.log(`Wrote ${posix(SNAPSHOT)}`);
}
