export function hasMoreCatalogModels(
	modelsSeen: number,
	totalCount: number,
	pageSize: number,
): boolean {
	return pageSize > 0 && modelsSeen < totalCount;
}

export async function mapConcurrentOrdered<T, R>(
	values: readonly T[],
	concurrency: number,
	mapper: (value: T, index: number) => Promise<R>,
	onComplete?: (completed: number) => void,
): Promise<R[]> {
	if (!Number.isInteger(concurrency) || concurrency < 1)
		throw new RangeError("concurrency must be a positive integer");
	const results = new Array<R>(values.length);
	let nextIndex = 0;
	let completed = 0;
	let failed = false;
	let firstError: unknown;

	async function run(): Promise<void> {
		while (!failed && nextIndex < values.length) {
			const index = nextIndex++;
			try {
				results[index] = await mapper(values[index], index);
				onComplete?.(++completed);
			} catch (error) {
				if (!failed) firstError = error;
				failed = true;
			}
		}
	}

	await Promise.all(
		Array.from({ length: Math.min(concurrency, values.length) }, run),
	);
	if (failed) throw firstError;
	return results;
}

function stringifyAsciiSafeValue(value: unknown): string {
	return JSON.stringify(value).replace(
		/[\u0080-\uffff]/g,
		(char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
	);
}

function replaceTopLevelJsonField(
	text: string,
	key: "zdr" | "zdr_comment",
	serializedValue: string,
): string | null {
	const pattern =
		key === "zdr"
			? /^(\t"zdr": )(?:true|false)(,?\r?)$/m
			: /^(\t"zdr_comment": )(?:null|"(?:\\.|[^"\\])*")(,?\r?)$/m;
	if (!pattern.test(text)) return null;
	return text.replace(pattern, (_, lead: string, tail: string) => {
		return `${lead}${serializedValue}${tail}`;
	});
}

/**
 * Copies the zero data retention fields (`zdr`, `zdr_comment`) from freshly
 * fetched catalog data onto a model file that is already committed. Returns
 * the updated file text, or `null` when nothing changed.
 */
export function syncZdrFields(current: string, fetched: string): string | null {
	const currentJson = JSON.parse(current) as Record<string, unknown>;
	const fetchedJson = JSON.parse(fetched) as Record<string, unknown>;

	if (typeof fetchedJson.zdr !== "boolean") return null;

	const nextZdr = fetchedJson.zdr;
	const hasFetchedComment = Object.prototype.hasOwnProperty.call(
		fetchedJson,
		"zdr_comment",
	);
	const nextComment = hasFetchedComment
		? (fetchedJson.zdr_comment as string | null)
		: undefined;

	const zdrChanged = currentJson.zdr !== nextZdr;
	const commentChanged =
		hasFetchedComment && currentJson.zdr_comment !== nextComment;

	if (!zdrChanged && !commentChanged) return null;

	let updated = current;
	if (zdrChanged) {
		const next = replaceTopLevelJsonField(updated, "zdr", String(nextZdr));
		if (next === null) return null;
		updated = next;
	}
	if (commentChanged) {
		const serialized =
			nextComment === null ? "null" : stringifyAsciiSafeValue(nextComment);
		const next = replaceTopLevelJsonField(updated, "zdr_comment", serialized);
		if (next === null) return null;
		updated = next;
	}

	const verified = JSON.parse(updated) as Record<string, unknown>;
	if (verified.zdr !== nextZdr) return null;
	if (hasFetchedComment && verified.zdr_comment !== nextComment) return null;

	return updated;
}
