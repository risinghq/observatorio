import { useCallback, useEffect, useState } from "react";

import type { People } from "../../src/news/incidents.ts";
import { request, type Role, type User } from "./auth/session.ts";

/** A value and how many acts hold it, most first. */
export type Count = [value: string, acts: number];

export type GroupRef = { id: number; name: string; role: string };

export type Act = {
  id: number;
  crime: string;
  outcome: string;
  date: string;
  /** 0 when no story gives the day, so `date` is the publication's. */
  dated: number;
  ubigeo: string | null;
  summary: string;
  method: string | null;
  weapon: string | null;
  target: string | null;
  /** A named public place, such as a market or a prison. */
  spot: string | null;
  people: People;
  stories: number;
  groups: GroupRef[];
};

export type Source = {
  id: number;
  url: string;
  outlet: string;
  title: string;
  published: string;
  /** The sentences that name the act's groups. */
  quotes: string[];
};

export type Summary = {
  total: number;
  places: Count[];
  months: Count[];
  crimes: Count[];
};

export type Group = {
  id: number;
  name: string;
  acts: number;
  mentions: number;
  first: string;
  last: string;
  crimes: Count[];
  places: Count[];
};

export type Profile = {
  group: { id: number; name: string; hidden: number };
  spellings: { id: number; name: string }[];
  /** Groups that may be this one under another spelling. */
  similar: number[];
  places: Count[];
  crimes: Count[];
  targets: Count[];
  months: Count[];
  related: { id: number; name: string; acts: number; rival: number }[];
  acts: (Act & { role: string })[];
};

export type Status = {
  stories: number;
  waiting: number;
  acts: number;
  latest: string | null;
};

const ROLE_RANK: Record<Role, number> = {
  reader: 1,
  analyst: 2,
  supervisor: 3,
  admin: 4,
};

export function hasRole(me: User, min: Role): boolean {
  return ROLE_RANK[me.role] >= ROLE_RANK[min];
}

export type Loaded<T> = {
  /** The last answer. It stays while the next one loads, so nothing jumps. */
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
};

/** Reads one API path, again whenever it changes. Null reads nothing. */
export function useApi<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{
    path: string | null;
    data: T | null;
    error: string | null;
  }>({ path: null, data: null, error: null });
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    if (!path) return;
    let live = true;
    request<T>(path)
      .then((data) => live && setState({ path, data, error: null }))
      .catch(
        (err: Error) =>
          live && setState({ path, data: null, error: err.message }),
      );
    return () => {
      live = false;
    };
  }, [path, turn]);

  const reload = useCallback(() => setTurn((n) => n + 1), []);
  return {
    data: path ? state.data : null,
    error: state.error,
    loading: path !== null && state.path !== path,
    reload,
  };
}
