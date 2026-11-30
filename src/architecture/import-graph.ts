/**
 * The repository's import graph, read with a parser (oxc) rather than matched with patterns, for
 * the dependency rules in `architecture.test.ts`. Test support: nothing in the app imports it.
 *
 * Paths are repository-relative with forward slashes on every OS, so a rule prints the same
 * dependency path everywhere. Only literal specifiers are seen; an `import()` of a computed string
 * is invisible here, as it is to the bundler.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseSync } from "oxc-parser";

export interface ImportEdge {
  /** As written: `@/lib/paths`, `./render`, `node:fs`, `exceljs`. */
  specifier: string;
  /** The repository file it names, or `null` for a package or a Node built-in. */
  target: string | null;
  /** Erased when compiled: `import type`, all-`type` bindings, `export type … from`, `import("x").T`. */
  typeOnly: boolean;
  /** An `import()` call: the module loads when the call runs, not with the importer. */
  dynamic: boolean;
  /** What a static import or re-export takes by name, with `default` and `*`; empty otherwise. */
  names: string[];
}

export interface ModuleInfo {
  imports: ImportEdge[];
  /** Every name the module exports, re-exports by name included. */
  exports: string[];
  /** The directive prologue, such as `use client`. */
  directives: string[];
  /** Names of the functions and methods it calls, such as `createContext`. */
  calls: string[];
  /** Past its directives it only imports and exports, defining nothing: a barrel. */
  barrel: boolean;
}

/** An import as the parser reads it, before its specifier is resolved to a file. */
export type ParsedImport = Omit<ImportEdge, "target">;
export type ParsedModule = Omit<ModuleInfo, "imports"> & { imports: ParsedImport[] };

const CODE = /\.(?:tsx?|mts|mjs|js)$/;
const TEST = /\.test\.tsx?$/;
const RESOLVE_SUFFIXES = ["", ".ts", ".tsx", ".mts", ".mjs", ".js", ".json", "/index.ts", "/index.tsx"];

/** A syntax node as oxc returns it: ESTree with the TypeScript extensions, offsets in `start`. */
interface SyntaxNode {
  type: string;
  start: number;
  [field: string]: unknown;
}

const isNode = (value: unknown): value is SyntaxNode =>
  typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
const child = (node: SyntaxNode, field: string): SyntaxNode | undefined => {
  const value = node[field];
  return isNode(value) ? value : undefined;
};
const list = (node: SyntaxNode, field: string): SyntaxNode[] => {
  const value = node[field];
  return Array.isArray(value) ? value.filter(isNode) : [];
};
/** Every node directly under this one, in source order whatever order the fields come in. */
const children = (node: SyntaxNode): SyntaxNode[] =>
  Object.values(node)
    .flatMap((value) => (Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : []))
    .sort((a, b) => a.start - b.start);

const isString = (node: SyntaxNode | undefined): node is SyntaxNode & { value: string } =>
  node?.type === "Literal" && typeof node.value === "string";
/** An identifier's name, a string-literal name's text (`export { a as "b c" }`), `#name` for a private one. */
const nameOf = (node: SyntaxNode | undefined): string => {
  if (isString(node)) return node.value;
  const name = typeof node?.name === "string" ? node.name : "";
  return node?.type === "PrivateIdentifier" ? `#${name}` : name;
};
/** A literal specifier: a string, or a template with nothing interpolated. */
const literalText = (node: SyntaxNode | undefined): string | undefined => {
  if (isString(node)) return node.value;
  if (node?.type !== "TemplateLiteral" || list(node, "expressions").length > 0) return undefined;
  const value = list(node, "quasis")[0]?.value;
  return typeof value === "object" && value !== null && "cooked" in value && typeof value.cooked === "string" ? value.cooked : undefined;
};

/** Declarations that export their own name, `export default function name` included. */
const NAMED_DECLARATIONS = new Set([
  "FunctionDeclaration", "TSDeclareFunction", "ClassDeclaration", "TSInterfaceDeclaration", "TSTypeAliasDeclaration", "TSEnumDeclaration",
]);
/** After `export default`, these are declarations; anything else is an expression being exported. */
const DEFAULT_DECLARATIONS = new Set(["FunctionDeclaration", "TSDeclareFunction", "ClassDeclaration", "TSInterfaceDeclaration"]);

/** `export { a }`, `export … from`, `export *`: an export that declares nothing itself. */
const isExportList = (node: SyntaxNode) =>
  node.type === "ExportAllDeclaration" || (node.type === "ExportNamedDeclaration" && child(node, "declaration") === undefined);

