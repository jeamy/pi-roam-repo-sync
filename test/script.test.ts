// The script on real repositories in a temporary folder: a stand-in "GitHub" is a bare repository on disk.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { parse, remoteKey } from "../parse.ts";
import { runOn } from "../run.ts";

let base: string;
const git = (repo: string, ...args: string[]) =>
	execFileSync("git", ["-C", join(base, repo), "-c", "user.name=T", "-c", "user.email=t@t", ...args], {
		encoding: "utf8",
		stdio: "pipe",
	}).trim();
const commit = (repo: string, file: string, text: string) => {
	writeFileSync(join(base, repo, file), text);
	git(repo, "add", ".");
	git(repo, "commit", "-qm", `${file} ${text}`);
};
const root = () => join(base, "root");
const act = async (action: string, repo: string) =>
	parse(await runOn({ name: "here", roots: [root()] }, ["act", action, join(root(), repo), root()]));

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "repo-sync-"));
	// The folder's name makes the address one of GitHub's.
	execFileSync("mkdir", ["-p", join(base, "github.com/me"), root()]);
	execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(base, "github.com/me/x.git")]);
	for (const name of ["a", "b"]) {
		execFileSync("git", ["clone", "-q", join(base, "github.com/me/x.git"), join(root(), name)], { stdio: "pipe" });
		git(`root/${name}`, "config", "user.name", "T");
		git(`root/${name}`, "config", "user.email", "t@t");
		if (name === "a") {
			git("root/a", "checkout", "-qB", "main");
			commit("root/a", "f", "1");
			git("root/a", "push", "-qu", "origin", "main");
		}
	}
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

it("scans, pushes from one clone and pulls into the other", async () => {
	commit("root/a", "f", "2");
	const scanned = parse(await runOn({ name: "here", roots: [root()] }, ["scan", root()]));
	assert.deepEqual(
		scanned.repos.map((r) => [r.path.split("/").at(-1), r.branch, r.ahead, r.behind]),
		[
			["a", "main", 1, 0],
			["b", "main", 0, 0],
		],
	);
	const pushed = await act("push", "a");
	assert.equal(pushed.outcome?.code, "pushed");
	assert.equal(pushed.repos[0]?.ahead, 0);
	assert.equal((await act("pull", "b")).outcome?.code, "pulled");
	assert.equal(readFileSync(join(root(), "b/f"), "utf8"), "2");
	assert.equal((await act("sync", "b")).outcome?.code, "nothing");
});

it("refuses to push or pull where both sides are new, merges, and keeps the merge local", async () => {
	commit("root/a", "f", "2");
	await act("push", "a");
	commit("root/b", "g", "1");
	for (const step of ["pull", "push", "sync"]) assert.equal((await act(step, "b")).outcome?.code, "diverged");
	const merged = await act("merge", "b");
	assert.equal(merged.outcome?.code, "merged");
	assert.deepEqual([merged.repos[0]?.ahead, merged.repos[0]?.behind], [2, 0]);
});

it("takes a merge with conflicts back and names the files", async () => {
	commit("root/a", "f", "2");
	await act("push", "a");
	commit("root/b", "f", "3");
	const head = git("root/b", "rev-parse", "HEAD");
	const { outcome, repos } = await act("merge", "b");
	assert.deepEqual(outcome, { code: "conflict", detail: "f" });
	assert.equal(repos[0]?.busy, false);
	assert.equal(git("root/b", "rev-parse", "HEAD"), head);
	assert.equal(readFileSync(join(root(), "b/f"), "utf8"), "3");
});

it("leaves uncommitted changes alone", async () => {
	commit("root/a", "f", "2");
	await act("push", "a");
	writeFileSync(join(root(), "b/f"), "mine");
	assert.equal((await act("merge", "b")).outcome?.code, "dirty");
	assert.equal((await act("pull", "b")).outcome?.code, "failed");
	assert.equal(readFileSync(join(root(), "b/f"), "utf8"), "mine");
});

it("works only on repositories it finds in its folders", async () => {
	assert.equal((await act("pull", "../github.com/me/x.git")).outcome?.code, "unknown");
	assert.equal((await act("pull", "a'; touch /tmp/no; '")).outcome?.code, "unknown");
});

it("knows clones of one repository by any address", () => {
	for (const remote of ["git@github.com:Me/X.git", "https://github.com/me/x", "git@work.github.com:me/x.git "])
		assert.equal(remoteKey(remote), "me/x");
});

it("finds the repositories below the home folder, and passes over a folder that isn't there", async () => {
	const home = process.env.HOME;
	process.env.HOME = base;
	try {
		const { repos } = parse(await runOn({ name: "here", roots: [] }, ["scan", "~/gone", "~/root"]));
		assert.deepEqual(
			repos.map(({ path }) => path),
			[join(root(), "a"), join(root(), "b")],
		);
		assert.deepEqual(parse(await runOn({ name: "here", roots: [] }, ["scan", "~/gone"])).repos, []);
	} finally {
		process.env.HOME = home;
	}
});
