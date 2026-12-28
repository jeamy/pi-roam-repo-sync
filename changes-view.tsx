// A repository folded out: each clone's uncommitted files, and the diff of the one clicked right below it.
import { type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import type { Change, Changes, DiffText, Repo, SyncKind } from "./contract.ts";
import { DiffView } from "./diff-view.tsx";
import { messages } from "./messages.ts";
import styles from "./sync.module.css";

type Held = ThingViewProps<typeof SyncKind, ["data"]>["held"];
type Can = NonNullable<Held["can"]["write"]>;
type Asked = Parameters<Can["files"]>[1];

/** The answer to `ask`, asked again whenever `key` changes; the last one stays meanwhile. `null`: it failed. */
function useAnswer<T>(held: Held, key: string, ask: (can: Can, ctx: Asked) => Promise<string>) {
	const action = useAction(held);
	const [answer, setAnswer] = useState<T | null>();
	const load = useEffectEvent(async (isCurrent: () => boolean) => {
		const can = held.can.write;
		if (can === undefined) return;
		const got = await action.overlap((ctx) => ask(can, ctx));
		if (isCurrent()) setAnswer(got.kind === "done" ? (JSON.parse(got.value) as T) : null);
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` says when to ask again.
	useEffect(() => {
		let current = true;
		void load(() => current);
		return () => {
			current = false;
		};
	}, [key]);
	return { answer, error: action.error };
}

type CloneProps = {
	readonly held: Held;
	readonly machine: string;
	readonly repo: Repo;
	/** When the machine was last read: the files are read again with it. */
	readonly at: string;
};

export function CloneChanges({ held, machine, repo, at }: CloneProps) {
	const { t } = useMessages(messages);
	const stamp = `${at} ${JSON.stringify(repo)}`;
	const { answer, error } = useAnswer<Changes>(held, stamp, (can, ctx) =>
		can.files({ machine, path: repo.path }, ctx),
	);
	const [open, setOpen] = useState<string>();
	return (
		<section aria-label={`${machine} ${repo.path}`}>
			<div>
				<strong>{machine}</strong> <span className={styles.quiet}>{repo.path}</span>
			</div>
			{answer === undefined ? (
				<p className={styles.quiet}>{t("loading")}</p>
			) : answer === null ? (
				<p className={styles.error}>
					{t("failed")} {error}
				</p>
			) : answer.kind === "unknown" ? (
				<p className={styles.error}>{t("unknown")}</p>
			) : answer.files.length === 0 ? (
				<p className={styles.quiet}>{t("noChanges")}</p>
			) : (
				<ul className={styles.files}>
					{answer.files.map((file) => (
						<li key={file.path}>
							<button
								aria-expanded={open === file.path}
								className={styles.file}
								onClick={() => setOpen(open === file.path ? undefined : file.path)}
								type="button"
							>
								<span className={styles.state} data-state={file.state}>
									{t(file.state === "conflict" ? "inConflict" : file.state)}
								</span>
								{file.from === "" ? "" : `${file.from} → `}
								{file.path}
							</button>
							{open === file.path ? (
								<FileChanges file={file} held={held} machine={machine} path={repo.path} stamp={stamp} />
							) : null}
						</li>
					))}
				</ul>
			)}
			{answer?.kind === "files" && answer.more > 0 ? (
				<p className={styles.quiet}>
					+{answer.more} {t("moreFiles")}
				</p>
			) : null}
		</section>
	);
}

function FileChanges({
	held,
	machine,
	path,
	file,
	stamp,
}: {
	readonly held: Held;
	readonly machine: string;
	readonly path: string;
	readonly file: Change;
	readonly stamp: string;
}) {
	const { t } = useMessages(messages);
	const { answer, error } = useAnswer<DiffText>(held, stamp, (can, ctx) =>
		can.diff({ machine, path, file: file.path, from: file.from }, ctx),
	);
	return (
		<div className={styles.diffBox}>
			{answer === undefined ? (
				<p className={styles.quiet}>{t("loading")}</p>
			) : answer === null ? (
				<p className={styles.error}>
					{t("failed")} {error}
				</p>
			) : (
				<DiffView heads={false} text={answer} />
			)}
		</div>
	);
}
