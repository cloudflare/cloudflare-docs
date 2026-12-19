/**
 * /workers-ai/models/<short-slug>/<schema>.json — raw JSON-Schema endpoints.
 *
 * `detectApiModes` splits the schema into per-mode `{mode.id}-input/-output.json`
 * when it has modes, else a single `schema-input/-output.json`. Bound to
 * `getWorkersAiModels` with the short slug. A legacy model keeps a short slug
 * that a catalog model shares, as on the page route.
 */
import type { APIRoute, GetStaticPaths, InferGetStaticPropsType } from "astro";
import { getWorkersAiModels, detectApiModes } from "~/util/models";

export const prerender = true;

export const getStaticPaths = (async () => {
	const models = (await getWorkersAiModels()).toSorted(
		(a, b) =>
			Number(a.dataSource === "catalog") - Number(b.dataSource === "catalog"),
	);
	const paths: {
		params: { schema: string };
		props: { schema: unknown };
		cacheKey?: string;
	}[] = [];
	const taken = new Set<string>();

	for (const model of models) {
		const slug = model.name.split("/").at(-1)!;
		if (taken.has(slug)) continue;
		taken.add(slug);
		const modes = detectApiModes(model.schema);
		const dk = String(model.digest ?? model.id);

		if (modes) {
			for (const mode of modes) {
				paths.push({
					params: { schema: `${slug}/${mode.id}-input` },
					props: { schema: mode.input },
					cacheKey: `${dk}:${mode.id}-input`,
				});
				paths.push({
					params: { schema: `${slug}/${mode.id}-output` },
					props: { schema: mode.output },
					cacheKey: `${dk}:${mode.id}-output`,
				});
			}
		} else {
			paths.push({
				params: { schema: `${slug}/schema-input` },
				props: { schema: model.schema.input },
				cacheKey: `${dk}:schema-input`,
			});
			paths.push({
				params: { schema: `${slug}/schema-output` },
				props: { schema: model.schema.output },
				cacheKey: `${dk}:schema-output`,
			});
		}
	}

	return paths;
}) satisfies GetStaticPaths;

type Props = InferGetStaticPropsType<typeof getStaticPaths>;

export const GET: APIRoute<Props> = ({ props }) => Response.json(props.schema);
