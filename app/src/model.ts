import { eq } from "drizzle-orm";

import type { AppDatabase } from "./db/index.ts";
import { documents } from "./db/schema.ts";
import { RuleError } from "./rules.ts";

export type ModelInput = { title: string; text: string };

export type ModelProvider = {
  hosted: boolean;
  analyze(input: ModelInput): Promise<unknown>;
};

export async function analyzeDocument(
  db: AppDatabase,
  provider: ModelProvider,
  documentId: number,
): Promise<unknown> {
  const doc = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId))
    .get();
  if (!doc) {
    throw new RuleError("not_found", `document ${documentId} not found`);
  }
  if (doc.restricted && provider.hosted) {
    throw new RuleError(
      "restricted_document",
      `document ${documentId} is restricted and never goes to a hosted model`,
    );
  }
  return provider.analyze({ title: doc.title, text: doc.text ?? "" });
}
