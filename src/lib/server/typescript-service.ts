import { statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type TypeScript from 'typescript';
import {
	SvelteDocument,
	isSvelteFile,
	loadSvelteTooling,
	type SvelteTooling
} from './svelte-documents';

export type TypeScriptModule = typeof TypeScript;

type ProjectConfig = {
	fileNames: string[];
	options: TypeScript.CompilerOptions;
	loadedAt: number;
	configModified: number | null;
};

type Overlay = { key: string; fileName: string; text: string; version: number };

type CachedSvelteDocument = { version: string; document: SvelteDocument | null; error: string };

type Tooling = { typescript: TypeScriptModule; svelte: SvelteTooling | null };

export type SourcePosition = { line: number; column: number; lineText: string };

export type UnmappedPolicy = 'fileStart' | 'drop';

type RegistryOptions = {
	capacity?: number;
	idleMilliseconds?: number;
	fileListMaximumAgeMilliseconds?: number;
};

type GlobalWithRegistry = typeof globalThis & {
	workboardTypescriptServices?: TypeScriptServiceRegistry;
};

const defaultCapacity = 2;
const defaultIdleMilliseconds = 10 * 60 * 1000;
const defaultFileListMaximumAgeMilliseconds = 30 * 1000;
const configFileNames = ['tsconfig.json', 'jsconfig.json'];
const virtualSvelteSuffix = '.ts';
const lineTextLimit = 300;

export const typescriptExtensions = new Set([
	'.ts',
	'.tsx',
	'.mts',
	'.cts',
	'.js',
	'.jsx',
	'.mjs',
	'.cjs'
]);

const messageOf = (caught: unknown): string =>
	caught instanceof Error ? caught.message : String(caught);

export const isInsideRoot = (root: string, fileName: string): boolean => {
	const fromRoot = relative(resolve(root), resolve(fileName));
	return fromRoot !== '' && !fromRoot.startsWith('..') && !isAbsolute(fromRoot);
};

export const relativeToRoot = (root: string, fileName: string): string =>
	isInsideRoot(root, fileName)
		? relative(resolve(root), resolve(fileName)).split('\\').join('/')
		: resolve(fileName).split('\\').join('/');

const clip = (text: string, limit: number): string =>
	text.length > limit ? `${text.slice(0, limit)}…` : text;

const loadTypeScript = async (): Promise<TypeScriptModule> => {
	try {
		return (await import('typescript')).default;
	} catch (caught) {
		throw new Error(
			`loading the typescript package for the IDE language service: ${messageOf(caught)}`,
			{
				cause: caught
			}
		);
	}
};

const modifiedTimeOf = (fileName: string): number | null => {
	try {
		return statSync(fileName).mtimeMs;
	} catch {
		return null;
	}
};

const inferredOptions = (typescript: TypeScriptModule): TypeScript.CompilerOptions => ({
	allowJs: true,
	checkJs: false,
	strict: true,
	skipLibCheck: true,
	target: typescript.ScriptTarget.ESNext,
	module: typescript.ModuleKind.ESNext,
	moduleResolution: typescript.ModuleResolutionKind.Bundler,
	jsx: typescript.JsxEmit.Preserve
});

const findConfigPath = (
	typescript: TypeScriptModule,
	root: string,
	absoluteFile: string
): string | null => {
	for (const configName of configFileNames) {
		const found = typescript.findConfigFile(
			dirname(absoluteFile),
			typescript.sys.fileExists,
			configName
		);
		if (found && isInsideRoot(root, found)) {
			return resolve(found);
		}
	}
	return null;
};

const withServiceOptions = (
	options: TypeScript.CompilerOptions,
	includeSvelte: boolean
): TypeScript.CompilerOptions =>
	Object.assign({}, options, { noEmit: true }, includeSvelte ? { allowNonTsExtensions: true } : {});

const loadConfig = (
	typescript: TypeScriptModule,
	configPath: string | null,
	includeSvelte: boolean
): ProjectConfig => {
	const loadedAt = Date.now();
	const extraFileExtensions: TypeScript.FileExtensionInfo[] = includeSvelte
		? [{ extension: 'svelte', isMixedContent: true, scriptKind: typescript.ScriptKind.Deferred }]
		: [];
	if (!configPath) {
		return {
			fileNames: [],
			options: withServiceOptions(inferredOptions(typescript), includeSvelte),
			loadedAt,
			configModified: null
		};
	}
	const read = typescript.readConfigFile(configPath, typescript.sys.readFile);
	if (read.error) {
		throw new Error(
			`reading TypeScript config ${configPath}: ` +
				typescript.flattenDiagnosticMessageText(read.error.messageText, '\n')
		);
	}
	const parsed = typescript.parseJsonConfigFileContent(
		read.config,
		typescript.sys,
		dirname(configPath),
		undefined,
		configPath,
		undefined,
		extraFileExtensions
	);
	return {
		fileNames: parsed.fileNames.map((fileName) => resolve(fileName)),
		options: withServiceOptions(parsed.options, includeSvelte),
		loadedAt,
		configModified: modifiedTimeOf(configPath)
	};
};

export class TypeScriptProject {
	readonly service: TypeScript.LanguageService;
	lastUsed = Date.now();
	private config: ProjectConfig;
	private fileListStale = false;
	private overlay: Overlay | null = null;
	private overlayVersion = 0;
	private versionCache = new Map<string, string>();
	private svelteDocuments = new Map<string, CachedSvelteDocument>();
	private resolutionCache: TypeScript.ModuleResolutionCache;
	private idleTimer: ReturnType<typeof setTimeout> | null = null;
	readonly typescript: TypeScriptModule;
	readonly svelte: SvelteTooling | null;

	constructor(
		tooling: Tooling,
		readonly root: string,
		readonly configPath: string | null,
		private readonly fileListMaximumAgeMilliseconds: number
	) {
		const typescript = tooling.typescript;
		this.typescript = typescript;
		this.svelte = tooling.svelte;
		this.config = loadConfig(typescript, configPath, this.svelte !== null);
		this.resolutionCache = this.createResolutionCache();
		this.service = typescript.createLanguageService(
			this.createHost(),
			typescript.createDocumentRegistry(typescript.sys.useCaseSensitiveFileNames, root)
		);
	}

	keyOf(fileName: string): string {
		const absolute = resolve(fileName);
		return this.typescript.sys.useCaseSensitiveFileNames ? absolute : absolute.toLowerCase();
	}

	markFileListStale(): void {
		this.fileListStale = true;
	}

	beginRequest(absoluteFile: string, text: string): void {
		const key = this.keyOf(absoluteFile);
		this.versionCache.clear();
		this.lastUsed = Date.now();
		this.refreshConfigIfNeeded();
		if (!this.overlay || this.overlay.key !== key || this.overlay.text !== text) {
			this.overlayVersion += 1;
			this.overlay = { key, fileName: absoluteFile, text, version: this.overlayVersion };
		}
	}

	scriptText(fileName: string): string {
		const document = isSvelteFile(fileName) ? this.svelteDocument(fileName) : null;
		return document ? document.generated : (this.rawText(fileName) ?? '');
	}

	svelteProblem(fileName: string): string {
		return isSvelteFile(fileName) && !this.svelteDocument(fileName)
			? (this.svelteDocuments.get(this.keyOf(fileName))?.error ?? `${fileName} could not be read`)
			: '';
	}

	toScriptOffset(fileName: string, offset: number): number | null {
		if (!isSvelteFile(fileName)) {
			return offset;
		}
		return this.svelteDocument(fileName)?.toGenerated(offset) ?? null;
	}

	locate(
		program: TypeScript.Program,
		fileName: string,
		scriptOffset: number,
		unmapped: UnmappedPolicy
	): SourcePosition | null {
		const document = isSvelteFile(fileName) ? this.svelteDocument(fileName) : null;
		const sourceFile = document ? null : this.sourceFileFor(program, fileName);
		const original = document ? document.toOriginal(scriptOffset) : null;
		if (document) {
			return original === null && unmapped === 'drop'
				? null
				: this.svelteLocation(document, original ?? 0);
		}
		return sourceFile ? this.scriptLocation(sourceFile, scriptOffset) : null;
	}

	program(): TypeScript.Program {
		const program = this.service.getProgram();
		if (!program) {
			throw new Error(
				`building the TypeScript program for ${this.configPath ?? this.root}: the language service returned none`
			);
		}
		return program;
	}

	scheduleIdleDisposal(idleMilliseconds: number, onIdle: () => void): void {
		if (this.idleTimer !== null) {
			clearTimeout(this.idleTimer);
		}
		this.idleTimer = setTimeout(onIdle, idleMilliseconds);
		this.idleTimer.unref?.();
	}

	dispose(): void {
		if (this.idleTimer !== null) {
			clearTimeout(this.idleTimer);
			this.idleTimer = null;
		}
		this.service.dispose();
	}

	private refreshConfigIfNeeded(): void {
		const age = Date.now() - this.config.loadedAt;
		const configChanged =
			this.configPath !== null && modifiedTimeOf(this.configPath) !== this.config.configModified;
		if (this.fileListStale || configChanged || age > this.fileListMaximumAgeMilliseconds) {
			this.config = loadConfig(this.typescript, this.configPath, this.svelte !== null);
			this.resolutionCache = this.createResolutionCache();
			this.fileListStale = false;
		}
	}

	private svelteLocation(document: SvelteDocument, originalOffset: number): SourcePosition {
		const position = document.originalLineColumn(originalOffset);
		return {
			line: position.line,
			column: position.column + 1,
			lineText: clip(document.originalLineText(position.line), lineTextLimit)
		};
	}

	private scriptLocation(sourceFile: TypeScript.SourceFile, scriptOffset: number): SourcePosition {
		const lineAndCharacter = sourceFile.getLineAndCharacterOfPosition(scriptOffset);
		const lineStarts = sourceFile.getLineStarts();
		const lineEnd = lineStarts[lineAndCharacter.line + 1] ?? sourceFile.text.length;
		const lineText = sourceFile.text
			.slice(lineStarts[lineAndCharacter.line], lineEnd)
			.replace(/\r?\n$/, '');
		return {
			line: lineAndCharacter.line + 1,
			column: lineAndCharacter.character + 1,
			lineText: clip(lineText, lineTextLimit)
		};
	}

	private scriptFileNames(): string[] {
		const overlay = this.overlay;
		const fileNames = [...this.config.fileNames, ...(this.svelte?.shimPaths ?? [])];
		if (!overlay || fileNames.some((fileName) => this.keyOf(fileName) === overlay.key)) {
			return fileNames;
		}
		return [...fileNames, overlay.fileName];
	}

	private rawText(fileName: string): string | undefined {
		const overlay = this.overlay;
		return overlay?.key === this.keyOf(fileName)
			? overlay.text
			: this.typescript.sys.readFile(fileName);
	}

	private convertSvelte(
		tooling: SvelteTooling,
		fileName: string,
		version: string
	): CachedSvelteDocument {
		const text = this.rawText(fileName);
		if (text === undefined) {
			return { version, document: null, error: `${fileName} could not be read` };
		}
		try {
			return { version, document: new SvelteDocument(tooling, fileName, text), error: '' };
		} catch (caught) {
			return { version, document: null, error: messageOf(caught) };
		}
	}

	private svelteDocument(fileName: string): SvelteDocument | null {
		const key = this.keyOf(fileName);
		const version = this.scriptVersion(fileName);
		const cached = this.svelteDocuments.get(key);
		const tooling = this.svelte;
		if (!tooling) {
			return null;
		}
		if (cached?.version === version) {
			return cached.document;
		}
		const fresh = this.convertSvelte(tooling, fileName, version);
		this.svelteDocuments.set(key, fresh);
		return fresh.document;
	}

	private sourceFileFor(
		program: TypeScript.Program,
		fileName: string
	): TypeScript.SourceFile | null {
		const fromProgram = program.getSourceFile(fileName);
		const text = fromProgram ? undefined : this.rawText(fileName);
		if (fromProgram) {
			return fromProgram;
		}
		return text === undefined
			? null
			: this.typescript.createSourceFile(fileName, text, this.typescript.ScriptTarget.Latest);
	}

	private isVirtualSvelteFile(fileName: string): boolean {
		const sys = this.typescript.sys;
		return (
			this.svelte !== null &&
			fileName.toLowerCase().endsWith(`.svelte${virtualSvelteSuffix}`) &&
			!sys.fileExists(fileName) &&
			sys.fileExists(fileName.slice(0, -virtualSvelteSuffix.length))
		);
	}

	private createResolutionCache(): TypeScript.ModuleResolutionCache {
		return this.typescript.createModuleResolutionCache(
			this.root,
			(fileName) => this.keyOf(fileName),
			this.config.options
		);
	}

	private resolutionHost(): TypeScript.ModuleResolutionHost {
		const sys = this.typescript.sys;
		return {
			fileExists: (fileName) => sys.fileExists(fileName) || this.isVirtualSvelteFile(fileName),
			readFile: (fileName) => sys.readFile(fileName),
			directoryExists: (directory) => sys.directoryExists(directory),
			getDirectories: (directory) => sys.getDirectories(directory),
			realpath: (fileName) =>
				this.isVirtualSvelteFile(fileName) ? fileName : (sys.realpath?.(fileName) ?? fileName),
			useCaseSensitiveFileNames: sys.useCaseSensitiveFileNames
		};
	}

	private resolveModules(
		literals: readonly TypeScript.StringLiteralLike[],
		containingFile: string,
		redirectedReference: TypeScript.ResolvedProjectReference | undefined,
		options: TypeScript.CompilerOptions
	): TypeScript.ResolvedModuleWithFailedLookupLocations[] {
		const host = this.resolutionHost();
		return literals.map((literal) => {
			const resolved = this.typescript.resolveModuleName(
				literal.text,
				containingFile,
				options,
				host,
				this.resolutionCache,
				redirectedReference
			);
			const resolvedModule = resolved.resolvedModule;
			if (!resolvedModule || !this.isVirtualSvelteFile(resolvedModule.resolvedFileName)) {
				return resolved;
			}
			return {
				...resolved,
				resolvedModule: {
					...resolvedModule,
					resolvedFileName: resolvedModule.resolvedFileName.slice(0, -virtualSvelteSuffix.length),
					extension: this.typescript.Extension.Ts,
					isExternalLibraryImport: false
				}
			};
		});
	}

	private scriptKind(fileName: string): TypeScript.ScriptKind {
		const typescript = this.typescript;
		if (!isSvelteFile(fileName)) {
			return typescript.ScriptKind.Unknown;
		}
		return this.svelteDocument(fileName)?.isTypeScript === false
			? typescript.ScriptKind.JS
			: typescript.ScriptKind.TS;
	}

	private scriptVersion(fileName: string): string {
		const key = this.keyOf(fileName);
		const cached = this.versionCache.get(key);
		const diskVersion = (): string => {
			const version = `disk-${modifiedTimeOf(fileName) ?? 'missing'}`;
			this.versionCache.set(key, version);
			return version;
		};
		if (this.overlay?.key === key) {
			return `overlay-${this.overlay.version}`;
		}
		return cached ?? diskVersion();
	}

	private scriptSnapshot(fileName: string): TypeScript.IScriptSnapshot | undefined {
		const text = isSvelteFile(fileName) ? this.scriptText(fileName) : this.rawText(fileName);
		return text === undefined ? undefined : this.typescript.ScriptSnapshot.fromString(text);
	}

	private createHost(): TypeScript.LanguageServiceHost {
		const typescript = this.typescript;
		return {
			getScriptFileNames: () => this.scriptFileNames(),
			getScriptVersion: (fileName) => this.scriptVersion(fileName),
			getScriptSnapshot: (fileName) => this.scriptSnapshot(fileName),
			getScriptKind: (fileName) => this.scriptKind(fileName),
			resolveModuleNameLiterals: (literals, containingFile, redirectedReference, options) =>
				this.resolveModules(literals, containingFile, redirectedReference, options),
			getCurrentDirectory: () => this.root,
			getCompilationSettings: () => this.config.options,
			getDefaultLibFileName: (options) => typescript.getDefaultLibFilePath(options),
			fileExists: (fileName) =>
				this.overlay?.key === this.keyOf(fileName) || typescript.sys.fileExists(fileName),
			readFile: (fileName) =>
				this.overlay?.key === this.keyOf(fileName)
					? this.overlay.text
					: typescript.sys.readFile(fileName),
			readDirectory: typescript.sys.readDirectory,
			directoryExists: typescript.sys.directoryExists,
			getDirectories: typescript.sys.getDirectories,
			realpath: typescript.sys.realpath,
			useCaseSensitiveFileNames: () => typescript.sys.useCaseSensitiveFileNames
		};
	}
}

export class TypeScriptServiceRegistry {
	private projects = new Map<string, TypeScriptProject>();
	private toolingLoad: Promise<Tooling> | null = null;
	private readonly capacity: number;
	private readonly idleMilliseconds: number;
	private readonly fileListMaximumAgeMilliseconds: number;

	constructor(options: RegistryOptions = {}) {
		this.capacity = options.capacity ?? defaultCapacity;
		this.idleMilliseconds = options.idleMilliseconds ?? defaultIdleMilliseconds;
		this.fileListMaximumAgeMilliseconds =
			options.fileListMaximumAgeMilliseconds ?? defaultFileListMaximumAgeMilliseconds;
	}

	async projectFor(root: string, absoluteFile: string): Promise<TypeScriptProject> {
		const tooling = await this.tooling();
		const configPath = findConfigPath(tooling.typescript, root, absoluteFile);
		const key = `${resolve(root)}|${configPath ?? 'inferred'}`;
		const existing = this.projects.get(key);
		const project =
			existing ??
			new TypeScriptProject(
				tooling,
				resolve(root),
				configPath,
				this.fileListMaximumAgeMilliseconds
			);
		this.projects.delete(key);
		this.projects.set(key, project);
		project.scheduleIdleDisposal(this.idleMilliseconds, () => this.dispose(key));
		this.evictBeyondCapacity();
		return project;
	}

	filesChanged(root: string): void {
		const resolvedRoot = resolve(root);
		for (const project of this.projects.values()) {
			if (project.root === resolvedRoot) {
				project.markFileListStale();
			}
		}
	}

	loadedProjectKeys(): string[] {
		return [...this.projects.keys()];
	}

	disposeAll(): void {
		for (const key of [...this.projects.keys()]) {
			this.dispose(key);
		}
	}

	private tooling(): Promise<Tooling> {
		this.toolingLoad ??= Promise.all([loadTypeScript(), loadSvelteTooling()])
			.then(([typescript, svelte]) => ({ typescript, svelte }))
			.catch((caught) => {
				this.toolingLoad = null;
				throw caught;
			});
		return this.toolingLoad;
	}

	private dispose(key: string): void {
		this.projects.get(key)?.dispose();
		this.projects.delete(key);
	}

	private evictBeyondCapacity(): void {
		while (this.projects.size > this.capacity) {
			const oldest = this.projects.keys().next().value;
			if (oldest === undefined) {
				return;
			}
			this.dispose(oldest);
		}
	}
}

const globalStore = globalThis as GlobalWithRegistry;

export const typescriptServices = (globalStore.workboardTypescriptServices ??=
	new TypeScriptServiceRegistry());
