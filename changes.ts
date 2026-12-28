// A repository's uncommitted files and one file's diff, read from the script's answers.
import type { ChangeState, Changes, DiffText } from "./contract.ts";

const MAX_FILES = 2_000;
export const MAX_DIFF = 700_000;

/** Whether file `path` is one that holds passwords by its name: its changes are never shown. */
export const isSecret = (path: string) => /(^|\/)\.env(\.[^/]*)?$/.test(path);

/** What the script printed between `OK` and `END`; `undefined`: it doesn't know the repository. Throws where cut short. */
function bodyOf(output: string): string | undefined {
	if (output.startsWith("RESULT")) return undefined;
	if (!output.startsWith("OK\n") || !output.endsWith("\nEND\n")) throw new Error("The answer ended early.");
	return output.slice(3, -5);
}

/** `git status --porcelain=v1 -z` read. */
export function parseChanges(output: string): Changes {
	const body = bodyOf(output);
	if (body === undefined) return { kind: "unknown" };
	const files: { path: string; from: string; state: ChangeState }[] = [];
	const parts = body.split("\0");
	for (let index = 0; index < parts.length; index++) {
		const part = parts[index] ?? "";
		if (part === "") continue;
		const codes = part.slice(0, 2);
		// The path a renamed file had follows as a part of its own.
		const from = /[RC]/.test(codes) ? (parts[++index] ?? "") : "";
		files.push({ path: part.slice(3), from, state: stateOf(codes) });
	}
	files.sort((a, b) => a.path.localeCompare(b.path));
	return { kind: "files", files: files.slice(0, MAX_FILES), more: Math.max(0, files.length - MAX_FILES) };
}

function stateOf(codes: string): ChangeState {
	if (codes === "??") return "untracked";
	if (codes.includes("U") || codes === "AA" || codes === "DD") return "conflict";
	if (/[RC]/.test(codes)) return "renamed";
	if (codes.includes("D")) return "deleted";
	return codes.includes("A") ? "added" : "modified";
}

/** One file's diff; the script gives a byte more than `MAX_DIFF` where there is more. */
export function parseFileDiff(output: string): DiffText {
	const body = bodyOf(output);
	if (body === undefined) return { kind: "unknown" };
	const cut = Buffer.byteLength(body) > MAX_DIFF;
	return { kind: "diff", diff: cut ? body.slice(0, body.lastIndexOf("\n") + 1) : body, cut };
}
