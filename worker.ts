import { defineFacet, obj, opt, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { SyncKind } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingTools(self, SyncKind, {
		description:
			"Repo Sync: shows how the GitHub repositories on the owner's machines stand and lets people pull, push and " +
			"merge them. People press its buttons; agents only make one.",
		tools: ({ here }) => [make(here)],
	});
});

function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description: `Makes a repo sync in your session, or in a place (${WORKSPACE_FROM}). Answers \`{ sync }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }) }),
		structuredOutputSchema: obj({ sync: str() }),
		execute: async ({ workspace, name }, _api, context) =>
			answered({
				sync: await chord((ctx) => makeAsAgents(here, workspace, SyncKind, { name, input: {} }, ctx), context),
			}),
	});
}
