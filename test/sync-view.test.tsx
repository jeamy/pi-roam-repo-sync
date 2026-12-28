// The view on page stand-ins: machine choice, the step each clone needs, and "Pull all" asking first.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { type Repo, SyncKind, SyncView } from "../contract.ts";
import { dueOf, groupsOf, isOpen, rowsOf, STALE_MS } from "../rows.ts";
import syncWeb from "../web.tsx";

const GROUPS = { Workspace: ["work"], "UI & Interaction": ["shop-ui"], Archive: ["old-site"] };
const pi = ids.workspace("pi");
const thing = ids.thing("s1", SyncKind);
const repo = (path: string, ahead: number, behind: number): Repo => ({
	...{ path, remote: `git@github.com:me${path}.git`, branch: "main", upstream: "origin/main", ahead, behind },
	...{ changed: 0, untracked: 0, busy: false, last: "", error: "" },
});

function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
let calls: string[];
let stored: ReturnType<typeof standInValue<string>>;
beforeEach(async () => {
	calls = [];
	const data = standInValue<string>(
		JSON.stringify({
			laptop: { at: new Date().toISOString(), error: "", repos: [repo("/one", 2, 0), repo("/two", 1, 1)] },
			desk: { at: new Date().toISOString(), error: "", repos: [repo("/one", 0, 0), repo("/three", 0, 4)] },
		}),
	);
	stored = data;
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing, kind: SyncKind.name, name: "Sync", ticks: ["read", "write"] }],
			},
			serve: [
				standIn(SyncKind, ({ self }) => ({
					data: () => data.watch(self),
					setup: async () => JSON.stringify({ machines: ["laptop", "desk"], groups: GROUPS, error: "" }),
					scan: async (machine) => {
						calls.push(`scan ${machine}`);
						return null;
					},
					act: async ({ machine, action, path }) => {
						calls.push(`${action} ${machine} ${path}`);
						return JSON.stringify({ code: action === "sync" ? "pushed" : "pulled", detail: "" });
					},
					files: async ({ machine, path }) => {
						calls.push(`files ${machine} ${path}`);
						const files = machine === "laptop" ? [{ path: "src/a.ts", from: "", state: "modified" }] : [];
						return JSON.stringify({ kind: "files", files, more: 0 });
					},
					diff: async ({ machine, path, file }) => {
						calls.push(`diff ${machine} ${path} ${file}`);
						const diff =
							"diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-old\n+fresh\n";
						return JSON.stringify({ kind: "diff", cut: false, diff });
					},
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "jeamy.repo-sync", facet: syncWeb }],
			address: `/w/${pi}/t/${thing}?view=${SyncView}`,
		},
		context,
	);
	page.render(<Page />);
});
afterEach(() => page.close(context));

const button = (name: RegExp) => page.screen.findByRole("button", { name });
const settled = async (count: number) => {
	for (let i = 0; i < 100 && calls.length < count; i++) await new Promise((resolve) => setTimeout(resolve, 10));
};

it("offers push, merge and pull where each is needed, and scans only the machine chosen", async () => {
	await button(/^Push$/);
	await button(/^Merge$/);
	await button(/^Pull$/);
	(await button(/^desk$/)).click();
	await page.screen.findByText("three");
	(await button(/Check GitHub|GitHub prüfen/)).click();
	await settled(1);
	assert.deepEqual(calls, ["scan desk"]);
	assert.equal(page.screen.queryByText("two"), null);
	assert.deepEqual(page.errors, []);
});

