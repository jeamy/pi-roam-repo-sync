// Which machine is read directly and which over SSH, for a Pi on either of them, and what settings are refused.
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseConfig, readConfig, setupOf } from "../config.ts";
import { sshOf } from "../run.ts";

const MACHINES = [
	{ name: "laptop", hostname: "laptop.local", ssh: "laptop", roots: ["~/code"] },
	{ name: "desk", hostname: "desk", ssh: "me@10.0.0.2", roots: ["/work"] },
];
const parse = (config: unknown) => parseConfig(JSON.stringify(config), "file");

it("reads the machine Pi runs on directly and the others over SSH", () => {
	const { machines } = parse({ machines: MACHINES });
	const from = (here: string) => machines.map((machine) => sshOf(machine, here));
	assert.deepEqual(from("laptop.local"), [undefined, "me@10.0.0.2"]);
	assert.deepEqual(from("desk"), ["laptop", undefined]);
});

it("shows this machine without a settings file", async () => {
	const { machines, groups } = await readConfig("/nowhere/repo-sync.json");
	assert.equal(machines.length, 1);
	assert.equal(machines[0]?.ssh, undefined);
	assert.deepEqual(groups, {});
});

it("refuses settings it can't use, naming what is wrong", async () => {
	const machine = (change: object) => ({ machines: [{ ...MACHINES[0], ...change }] });
	assert.throws(() => parse(machine({ ssh: "-oProxyCommand=x" })), /ssh is no host/);
	assert.throws(() => parse(machine({ roots: ["code"] })), /full paths/);
	assert.throws(() => parse({ machines: [MACHINES[0], MACHINES[0]] }), /two machines/);
	assert.throws(() => parse({ groups: { A: "x" } }), /groups/);
	assert.match((await setupOf(import.meta.filename)).error, /no valid JSON/);
});
