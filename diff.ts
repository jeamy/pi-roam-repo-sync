// A `git diff`'s text read into its files and lines. Plain data.

export type DiffLine = {
	readonly kind: "add" | "remove" | "same" | "hunk" | "note";
	readonly text: string;
	/** Its line number before and after the change. */
	readonly old?: number;
	readonly new?: number;
};
export type DiffFile = { readonly path: string; readonly lines: readonly DiffLine[] };

/** A `git diff`'s text by file. */
export function parseDiff(text: string): readonly DiffFile[] {
	const files: { path: string; lines: DiffLine[] }[] = [];
	let file: { path: string; lines: DiffLine[] } | undefined;
	let old = 0;
	let added = 0;
	// The hunk's lines still to come on each side: within a hunk, `--- x` is a removed line, not a head.
	let oldLeft = 0;
	let newLeft = 0;
	const lines = text.split("\n");
	if (lines.at(-1) === "") lines.pop();
	for (const line of lines) {
		if (file !== undefined && (oldLeft > 0 || newLeft > 0)) {
			const code = line.slice(1);
			if (line.startsWith("+")) {
				file.lines.push({ kind: "add", text: code, new: added++ });
				newLeft--;
			} else if (line.startsWith("-")) {
				file.lines.push({ kind: "remove", text: code, old: old++ });
				oldLeft--;
			} else if (line.startsWith("\\")) {
				file.lines.push({ kind: "note", text: line });
			} else {
				file.lines.push({ kind: "same", text: code, old: old++, new: added++ });
				oldLeft--;
				newLeft--;
			}
			continue;
		}
		if (line.startsWith("diff --git ")) {
			file = { path: / b\/(.*)$/.exec(line)?.[1] ?? line, lines: [] };
			files.push(file);
			continue;
		}
		if (file === undefined) continue;
		const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
		if (hunk !== null) {
			old = Number(hunk[1]);
			oldLeft = Number(hunk[2] ?? 1);
			added = Number(hunk[3]);
			newLeft = Number(hunk[4] ?? 1);
			file.lines.push({ kind: "hunk", text: line });
		} else if (line.startsWith("+++ b/") || line.startsWith("--- a/")) {
			// Git ends a name holding a space with a tab here.
			file.path = line.slice(6).replace(/\t$/, "");
		} else if (!/^(index |--- |\+\+\+ )/.test(line)) file.lines.push({ kind: "note", text: line });
	}
	return files;
}
