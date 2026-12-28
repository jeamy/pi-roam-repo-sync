// The kind on the server: a Viewer reads and holds no buttons, and an unknown machine or action runs nothing.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SyncKind } from "../contract.ts";
import { repoSyncPlugin } from "../plugin.ts";
import syncServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof SyncKind>;
beforeEach(async () => {
	k = await kindServer({ name: repoSyncPlugin.name, root: ROOT, server: syncServer }, SyncKind, context);
});
afterEach(() => k.close());

it("gives the buttons to an Editor, not to a Participant", async () => {
	const ann = await k.person("Ann");
	const sync = await k.thingIn(k.pi);
	await k.role(k.pi, sync, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, sync, async (ref, ctx) => {
		await until(ref.data!, (data) => data === "", within("the data", ctx));
		assert.equal(ref.act, undefined);
		assert.equal(ref.scan, undefined);
	});
});

it("runs nothing for a machine or an action it doesn't know", async () => {
	const ann = await k.person("Ann");
	const sync = await k.thingIn(k.pi);
	await k.role(k.pi, sync, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, sync, async (ref, ctx) => {
		for (const input of [
			{ machine: "other", action: "pull", path: "/x" },
			{ machine: "elsewhere", action: "reset", path: "/x" },
		])
			assert.equal(JSON.parse(await ref.act!(input, ctx)).code, "unknown");
	});
});
