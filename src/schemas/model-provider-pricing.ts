import { z } from "astro/zod";

// Shared by the content collection and offline pricing validation.
export const modelProviderPricingSchema = z.looseObject({
	provider: z.string(),
	pricing: z.record(z.string(), z.unknown()).nullable().optional(),
	rates: z
		.array(
			z.object({
				key: z.string().nullable(),
				label: z.string().nullable(),
				description: z.string().nullable(),
				rates: z.array(
					z.object({
						key: z.string(),
						label: z.string(),
						unit: z.string().nullable(),
						value: z.number(),
					}),
				),
			}),
		)
		.nullable()
		.optional(),
});