/** What one module imports, exports, declares at its top and calls, from its source text alone. */
export function parseModule(fileName: string, source: string): ParsedModule {
  // Every file is read as TypeScript, `.mjs` and `.js` too: it is a superset of what they hold.
  const { program, errors } = parseSync(fileName, source, { lang: fileName.endsWith("x") ? "tsx" : "ts", sourceType: "module" });
  const [failure] = errors;
  if (failure) throw new Error(`${fileName}: ${failure.message}`);
  // The walk below reads fields by name, so the typed tree is taken as plain nodes from here on.
  const top: readonly unknown[] = program.body;
  const statements = top.filter(isNode);
  const imports: ParsedImport[] = [];
  const exports = new Set<string>();
  const calls = new Set<string>();
  const directives: string[] = [];

  for (const statement of statements) {
    const expression = statement.type === "ExpressionStatement" ? child(statement, "expression") : undefined;
    if (!isString(expression)) break;
    directives.push(expression.value);
  }
  // `export {}` only marks a file as a module; `export default x` passes an import on.
  const passesOn = (statement: SyntaxNode) => {
    if (statement.type === "ExportAllDeclaration") return true;
    if (isExportList(statement)) return child(statement, "source") !== undefined || list(statement, "specifiers").length > 0;
    if (statement.type === "ExportDefaultDeclaration") return child(statement, "declaration")?.type === "Identifier";
    return statement.type === "TSExportAssignment" && child(statement, "expression")?.type === "Identifier";
  };
  const body = statements.slice(directives.length).filter((statement) => statement.type !== "EmptyStatement");
  const barrel = body.some(passesOn) && body.every((statement) => passesOn(statement) || statement.type === "ImportDeclaration");
  for (const statement of statements) {
    if (statement.type !== "ExportNamedDeclaration" && statement.type !== "ExportDefaultDeclaration") continue;
    const declaration = child(statement, "declaration");
    if (declaration?.type === "VariableDeclaration") {
      for (const declarator of list(declaration, "declarations")) {
        const id = child(declarator, "id");
        if (id?.type === "Identifier") exports.add(nameOf(id));
      }
    } else if (declaration && NAMED_DECLARATIONS.has(declaration.type) && child(declaration, "id")) {
      exports.add(nameOf(child(declaration, "id")));
    }
  }

  const visit = (node: SyntaxNode): void => {
    if (node.type === "ImportDeclaration") {
      const specifiers = list(node, "specifiers");
      const named = specifiers.filter((specifier) => specifier.type === "ImportSpecifier");
      const names = specifiers.map((specifier) =>
        specifier.type === "ImportDefaultSpecifier" ? "default" : specifier.type === "ImportNamespaceSpecifier" ? "*" : nameOf(child(specifier, "imported")));
      const allTypes = named.length > 0 && named.length === specifiers.length && named.every((specifier) => specifier.importKind === "type");
      imports.push({ specifier: nameOf(child(node, "source")), typeOnly: node.importKind === "type" || allTypes, dynamic: false, names });
    } else if (isExportList(node)) {
      const all = node.type === "ExportAllDeclaration";
      const named = list(node, "specifiers");
      for (const element of named) exports.add(nameOf(child(element, "exported")));
      if (all && child(node, "exported")) exports.add(nameOf(child(node, "exported")));
      const from = child(node, "source");
      if (from) {
        const allTypes = named.length > 0 && named.every((element) => element.exportKind === "type");
        const names = all ? ["*"] : named.map((element) => nameOf(child(element, "local")));
        imports.push({ specifier: nameOf(from), typeOnly: node.exportKind === "type" || allTypes, dynamic: false, names });
      }
    } else if (node.type === "TSExportAssignment" || (node.type === "ExportDefaultDeclaration" && !DEFAULT_DECLARATIONS.has(child(node, "declaration")?.type ?? ""))) {
      exports.add("default");
    } else if (node.type === "TSImportEqualsDeclaration") {
      const reference = child(node, "moduleReference");
      const required = reference?.type === "TSExternalModuleReference" ? child(reference, "expression") : undefined;
      if (isString(required)) imports.push({ specifier: required.value, typeOnly: node.importKind === "type", dynamic: false, names: ["*"] });
    } else if (node.type === "TSImportType") {
      const from = child(node, "source");
      if (isString(from)) imports.push({ specifier: from.value, typeOnly: true, dynamic: false, names: [] });
    } else if (node.type === "ImportExpression") {
      const specifier = literalText(child(node, "source"));
      if (specifier !== undefined) imports.push({ specifier, typeOnly: false, dynamic: true, names: [] });
    } else if (node.type === "CallExpression") {
      const callee = child(node, "callee");
      if (callee?.type === "Identifier") calls.add(nameOf(callee));
      else if (callee?.type === "MemberExpression" && callee.computed !== true) calls.add(nameOf(child(callee, "property")));
    }
    for (const next of children(node)) visit(next);
  };
  for (const statement of statements) visit(statement);
  return { imports, exports: [...exports], directives, calls: [...calls], barrel };
}

export class ImportGraph {
  private readonly modules = new Map<string, ModuleInfo>();

