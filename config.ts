// The machines and folders whose repositories are shown, and the groups they are listed in, from a file only the owner of
// this Pi can write. Without the file: this machine and the usual folders for projects.
import { readFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import type { Setup } from "./contract.ts";

export type Machine = {
	readonly name: string;
	/** Its own `hostname`: where Pi runs on it, the script runs directly, so one file serves every machine. */
	readonly hostname?: string;
	/** The host in the server user's `~/.ssh/config` it is reached over from another machine; none: Pi's own. */
	readonly ssh?: string;
	/** Repositories are found right in a folder or one level below it; `~/` is the home folder there. */
	readonly roots: readonly string[];
};
export type Config = {
	readonly machines: readonly Machine[];
	/** Folder or repository names by the title of their group. */
	readonly groups: Readonly<Record<string, readonly string[]>>;
};

export const CONFIG_FILE = join(
	process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"),
	"pi-roam-plugins",
	"repo-sync.json",
);

const USUAL = ["programming", "programme", "projects", "projekte", "code", "dev", "src", "repos", "git"];
const usual = (): Config => ({
	machines: [{ name: hostname(), roots: USUAL.map((name) => `~/${name}`) }],
	groups: {},
});

/** The file's settings, or the usual ones where it isn't there. Throws in words where it can't be used. */
export async function readConfig(file = CONFIG_FILE): Promise<Config> {
	try {
		return parseConfig(await readFile(file, "utf8"), file);
	} catch (error) {
		if ((error as { code?: string }).code === "ENOENT") return usual();
		throw error;
	}
}

const isTexts = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((each) => typeof each === "string" && each !== "");

export function parseConfig(text: string, file: string): Config {
	const wrong = (why: string) => new Error(`${file}: ${why}`);
	let read: { machines?: unknown; groups?: unknown };
	try {
		read = JSON.parse(text) ?? {};
	} catch {
		throw wrong("no valid JSON");
	}
	const { machines = usual().machines, groups = {} } = read;
	if (!Array.isArray(machines) || machines.length === 0) throw wrong('"machines" must be a list with an entry');
	const named = new Set<string>();
	const checked = machines.map((each: Record<string, unknown>, at): Machine => {
		const { name, hostname, ssh, roots } = each ?? {};
		if (typeof name !== "string" || name === "" || name.length > 100) throw wrong(`machines[${at}].name is missing`);
		if (named.has(name)) throw wrong(`two machines are named ${name}`);
		named.add(name);
		if (hostname !== undefined && typeof hostname !== "string") throw wrong(`machines[${at}].hostname is no text`);
		// It is handed to ssh as an argument: never an option.
		if (ssh !== undefined && (typeof ssh !== "string" || !/^[\w.][\w.@:-]*$/.test(ssh)))
			throw wrong(`machines[${at}].ssh is no host`);
		if (!isTexts(roots) || roots.length === 0 || !roots.every((root) => /^(~\/|\/)/.test(root)))
			throw wrong(`machines[${at}].roots must list full paths or ones from ~/`);
		return { name, roots, ...(hostname === undefined ? {} : { hostname }), ...(ssh === undefined ? {} : { ssh }) };
	});
	if (typeof groups !== "object" || groups === null || !Object.values(groups).every(isTexts))
		throw wrong('"groups" must give each title a list of names');
	return { machines: checked, groups: groups as Config["groups"] };
}

/** What the page needs of the settings: no address, no folder. */
export async function setupOf(file?: string): Promise<Setup> {
	try {
		const { machines, groups } = await readConfig(file);
		return { machines: machines.map(({ name }) => name), groups, error: "" };
	} catch (error) {
		return { machines: [], groups: {}, error: error instanceof Error ? error.message : String(error) };
	}
}
