// The repositories against GitHub: a row per repository, a column per machine chosen, and the step each clone needs.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	FolderIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { Fragment, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { CloneChanges } from "./changes-view.tsx";
import { type Action, type Outcome, type Repo, readData, type Setup, SyncKind, SyncView } from "./contract.ts";
import { messages } from "./messages.ts";
import { dueOf, groupsOf, isOpen, nextStep, pairOf, type Row, rowsOf } from "./rows.ts";
import styles from "./sync.module.css";

export default defineFacet((_host, self) => {
	thingPage(self, SyncKind, {
		title: messages.message("kindTitle"),
		icon: FolderIcon,
		views: [{ id: SyncView, title: messages.message("view"), area: "main", component: Screen, read: ["data"] }],
	});
	self.contribute(Translations, messages.translations);
});

type Props = ThingViewProps<typeof SyncKind, ["data"]>;
type Target = { readonly machine: string; readonly repo: Repo };
type Bulk = { readonly action: "pull" | "push"; readonly targets: readonly Target[] };

/** How often the page looks whether a machine is due (`dueOf`). */
const LOOK_MS = 30_000;
const DONE = ["pulled", "pushed", "merged", "nothing"];
const keyOf = (machine: string, path: string) => `${machine}:${path}`;

/** The list, once the settings are read. */
function Screen({ held }: Props) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [setup, setSetup] = useState<Setup>();
	const may = held.can.read;
	const load = useEffectEvent(async () => {
		if (may === undefined) return;
		const answer = await action.overlap((ctx) => may.setup("", ctx));
		if (answer.kind === "done") setSetup(JSON.parse(answer.value) as Setup);
	});
	useEffect(() => void load(), []);
	if (setup === undefined) return <ErrorLine text={action.error} />;
	if (setup.error !== "")
		return (
			<p className={styles.error} role="alert">
				{t("badSetup")} {setup.error}
			</p>
		);
	return <Repositories held={held} setup={setup} />;
}

