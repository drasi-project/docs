import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader, i18nLoader } from '@astrojs/starlight/loaders';
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema';

export const collections = {
  docs: defineCollection({
    loader: docsLoader({
      generateId: ({ entry }) => entry.replaceAll('\\', '/').replace(/\.(?:md|mdx)$/, ''),
    }),
    schema: docsSchema({
      extend: z.object({
        docsVersion: z.enum(['0.9', '0.10']).optional(),
        product: z.string().optional(),
        sourceUrl: z.url().optional(),
        sourceRevision: z.string().optional(),
        originalTitle: z.string().optional(),
        published: z.string().optional(),
        authors: z.array(z.string()).optional(),
        readMinutes: z.number().int().positive().optional(),
        externalUrl: z.url().optional(),
        section: z.enum(['tutorial', 'how-to', 'reference', 'explanation']).optional(),
        related: z.array(z.object({ label: z.string(), href: z.string() })).optional(),
      }),
    }),
  }),
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
};
