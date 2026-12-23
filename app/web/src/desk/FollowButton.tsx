import { useContext } from "react";

import { followedQuery } from "../../../src/desk.ts";
import type { Query } from "../router.ts";
import { DeskContext } from "./desk.ts";

/** Follows the place, crime or group in view. Nothing in view, no button. */
export function FollowButton({ query }: { query: Query }) {
  const { ready, follows, toggleFollow } = useContext(DeskContext);
  const followed = followedQuery(query);
  if (!ready || !followed) return null;
  const following = follows.includes(followed);
  return (
    <button
      type="button"
      className={following ? undefined : "primary"}
      title="Sus casos nuevos salen en Novedades"
      onClick={() => toggleFollow(query)}
    >
      {following ? "Dejar de seguir" : "Seguir"}
    </button>
  );
}
