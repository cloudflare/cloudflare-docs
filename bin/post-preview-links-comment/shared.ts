import * as core from "@actions/core";
import * as github from "@actions/github";

import {
	CONTENT_BASE_PATH,
	DOCS_BASE_URL,
	FILES_TABLE_HEADING,
	GITHUB_ACTIONS_BOT_ID,
} from "./constants";
import { filenameToPath } from "./util";

export async function getPullContext() {
	if (!process.env.GITHUB_TOKEN) {
		throw new Error("Could not find GITHUB_TOKEN in env");
	}

	const octokit = github.getOctokit(process.env.GITHUB_TOKEN);
	const ctx = github.context;
	const pull_number: number | undefined = ctx.payload.issue?.number;

	if (!pull_number) {
		throw new Error("Could not find pull request number");
	}

	core.info(`Found PR #${pull_number}`);
	return { octokit, ctx, pull_number };
}

type PullContext = Awaited<ReturnType<typeof getPullContext>>;

export async function getChangedPaths({
	octokit,
	ctx,
	pull_number,
}: PullContext) {
	const files = await octokit.paginate(octokit.rest.pulls.listFiles, {
		...ctx.repo,
		pull_number,
		per_page: 100,
	});

	core.info(`Found ${files.length} changed files for ${pull_number}`);

	const paths = files
		.filter(
			(file) =>
				file.filename.endsWith(".mdx") &&
				(file.filename.startsWith(`${CONTENT_BASE_PATH}/docs/`) ||
					file.filename.startsWith(`${CONTENT_BASE_PATH}/changelog/`)),
		)
		.sort((a, b) => b.changes - a.changes)
		.slice(0, 15)
		.map(({ filename }) => filenameToPath(filename));

	core.info(`Found ${paths.length} after filtering paths`);
	return paths;
}

export function filesTable(paths: string[], previewBase: string) {
	const rows = paths.map((path) => {
		const original = `${DOCS_BASE_URL}/${path}`;
		const preview = `${previewBase}/${path}`;
		return `| [${original}](${original}) | [${preview}](${preview}) |`;
	});

	return `${FILES_TABLE_HEADING}\n\n| Original Link | Updated Link |\n| --- | --- |\n${rows.join("\n")}`;
}

export async function upsertComment(
	{ octokit, ctx, pull_number }: PullContext,
	body: string,
) {
	const comments = await octokit.paginate(octokit.rest.issues.listComments, {
		...ctx.repo,
		issue_number: pull_number,
		per_page: 100,
	});

	const existing = comments.find(
		(comment) =>
			comment.user?.id === GITHUB_ACTIONS_BOT_ID &&
			(comment.body ?? "").includes(FILES_TABLE_HEADING),
	);

	if (existing) {
		core.info(`Updating comment ${existing.id}`);
		await octokit.rest.issues.updateComment({
			owner: ctx.repo.owner,
			repo: ctx.repo.repo,
			comment_id: existing.id,
			body,
		});
	} else {
		core.info("Creating new comment");
		await octokit.rest.issues.createComment({
			owner: ctx.repo.owner,
			repo: ctx.repo.repo,
			issue_number: pull_number,
			body,
		});
	}
}
