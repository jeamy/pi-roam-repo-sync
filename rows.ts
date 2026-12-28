import type { Action, Data, Repo, Setup } from "./contract.ts";
import { remoteKey } from "./parse.ts";

/** A GitHub repository with its clones on each machine shown. */
export type Row = {
	readonly key: string;
	readonly name: string;
	readonly clones: Readonly<Record<string, readonly Repo[]>>;
};

export function rowsOf(data: Data, machines: readonly string[]): Row[] {
	const rows = new Map<string, Record<string, Repo[]>>();
	for (const machine of machines)
		for (const repo of data[machine]?.repos ?? []) {
			const key = remoteKey(repo.remote);
			const clones = rows.get(key) ?? {};
			rows.set(key, clones);
			clones[machine] = [...(clones[machine] ?? []), repo];
		}
	return [...rows]
		.map(([key, clones]) => ({ key, name: key.split("/").at(-1) ?? key, clones }))
		.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

/** The one step that brings a clone and GitHub together, if any. */
export function nextStep(repo: Repo): Exclude<Action, "sync"> | undefined {
	if (repo.busy || repo.ahead === null || repo.behind === null) return undefined;
	if (repo.ahead > 0 && repo.behind > 0) return "merge";
	if (repo.behind > 0) return "pull";
	return repo.ahead > 0 ? "push" : undefined;
}

export const isOpen = (repo: Repo) =>
	nextStep(repo) !== undefined ||
	repo.changed > 0 ||
	repo.untracked > 0 ||
	repo.busy ||
	repo.error !== "" ||
	repo.ahead === null;

/** The clones "Sync all" works on: one on each machine, on the same branch, with a step to take. */
export function pairOf(row: Row, machines: readonly string[]): readonly { machine: string; repo: Repo }[] | undefined {
	if (machines.length < 2) return undefined;
	const pair = machines.flatMap((machine) => {
		const repo = row.clones[machine]?.length === 1 ? row.clones[machine][0] : undefined;
		return repo === undefined ? [] : [{ machine, repo }];
	});
	if (pair.length !== machines.length || new Set(pair.map((p) => p.repo.branch)).size !== 1) return undefined;
	const steps = pair.map((p) => nextStep(p.repo));
	return steps.some((step) => step !== undefined) && !steps.includes("merge") ? pair : undefined;
}

/** How old a machine's state may get before an open page reads it again by itself. */
export const STALE_MS = 15 * 60_000;

/** The machines last read, and last asked for (`asked`), `STALE_MS` ago or longer. */
export function dueOf(
	data: Data,
	machines: readonly string[],
	asked: ReadonlyMap<string, number>,
	now: number,
): string[] {
	return machines.filter((machine) => {
		const at = Date.parse(data[machine]?.at ?? "");
		return now - Math.max(Number.isNaN(at) ? 0 : at, asked.get(machine) ?? 0) >= STALE_MS;
	});
}

type Groups = Setup["groups"];

/**
 * The rows by the groups an owner set, in their order, then those of none (`title` undefined); no group is empty. A name
 * is a clone's folder or the repository's.
 */
export function groupsOf(
	rows: readonly Row[],
	titles: Groups,
): { readonly title: string | undefined; readonly rows: readonly Row[] }[] {
	const groupOf = new Map(
		Object.entries(titles).flatMap(([title, names]) => names.map((name) => [name.toLowerCase(), title] as const)),
	);
	const groups = new Map<string | undefined, Row[]>([...Object.keys(titles), undefined].map((title) => [title, []]));
	for (const row of rows) {
		const folders = Object.values(row.clones).flatMap((clones) =>
			clones.map((repo) => repo.path.split("/").at(-1) ?? ""),
		);
		const title = [row.name, ...folders].map((name) => groupOf.get(name.toLowerCase())).find((found) => found);
		groups.get(title)?.push(row);
	}
	return [...groups].filter(([, found]) => found.length > 0).map(([title, found]) => ({ title, rows: found }));
}
