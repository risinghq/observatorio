import { afterAll } from "bun:test";

import { disposeMiniflare } from "./helpers.ts";

afterAll(disposeMiniflare);
