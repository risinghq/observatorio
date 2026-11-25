// Spanish names of catalog codes, shown in the web and written in the
// spreadsheet export. They come from the catalogs' `name` fields through
// scripts/embed.ts. A caller shows the code itself when it is missing here.

import { names } from "./catalogs.generated.ts";

export const DOMAIN_NAMES: Record<string, string> = names.domains;
export const TYPE_NAMES: Record<string, string> = names.types;
export const EDGE_TYPE_NAMES: Record<string, string> = names.edges;
export const CONFIDENCE_NAMES: Record<string, string> = names.confidence;
