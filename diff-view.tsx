// A diff on the page: each file's lines with their numbers before and after, on a fill by their sign, their code in
// the file's language. The two sides are colored apart, so a comment opened on one never colors the other's lines.

import { CodeLines, type ShownLines, useCodeColors, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import type { DiffText } from "./contract.ts";
import { type DiffFile, type DiffLine, parseDiff } from "./diff.ts";
import { languageOf } from "./language.ts";
import { messages } from "./messages.ts";
import styles from "./sync.module.css";

/** `text`'s files; `heads`: each under its path. */
export function DiffView({ text, heads }: { readonly text: DiffText; readonly heads: boolean }) {
	const { t } = useMessages(messages);
	const diff = text.kind === "diff" ? text.diff : "";
	const files = useMemo(() => parseDiff(diff), [diff]);
	if (text.kind !== "diff") return <p>{t(text.kind)}</p>;
	if (files.length === 0) return <p>{t("clean")}</p>;
	return (
		<>
			{files.map((file) => (
				<div key={file.path}>
					{heads ? <h4 className={styles.fileHead}>{file.path}</h4> : null}
					<FileDiff file={file} />
				</div>
			))}
			{text.cut ? <p>{t("cut")}</p> : null}
		</>
	);
}

type Side = { readonly code: string; readonly at: ReadonlyMap<number, number> };

/** The code of `lines` on one side, and where each of its lines is in it. */
function sideOf(lines: readonly DiffLine[], side: "old" | "new"): Side {
	const code: string[] = [];
	const at = new Map<number, number>();
	lines.forEach((line, index) => {
		if (line[side] !== undefined) at.set(index, code.push(line.text) - 1);
	});
	return { code: code.join("\n"), at };
}

/** The lines of `side` among the diff's lines `shown`. */
function shownOf(side: Side, shown: ShownLines | undefined): ShownLines | undefined {
	if (shown === undefined) return undefined;
	const found: number[] = [];
	for (let index = shown.from; index < shown.to; index++) {
		const at = side.at.get(index);
		if (at !== undefined) found.push(at);
	}
	return { from: found[0] ?? 0, to: (found.at(-1) ?? -1) + 1 };
}

function FileDiff({ file }: { readonly file: DiffFile }) {
	const { lines } = file;
	const language = languageOf(file.path);
	const [shown, setShown] = useState<ShownLines>();
	const before = useMemo(() => sideOf(lines, "old"), [lines]);
	const after = useMemo(() => sideOf(lines, "new"), [lines]);
	const old = useCodeColors(before.code, language, shownOf(before, shown));
	const added = useCodeColors(after.code, language, shownOf(after, shown));
	const texts = useMemo(() => lines.map(({ text }) => text), [lines]);
	const colors = useMemo(() => {
		const from = shown?.from ?? 0;
		const merged: (typeof old.lines)[number][] = [];
		for (let index = from; index < lines.length; index++) {
			const now = after.at.get(index);
			const then = before.at.get(index);
			const tokens =
				now !== undefined
					? added.lines[now - added.from]
					: then !== undefined
						? old.lines[then - old.from]
						: [{ content: texts[index] ?? "" }];
			if (tokens === undefined) break;
			merged.push(tokens);
		}
		return { from, lines: merged };
	}, [shown, lines, texts, before, after, old, added]);
	const line = useCallback(
		(index: number, content: ReactNode) => {
			const each = lines[index];
			return (
				<span className={styles.diffLine} data-diff={each?.kind}>
					<span aria-hidden="true" className={styles.numbers}>
						<span>{each?.old}</span>
						<span>{each?.new}</span>
						<span>{each?.kind === "add" ? "+" : each?.kind === "remove" ? "-" : ""}</span>
					</span>
					{content}
				</span>
			);
		},
		[lines],
	);
	return (
		<pre className={styles.diff} data-selectable="">
			<CodeLines colors={colors} line={line} lines={texts} onShown={setShown} />
		</pre>
	);
}
