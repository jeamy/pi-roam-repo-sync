import type { Outcome, Repo } from "./contract.ts";
import { SEP } from "./script.ts";

const count = (text: string | undefined) => (text === undefined || text === "" ? null : Number(text));

/** Reads the script's lines; throws where its last line is missing, as the answer is then not whole. */
export function parse(output: string): { readonly repos: Repo[]; readonly outcome: Outcome | undefined } {
	const lines = output.split("\n").filter((line) => line !== "");
	if (lines.at(-1) !== "END") throw new Error("The answer ended early.");
	const repos: Repo[] = [];
	let outcome: Outcome | undefined;
	for (const line of lines) {
		const [kind, ...f] = line.split(SEP);
		if (kind === "RESULT") outcome = { code: f[0] ?? "failed", detail: f[1] ?? "" };
		if (kind !== "REPO") continue;
		repos.push({
			path: f[0] ?? "",
			remote: f[1] ?? "",
			branch: f[2] ?? "",
			upstream: f[3] ?? "",
			ahead: count(f[4]),
			behind: count(f[5]),
			changed: count(f[6]) ?? 0,
			untracked: count(f[7]) ?? 0,
			busy: f[8] === "1",
			last: f[9] ?? "",
			error: f[10] ?? "",
		});
	}
	return { repos: repos.sort((a, b) => a.path.localeCompare(b.path)), outcome };
}

/** What two clones of one GitHub repository share, whichever address or SSH alias each was cloned by. */
export function remoteKey(remote: string): string {
	return remote
		.trim()
		.replace(/^.*github\.com[:/]+/, "")
		.replace(/\/+$/, "")
		.replace(/\.git$/, "")
		.toLowerCase();
}
