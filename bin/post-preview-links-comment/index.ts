import * as core from "@actions/core";
import * as github from "@actions/github";

import {
	filesTable,
	getChangedPaths,
	getPullContext,
	upsertComment,
} from "./shared";
import { previewUrlFromWorkersBuildsComment } from "./util";

async function run(): Promise<void> {
	const previewUrl = previewUrlFromWorkersBuildsComment(
		github.context.payload.comment?.body ?? "",
	);

	if (!previewUrl) {
		core.info("No deployed preview in the Workers Builds comment yet");
		return;
	}

	const pull = await getPullContext();
	const paths = await getChangedPaths(pull);

	if (paths.length === 0) {
		core.info("No changed docs or changelog pages");
		return;
	}

	await upsertComment(pull, filesTable(paths, previewUrl));
}

run().catch((error) => {
	core.setFailed(error instanceof Error ? error.message : String(error));
});
