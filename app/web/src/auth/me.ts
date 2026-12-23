import { createContext } from "react";

import type { User } from "./session.ts";

/** Who is signed in, for the parts deep in a screen that only some may use. */
export const MeContext = createContext<User | null>(null);
