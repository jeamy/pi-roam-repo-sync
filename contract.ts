import { editor, method, obj, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { repoSyncPlugin } from "./plugin.ts";

export const SyncView = repoSyncPlugin.view("sync");

const Name = str({ min: 1, max: 100 });
const Path = str({ min: 1, max: 4_000 });
const Answer = str({ max: 3_000_000 });

export const SyncKind = repoSyncPlugin.thing("sync", {
	version: 1,
	make: { atLeast: editor },
	/** How each machine's repositories stood when last read, as JSON (`Data`); empty when new. */
	state: { data: str() },
	methods: {
		/** The machines and groups an owner set, as JSON (`Setup`). */
		setup: method(str({ max: 0 }), str({ max: 200_000 })),
		/** Fetches and reads every repository of a machine. */
		scan: method(Name),
		/** Pulls, pushes, merges or syncs one repository; answers what came of it, as JSON (`Outcome`). */
		act: method(obj({ machine: Name, action: Name, path: Path }), str({ max: 20_000 })),
		/** A repository's uncommitted files, as JSON (`Changes`). */
		files: method(obj({ machine: Name, path: Path }), Answer),
		/** What changed since the last commit in one file (`from`: its path before a rename), as JSON (`DiffText`). */
		diff: method(obj({ machine: Name, path: Path, file: Path, from: str({ max: 4_000 }) }), Answer),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["data", "setup"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "scan", "act", "files", "diff"], atLeast: editor },
	},
});

/** `error`: why the settings can't be used; there are then no machines. */
export type Setup = {
	readonly machines: readonly string[];
	readonly groups: Readonly<Record<string, readonly string[]>>;
	readonly error: string;
};

export const ACTIONS = ["pull", "push", "merge", "sync"] as const;
export type Action = (typeof ACTIONS)[number];

export type Repo = {
	readonly path: string;
	readonly remote: string;
	/** Empty on a detached HEAD. */
	readonly branch: string;
	readonly upstream: string;
	/** Commits here and not on GitHub, and the other way round; `null` without an upstream. */
	readonly ahead: number | null;
	readonly behind: number | null;
	/** Tracked files with uncommitted changes, and files git doesn't know. */
	readonly changed: number;
	readonly untracked: number;
	/** A merge or rebase is under way. */
	readonly busy: boolean;
	/** The last commit: its date and subject. */
	readonly last: string;
	/** Why the fetch failed: the counts are then old. */
	readonly error: string;
};
export type Outcome = { readonly code: string; readonly detail: string };

export type ChangeState = "modified" | "added" | "untracked" | "deleted" | "renamed" | "conflict";
/** An uncommitted file by its path in the repository; `from`: the one before a rename, else empty. */
export type Change = { readonly path: string; readonly from: string; readonly state: ChangeState };
export type Changes =
	| { readonly kind: "files"; readonly files: readonly Change[]; readonly more: number }
	| { readonly kind: "unknown" };
export type DiffText =
	| { readonly kind: "diff"; readonly diff: string; readonly cut: boolean }
	| { readonly kind: "secret" | "unknown" };

export type MachineData = { readonly at: string; readonly error: string; readonly repos: readonly Repo[] };
export type Data = Readonly<Record<string, MachineData>>;

export const readData = (text: string): Data => (text === "" ? {} : (JSON.parse(text) as Data));
