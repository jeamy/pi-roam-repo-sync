import { defineFacet, str } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { isSecret, MAX_DIFF, parseChanges, parseFileDiff } from "./changes.ts";
import { type Machine, readConfig, setupOf } from "./config.ts";
import { ACTIONS, type Data, type MachineData, type Outcome, readData, SyncKind } from "./contract.ts";
import { parse } from "./parse.ts";
import { repoSyncPlugin } from "./plugin.ts";
import { runOn } from "./run.ts";

const Stored = repoSyncPlugin.thingValue(SyncKind, "data", { version: 1, schema: str(), empty: "" });

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 1_000);

/** Repositories an action runs on now: one at a time each. */
const working = new Set<string>();

/** The scans under way by machine: a second page asking meanwhile gets the same one, as two fetches would collide. */
const scans = new Map<string, Promise<string>>();
function scanOn(machine: Machine): Promise<string> {
	const running = scans.get(machine.name);
	if (running !== undefined) return running;
	const scan = runOn(machine, ["scan", ...machine.roots]).finally(() => scans.delete(machine.name));
	scans.set(machine.name, scan);
	return scan;
}

export default defineFacet((host) =>
	thingServer(host, SyncKind, {
		values: [Stored],
		implement: ({ thing, self }) => {
			const stored = Stored.at(self, thing);
			const machineOf = async (name: string) =>
				(await readConfig()).machines.find((machine) => machine.name === name);
			const change = (text: string, name: string, to: (last: MachineData | undefined) => MachineData) => {
				const data: Data = readData(text);
				return JSON.stringify({ ...data, [name]: to(data[name]) });
			};
			return {
				data: () => stored.value,
				setup: async () => JSON.stringify(await setupOf()),
				scan: async (name, ctx) => {
					const machine = await machineOf(name);
					if (machine === undefined) return null;
					const at = new Date().toISOString();
					let next: MachineData | undefined;
					let error = "";
					try {
						next = { at, error, repos: parse(await scanOn(machine)).repos };
					} catch (thrown) {
						error = wordsOf(thrown);
					}
					// A machine that can't be reached keeps what was last read of it.
					stored.update(
						(text) =>
							change(text, name, (last) => next ?? { at: last?.at ?? "", repos: last?.repos ?? [], error }),
						ctx,
					);
					return null;
				},
				act: async ({ machine: name, action, path }, ctx) => {
					const answer = (outcome: Outcome) => JSON.stringify(outcome);
					const machine = await machineOf(name);
					if (machine === undefined || !ACTIONS.some((known) => known === action))
						return answer({ code: "unknown", detail: name });
					const key = `${name}:${path}`;
					if (working.has(key)) return answer({ code: "busy", detail: "" });
					working.add(key);
					try {
						const { repos, outcome } = parse(await runOn(machine, ["act", action, path, ...machine.roots]));
						const repo = repos[0];
						if (repo !== undefined)
							stored.update(
								(text) =>
									change(text, name, (last) => ({
										at: last?.at ?? "",
										error: last?.error ?? "",
										repos: (last?.repos ?? []).map((old) => (old.path === repo.path ? repo : old)),
									})),
								ctx,
							);
						return answer(outcome ?? { code: "failed", detail: "" });
					} catch (thrown) {
						return answer({ code: "failed", detail: wordsOf(thrown) });
					} finally {
						working.delete(key);
					}
				},
				files: async ({ machine: name, path }) => {
					const machine = await machineOf(name);
					if (machine === undefined) return JSON.stringify({ kind: "unknown" });
					return JSON.stringify(parseChanges(await runOn(machine, ["files", path, ...machine.roots], 60_000)));
				},
				diff: async ({ machine: name, path, file, from }) => {
					const machine = await machineOf(name);
					if (machine === undefined) return JSON.stringify({ kind: "unknown" });
					if (isSecret(file) || isSecret(from)) return JSON.stringify({ kind: "secret" });
					const args = ["diff", path, file, from, String(MAX_DIFF + 1), ...machine.roots];
					return JSON.stringify(parseFileDiff(await runOn(machine, args, 60_000)));
				},
			};
		},
	}),
);