it("folds a repository out to its files on each machine, and a file to its diff", async () => {
	(await button(/^▸? ?one$/)).click();
	const file = await button(/src\/a\.ts/);
	await page.screen.findByText(/No uncommitted changes|Keine nicht committeten/);
	// The stand-ins' StrictMode replays each mount, so each is asked for twice.
	assert.deepEqual([...new Set(calls)].sort(), ["files desk /one", "files laptop /one"]);
	const before = calls.length;
	file.click();
	await settled(before + 1);
	assert.equal(calls[before], "diff laptop /one src/a.ts");
	for (let i = 0; i < 100 && document.querySelector('[data-diff="add"]') === null; i++)
		await new Promise((resolve) => setTimeout(resolve, 10));
	assert.match(document.querySelector('[data-diff="add"]')?.textContent ?? "", /fresh$/);
	(await button(/^▾? ?one$/)).click();
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.equal(page.screen.queryByRole("button", { name: /src\/a\.ts/ }), null);
	assert.deepEqual(page.errors, []);
});

it("syncs both machines, the first again at the end", async () => {
	(await button(/Sync all|Alle abgleichen/)).click();
	await settled(3);
	assert.deepEqual(calls, ["sync laptop /one", "sync desk /one", "sync laptop /one"]);
});

it("asks before pulling all", async () => {
	(await button(/Pull all|Alle pullen/)).click();
	const yes = await button(/Yes, do it|Ja, ausführen/);
	assert.deepEqual(calls, []);
	yes.click();
	await settled(1);
	assert.deepEqual(calls, ["pull desk /three"]);
});

it("checks by itself only what is old, and only once where it stays old", async () => {
	await button(/^Push$/);
	assert.deepEqual(calls, []);
	stored.set(JSON.stringify({ laptop: { at: "2020-01-01T00:00:00Z", error: "", repos: [] } }));
	const again = async () => {
		page.screen.getByRole("table").ownerDocument.dispatchEvent(new Event("visibilitychange"));
		await new Promise((resolve) => setTimeout(resolve, 50));
	};
	await page.screen.findByText(/Nothing to show|Nichts anzuzeigen/);
	await again();
	await again();
	assert.deepEqual(calls.sort(), ["scan desk", "scan laptop"]);
});

it("takes a repository with untracked files only as one where something is to do", () => {
	assert.equal(isOpen(repo("/one", 0, 0)), false);
	assert.equal(isOpen({ ...repo("/one", 0, 0), untracked: 1 }), true);
});

it("counts a machine as due by its last read or last try, whichever is later", () => {
	const now = Date.parse("2026-12-26T12:00:00Z");
	const read = (ago: number) => ({ a: { at: new Date(now - ago).toISOString(), error: "", repos: [] } });
	assert.deepEqual(dueOf(read(STALE_MS - 1), ["a"], new Map(), now), []);
	assert.deepEqual(dueOf(read(STALE_MS), ["a"], new Map(), now), ["a"]);
	assert.deepEqual(dueOf(read(STALE_MS), ["a"], new Map([["a", now - 1000]]), now), []);
	assert.deepEqual(dueOf({}, ["a"], new Map(), now), ["a"]);
});

it("groups by the clone's folder, the rest at the end, and folds a group in", async () => {
	const at = new Date().toISOString();
	const repos = [repo("/zz", 0, 0), repo("/work/shop-ui", 0, 0), repo("/work", 0, 0), repo("/x/Old-Site", 0, 0)];
	const data = { laptop: { at, error: "", repos }, desk: { at, error: "", repos: [] } };
	assert.deepEqual(
		groupsOf(rowsOf(data, ["laptop"]), GROUPS).map(({ title, rows }) => [title, rows.map((row) => row.name)]),
		[
			["Workspace", ["work"]],
			["UI & Interaction", ["shop-ui"]],
			["Archive", ["old-site"]],
			[undefined, ["zz"]],
		],
	);
	stored.set(JSON.stringify(data));
	await page.screen.findByText("shop-ui");
	(await button(/UI & Interaction/)).click();
	await button(/▸ UI & Interaction \(1\)/);
	assert.equal(page.screen.queryByText("shop-ui"), null);
	await page.screen.findByText("zz");
	assert.deepEqual(page.errors, []);
});
