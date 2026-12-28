// The uncommitted files and their diffs, read by the script from a real repository in a temporary folder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { isSecret, parseChanges, parseFileDiff } from "../changes.ts";
import { parseDiff } from "../diff.ts";
import { parse } from "../parse.ts";
import { runOn } from "../run.ts";

let root: string;
let repo: string;
const git = (...args: string[]) =>
	execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@t", ...args], { stdio: "pipe" });
const write = (file: string, text: string) => writeFileSync(join(repo, file), text);
const here = () => ({ name: "here", roots: [root] });
const files = async (path = repo) => parseChanges(await runOn(here(), ["files", path, root]));
const diff = async (file: string, from = "", most = 10_000) =>
	parseFileDiff(await runOn(here(), ["diff", repo, file, from, String(most), root]));
const linesOf = async (file: string, from = "") => {
	const answer = await diff(file, from);
	assert.equal(answer.kind, "diff");
	const lines = answer.kind === "diff" ? parseDiff(answer.diff).flatMap((each) => each.lines) : [];
	return lines.filter(({ kind }) => kind === "add" || kind === "remove").map(({ kind, text }) => `${kind} ${text}`);
};

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "repo-sync-"));
	repo = join(root, "r");
	mkdirSync(join(repo, "sub"), { recursive: true });
	git("init", "-q", "-b", "main");
	git("remote", "add", "origin", "git@github.com:me/r.git");
	for (const name of ["edit it's ü.txt", "gone", "old", "same"]) write(name, `${name}\none\ntwo\nthree\n`);
	git("add", ".");
	git("commit", "-qm", "first");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("lists changed, new, deleted and renamed files, and gives each one's diff", async () => {
	assert.deepEqual(await files(), { kind: "files", files: [], more: 0 });
	write("edit it's ü.txt", "edited\none\ntwo\nthree\n");
	write("sub/new", "fresh\n");
	rmSync(join(repo, "gone"));
	git("mv", "old", "renamed");
	const answer = await files();
	assert.deepEqual(answer.kind === "files" && answer.files.map(({ path, from, state }) => [path, from, state]), [
		["edit it's ü.txt", "", "modified"],
		["gone", "", "deleted"],
		["renamed", "old", "renamed"],
		["sub/new", "", "untracked"],
	]);
	assert.deepEqual(await linesOf("edit it's ü.txt"), ["remove edit it's ü.txt", "add edited"]);
	assert.deepEqual(await linesOf("sub/new"), ["add fresh"]);
	assert.equal((await linesOf("gone")).length, 4);
	assert.deepEqual(await linesOf("renamed", "old"), []);
	assert.deepEqual(await linesOf("same"), []);
});

it("counts as untracked the files it lists, not empty folders or those of ignored files", async () => {
	write(".gitignore", "*.log\n");
	for (const folder of ["empty", "logs", "sub/deep"]) mkdirSync(join(repo, folder), { recursive: true });
	write("logs/a.log", "x");
	write("sub/deep/a", "x");
	write("sub/deep/b", "x");
	const scanned = parse(await runOn(here(), ["scan", root]));
	const answer = await files();
	assert.deepEqual(answer.kind === "files" && answer.files.map(({ path }) => path), [
		".gitignore",
		"sub/deep/a",
		"sub/deep/b",
	]);
	assert.equal(scanned.repos[0]?.untracked, 3);
});

it("reads nothing outside of the repository, and no repository it doesn't find", async () => {
	writeFileSync(join(root, "outside"), "private\n");
	assert.deepEqual(await linesOf("../outside"), []);
	assert.deepEqual(await linesOf(join(root, "outside")), []);
	assert.deepEqual(await files(root), { kind: "unknown" });
});

it("knows a file with passwords, and an answer that was cut", async () => {
	assert.deepEqual([".env", "a/.env.local", "env.ts"].map(isSecret), [true, true, false]);
	assert.throws(() => parseChanges("OK\n M a"));
	assert.equal(parseFileDiff(`OK\n${"x\n".repeat(400_000)}\nEND\n`).kind, "diff");
	const long = parseFileDiff(`OK\n${"x\n".repeat(400_000)}\nEND\n`);
	assert.equal(long.kind === "diff" && long.cut, true);
});
