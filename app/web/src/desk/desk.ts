import { createContext, useCallback, useEffect, useState } from "react";

import { followedQuery } from "../../../src/desk.ts";
import { request } from "../auth/session.ts";
import type { Query } from "../router.ts";

/** What the user keeps between visits: followed searches and chosen acts. */
type Kept = { follows: string[]; picks: number[] };

export type Desk = Kept & {
  /** False until the server says what the user keeps. */
  ready: boolean;
  /** Why the last change was not kept. */
  error: string | null;
  /** Follows the search, or stops following it. */
  toggleFollow: (query: Query) => void;
  /** Puts the act in the brief, or takes it out. */
  togglePick: (act: number) => void;
  clearPicks: () => void;
};

const NOTHING: Kept = { follows: [], picks: [] };

export const DeskContext = createContext<Desk>({
  ...NOTHING,
  ready: false,
  error: null,
  toggleFollow: () => {},
  togglePick: () => {},
  clearPicks: () => {},
});

/** Loads what the user keeps, and saves each change. */
export function useDesk(): Desk {
  const [kept, setKept] = useState<Kept | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { follows, picks } = kept ?? NOTHING;

  const load = useCallback(
    () =>
      request<Kept>("/desk")
        .then(setKept)
        .catch((err: Error) => setError(err.message)),
    [],
  );
  useEffect(() => void load(), [load]);

  const toggleFollow = (query: Query) => {
    const following = follows.includes(followedQuery(query));
    request<Kept>(following ? "/desk/unfollow" : "/desk/follow", "POST", {
      query,
    })
      .then((next) => {
        setKept((now) => ({ ...next, picks: now?.picks ?? next.picks }));
        setError(null);
      })
      .catch((err: Error) => setError(err.message));
  };

  /** Shows the choice at once, so choosing several in a row loses none. */
  const savePicks = (next: number[]) => {
    setKept({ follows, picks: next });
    request("/desk/picks", "PUT", { picks: next })
      .then(() => setError(null))
      .catch((err: Error) => {
        setError(err.message);
        void load();
      });
  };

  return {
    follows,
    picks,
    ready: kept !== null,
    error,
    toggleFollow,
    togglePick: (act) =>
      savePicks(
        picks.includes(act)
          ? picks.filter((id) => id !== act)
          : [...picks, act],
      ),
    clearPicks: () => savePicks([]),
  };
}