function Repositories({ held, setup }: Pick<Props, "held"> & { readonly setup: Setup }) {
	const names = setup.machines;
	const text = held.data.data;
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [chosen, setChosen] = useState<string>();
	const [search, setSearch] = useState("");
	const [onlyOpen, setOnlyOpen] = useState(false);
	const [scanning, setScanning] = useState(false);
	const [working, setWorking] = useState<ReadonlySet<string>>(new Set());
	const [outcomes, setOutcomes] = useState<ReadonlyMap<string, Outcome>>(new Map());
	const [bulk, setBulk] = useState<Bulk>();
	/** The groups folded in, by title. */
	const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
	const toggle = (title: string) =>
		setClosed((last) =>
			last.has(title) ? new Set([...last].filter((other) => other !== title)) : new Set(last).add(title),
		);
	/** The repositories folded out, by key. */
	const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
	const toggleRepo = (key: string) =>
		setOpened((last) =>
			last.has(key) ? new Set([...last].filter((other) => other !== key)) : new Set(last).add(key),
		);
	const data = useMemo(() => readData(text), [text]);
	const machines = chosen === undefined ? names : [chosen];
	const may = held.can.write;
	const quiet = scanning || working.size > 0;
	const rows = rowsOf(data, machines).filter(
		(row) =>
			row.key.includes(search.trim().toLowerCase()) &&
			(!onlyOpen || Object.values(row.clones).some((clones) => clones.some(isOpen))),
	);
	const all = rows.flatMap((row) =>
		machines.flatMap((machine) => (row.clones[machine] ?? []).map((repo) => ({ machine, repo }))),
	);
	const wanting = (step: "pull" | "push") => all.filter(({ repo }) => nextStep(repo) === step);

	/** When this page last asked for each machine: one that can't be reached isn't asked again at every look. */
	const asked = useRef(new Map<string, number>());
	const scan = async (which: readonly string[]) => {
		if (may === undefined) return;
		setScanning(true);
		for (const machine of which) asked.current.set(machine, Date.now());
		await Promise.all(which.map((machine) => action.overlap((ctx) => may.scan(machine, ctx))));
		setScanning(false);
	};

	const look = useEffectEvent(() => {
		if (may === undefined || quiet || bulk !== undefined || document.visibilityState !== "visible") return;
		const due = dueOf(data, machines, asked.current, Date.now());
		if (due.length > 0) void scan(due);
	});
	useEffect(() => {
		look();
		const timer = setInterval(() => look(), LOOK_MS);
		const onVisible = () => look();
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, []);

	/** Runs one step; answers whether it went well. */
	const act = async (what: Action, { machine, repo }: Target): Promise<boolean> => {
		if (may === undefined) return false;
		const key = keyOf(machine, repo.path);
		setWorking((last) => new Set(last).add(key));
		const answer = await action.overlap((ctx) => may.act({ machine, action: what, path: repo.path }, ctx));
		setWorking((last) => new Set([...last].filter((other) => other !== key)));
		if (answer.kind !== "done") return false;
		const outcome = JSON.parse(answer.value) as Outcome;
		setOutcomes((last) => (outcome.code === "nothing" && last.has(key) ? last : new Map(last).set(key, outcome)));
		return DONE.includes(outcome.code);
	};

	/** All but the last again at the end: what a later one pushed is new to them. */
	const syncPair = async (pair: readonly Target[]) => {
		for (const target of [...pair, ...pair.slice(0, -1)]) if (!(await act("sync", target))) return;
	};

	const runBulk = async ({ action: what, targets }: Bulk) => {
		setBulk(undefined);
		const left = [...targets];
		const next = async () => {
			for (let target = left.shift(); target !== undefined; target = left.shift()) await act(what, target);
		};
		await Promise.all([next(), next(), next()]);
	};

	return (
		<div className={styles.sync}>
			<div className={styles.bar}>
				{(names.length < 2 ? [] : [...names, undefined]).map((name) => (
					<button
						aria-pressed={chosen === name}
						key={name ?? ""}
						onClick={() => {
							setChosen(name);
							setBulk(undefined);
						}}
						type="button"
					>
						{name ?? t("both")}
					</button>
				))}
				{may === undefined ? null : (
					<>
						<button
							disabled={quiet}
							onClick={() => {
								setOutcomes(new Map());
								void scan(machines);
							}}
							type="button"
						>
							{scanning ? t("refreshing") : t("refresh")}
						</button>
						{(["pull", "push"] as const).map((step) => {
							const targets = wanting(step);
							return targets.length === 0 ? null : (
								<button
									disabled={quiet}
									key={step}
									onClick={() => setBulk({ action: step, targets })}
									type="button"
								>
									{t(step === "pull" ? "pullAll" : "pushAll")} ({targets.length})
								</button>
							);
						})}
					</>
				)}
				<input
					aria-label={t("search")}
					className={styles.search}
					onChange={(event) => setSearch(event.target.value)}
					placeholder={t("search")}
					value={search}
				/>
				<label>
					<input checked={onlyOpen} onChange={(event) => setOnlyOpen(event.target.checked)} type="checkbox" />{" "}
					{t("onlyOpen")}
				</label>
			</div>
			{bulk === undefined ? null : (
				<div className={styles.bar} role="alert">
					<span>
						{t(bulk.action === "pull" ? "pullAll" : "pushAll")}:{" "}
						{bulk.targets.map(({ machine, repo }) => `${repo.path.split("/").at(-1)} (${machine})`).join(", ")}
					</span>
					<button className={styles.act} disabled={quiet} onClick={() => void runBulk(bulk)} type="button">
						{t("confirm")}
					</button>
					<button onClick={() => setBulk(undefined)} type="button">
						{t("cancel")}
					</button>
				</div>
			)}
			<ErrorLine text={action.error} />
			<table className={styles.table}>
				<thead>
					<tr>
						<th>{t("repository")}</th>
						{machines.map((machine) => {
							const read = data[machine];
							return (
								<th key={machine}>
									{machine}{" "}
									<small className={styles.quiet}>
										{read === undefined || read.at === ""
											? t("never")
											: `${t("asOf")} ${new Date(read.at).toLocaleString()}`}
									</small>
									{read === undefined || read.error === "" ? null : (
										<div className={styles.error}>{read.error}</div>
									)}
								</th>
							);
						})}
					</tr>
				</thead>
				{groupsOf(rows, setup.groups).map(({ title, rows: inGroup }) => (
					<tbody key={title ?? ""}>
						<tr>
							<th className={styles.group} colSpan={machines.length + 1} scope="rowgroup">
								<button
									aria-expanded={!closed.has(title ?? "")}
									onClick={() => toggle(title ?? "")}
									type="button"
								>
									{closed.has(title ?? "") ? "▸" : "▾"} {title ?? t("other")} ({inGroup.length})
								</button>
							</th>
						</tr>
						{(closed.has(title ?? "") ? [] : inGroup).map((row) => (
							<Fragment key={row.key}>
								<RepoRow
									act={(what, target) => void act(what, target)}
									machines={machines}
									may={may !== undefined && !scanning}
									onToggle={may === undefined ? undefined : () => toggleRepo(row.key)}
									open={opened.has(row.key)}
									outcomes={outcomes}
									row={row}
									syncPair={(pair) => void syncPair(pair)}
									working={working}
								/>
								{may !== undefined && opened.has(row.key) ? (
									<tr>
										<td className={styles.changes} colSpan={machines.length + 1}>
											{machines.flatMap((machine) =>
												(row.clones[machine] ?? []).map((repo) => (
													<CloneChanges
														at={data[machine]?.at ?? ""}
														held={held}
														key={keyOf(machine, repo.path)}
														machine={machine}
														repo={repo}
													/>
												)),
											)}
										</td>
									</tr>
								) : null}
							</Fragment>
						))}
					</tbody>
				))}
			</table>
			{rows.length === 0 ? <p className={styles.quiet}>{t("empty")}</p> : null}
		</div>
	);
}

type RowProps = {
	readonly row: Row;
	readonly machines: readonly string[];
	readonly may: boolean;
	readonly open: boolean;
	/** Folds the changed files out and in; `undefined`: the reader may not see them. */
	readonly onToggle: (() => void) | undefined;
	readonly working: ReadonlySet<string>;
	readonly outcomes: ReadonlyMap<string, Outcome>;
	readonly act: (what: Action, target: Target) => void;
	readonly syncPair: (pair: readonly Target[]) => void;
};

function RepoRow({ row, machines, may, open, onToggle, working, outcomes, act, syncPair }: RowProps) {
	const { t } = useMessages(messages);
	const pair = pairOf(row, machines);
	const pairWorks = pair?.some(({ machine, repo }) => working.has(keyOf(machine, repo.path)));
	return (
		<tr>
			<td title={row.key}>
				{onToggle === undefined ? (
					row.name
				) : (
					<button aria-expanded={open} className={styles.name} onClick={onToggle} type="button">
						<span aria-hidden="true">{open ? "▾" : "▸"}</span> <span>{row.name}</span>
					</button>
				)}{" "}
				{may && pair !== undefined ? (
					<button className={styles.act} disabled={pairWorks} onClick={() => syncPair(pair)} type="button">
						{t("sync")}
					</button>
				) : null}
			</td>
			{machines.map((machine) => (
				<td key={machine}>
					{row.clones[machine] === undefined ? <span className={styles.quiet}>{t("missing")}</span> : null}
					{(row.clones[machine] ?? []).map((repo) => (
						<Clone
							key={repo.path}
							may={may}
							onStep={(step) => act(step, { machine, repo })}
							outcome={outcomes.get(keyOf(machine, repo.path))}
							repo={repo}
							works={working.has(keyOf(machine, repo.path))}
						/>
					))}
				</td>
			))}
		</tr>
	);
}

function Clone({
	repo,
	may,
	works,
	outcome,
	onStep,
}: {
	readonly repo: Repo;
	readonly may: boolean;
	readonly works: boolean;
	readonly outcome: Outcome | undefined;
	readonly onStep: (step: Action) => void;
}) {
	const { t } = useMessages(messages);
	const step = nextStep(repo);
	return (
		<div className={styles.clone} title={`${repo.path}\n${repo.last}`}>
			<span className={styles.quiet}>{repo.branch || "HEAD"}</span>
			{repo.ahead === null || repo.behind === null ? (
				<span className={styles.quiet}>{t("noUpstream")}</span>
			) : step === undefined && !repo.busy ? (
				repo.error === "" ? (
					<span className={styles.good}>{t("current")}</span>
				) : null
			) : (
				<span className={styles.open}>
					{repo.behind > 0 ? `↓${repo.behind} ` : ""}
					{repo.ahead > 0 ? `↑${repo.ahead}` : ""}
				</span>
			)}
			{repo.changed > 0 ? (
				<span className={styles.open}>
					{repo.changed} {t("changed")}
				</span>
			) : null}
			{repo.untracked > 0 ? (
				<span className={styles.quiet}>
					{repo.untracked} {t("untracked")}
				</span>
			) : null}
			{repo.busy ? <span className={styles.error}>{t("inProgress")}</span> : null}
			{repo.error === "" ? null : (
				<span className={styles.error} title={repo.error}>
					{t("offline")}
				</span>
			)}
			{works ? (
				<span className={styles.quiet}>{t("working")}</span>
			) : may && step !== undefined ? (
				<button className={styles.act} onClick={() => onStep(step)} type="button">
					{t(step)}
				</button>
			) : null}
			{outcome === undefined || works ? null : <Result outcome={outcome} />}
		</div>
	);
}

const CODES = [
	...["pulled", "pushed", "merged", "nothing", "diverged", "dirty", "conflict", "stuck", "busy", "no_upstream"],
	...["unknown", "failed"],
] as readonly string[] as readonly (
	| "pulled"
	| "pushed"
	| "merged"
	| "nothing"
	| "diverged"
	| "dirty"
	| "conflict"
	| "stuck"
	| "busy"
	| "no_upstream"
	| "unknown"
	| "failed"
)[];

function Result({ outcome }: { readonly outcome: Outcome }) {
	const { t } = useMessages(messages);
	return (
		<small className={`${styles.note} ${DONE.includes(outcome.code) ? styles.good : styles.error}`}>
			{t(CODES.find((code) => code === outcome.code) ?? "failed")} {outcome.detail}
		</small>
	);
}