  /** `root` is the repository root, which vitest runs from. */
  constructor(private readonly root: string = process.cwd()) {}

  /** Every source file under the given folders, tests excluded, sorted. */
  files(...dirs: string[]): string[] {
    const walk = (dir: string): string[] =>
      readdirSync(path.join(this.root, dir), { withFileTypes: true }).flatMap((entry) => {
        const file = `${dir}/${entry.name}`;
        if (entry.isDirectory()) return entry.name === "node_modules" || entry.name.startsWith(".") ? [] : walk(file);
        return CODE.test(file) && !TEST.test(file) && !file.endsWith(".d.ts") ? [file] : [];
      });
    return dirs.flatMap(walk).sort();
  }

  source(file: string): string {
    return readFileSync(path.join(this.root, file), "utf8");
  }

  /** The module's imports, resolved to files, and what it exports; a non-code file has none. */
  module(file: string): ModuleInfo {
    const known = this.modules.get(file);
    if (known) return known;
    const parsed: ParsedModule = CODE.test(file)
      ? parseModule(file, this.source(file))
      : { imports: [], exports: [], directives: [], calls: [], barrel: false };
    const info: ModuleInfo = { ...parsed, imports: parsed.imports.map((edge) => ({ ...edge, target: this.resolve(file, edge.specifier) })) };
    this.modules.set(file, info);
    return info;
  }

  /**
   * Every file the entries reach along the edges `follow` accepts, each with the shortest chain
   * of files that reaches it, entry first and the file itself last.
   */
  reach(entries: string[], follow: (edge: ImportEdge, from: string) => boolean): Map<string, string[]> {
    const chains = new Map<string, string[]>(entries.map((entry) => [entry, [entry]]));
    const queue = [...chains.keys()];
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const chain = chains.get(file) ?? [file];
      for (const edge of this.module(file).imports) {
        if (edge.target === null || chains.has(edge.target) || !follow(edge, file)) continue;
        chains.set(edge.target, [...chain, edge.target]);
        queue.push(edge.target);
      }
    }
    return chains;
  }

  /**
   * The import cycles among `files` along the edges `follow` accepts: one closed chain
   * (`a → b → a`) per strongly connected group, through the group's first file.
   */
  cycles(files: string[], follow: (edge: ImportEdge, from: string) => boolean): string[][] {
    const inScope = new Set(files);
    const next = (file: string) =>
      this.module(file).imports.flatMap((edge) => (edge.target !== null && inScope.has(edge.target) && follow(edge, file) ? [edge.target] : []));

    // Tarjan's algorithm: `low` is the earliest file still on the stack that `file` can reach.
    const index = new Map<string, number>();
    const low = new Map<string, number>();
    const stack: string[] = [];
    const onStack = new Set<string>();
    const groups: string[][] = [];
    const connect = (file: string): void => {
      const order = index.size;
      index.set(file, order);
      low.set(file, order);
      stack.push(file);
      onStack.add(file);
      for (const target of next(file)) {
        if (!index.has(target)) connect(target);
        if (onStack.has(target)) low.set(file, Math.min(low.get(file) ?? 0, low.get(target) ?? 0, index.get(target) ?? 0));
      }
      if (low.get(file) !== index.get(file)) return;
      const group: string[] = [];
      for (let member = stack.pop(); member !== undefined; member = stack.pop()) {
        onStack.delete(member);
        group.push(member);
        if (member === file) break;
      }
      if (group.length > 1 || next(file).includes(file)) groups.push(group.sort());
    };
    for (const file of [...inScope].sort()) if (!index.has(file)) connect(file);

    return groups.map((group) => {
      const members = new Set(group);
      const start = group[0];
      const cycle = this.reach([start], (edge, from) => members.has(from) && edge.target !== null && members.has(edge.target) && follow(edge, from));
      // The shortest way back to the start from any file one step away from closing the loop.
      const closing = [...cycle.values()]
        .filter((chain) => next(chain[chain.length - 1]).includes(start))
        .sort((a, b) => a.length - b.length)[0];
      return [...(closing ?? [start]), start];
    });
  }

  /** The file `specifier` names from `from`: `@/` is `src/`, a relative path is resolved; a package is `null`. */
  private resolve(from: string, specifier: string): string | null {
    const base = specifier.startsWith("@/")
      ? `src/${specifier.slice(2)}`
      : specifier.startsWith(".")
        ? path.posix.join(path.posix.dirname(from), specifier)
        : null;
    if (base === null) return null;
    const candidates = [...RESOLVE_SUFFIXES.map((suffix) => base + suffix), base.replace(/\.js$/, ".ts")];
    const found = candidates.find((candidate) => {
      try {
        return statSync(path.join(this.root, candidate)).isFile();
      } catch {
        return false;
      }
    });
    if (found === undefined) throw new Error(`${from}: cannot resolve ${specifier}`);
    return found;
  }
}
