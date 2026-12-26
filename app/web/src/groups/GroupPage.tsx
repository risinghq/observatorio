import type { User } from "../auth/session.ts";
import { Explore } from "../explore/Explore.tsx";

/** One group at its own address. */
export function GroupPage({ id, me }: { id: number; me: User }) {
  return <Explore query={{ group: String(id) }} me={me} />;
}
