import { useCallback, useEffect, useState } from "react";

import type { ActDetail } from "../../src/news/act-detail.ts";
import type { GroupRef } from "../../src/news/acts-query.ts";
import type { AttackedDistricts } from "../../src/news/attacked-districts.ts";
import type { BriefSource } from "../../src/news/brief.ts";
import type { How } from "../../src/news/cases.ts";
import type { ExtortionWays } from "../../src/news/extortion-ways.ts";
import type { FollowUp, Victim } from "../../src/news/follow-up.ts";
import type { GroupTrends } from "../../src/news/group-trends.ts";
import type { People } from "../../src/news/incidents.ts";
import type { Next } from "../../src/news/next.ts";
import type { Patterns } from "../../src/news/patterns.ts";
import type { Relation } from "../../src/news/relations.ts";
import { request, type Role, type User } from "./auth/session.ts";

/** A value and how many acts hold it, most first. */
export type Count = [value: string, acts: number];

export type {
  ActDetail,
  AttackedDistricts,
  ExtortionWays,
  FollowUp,
  GroupRef,
  GroupTrends,
  Next,
  Patterns,
  Victim,
};

export type Act = {
  id: number;
  crime: string;
  outcome: string;
  date: string;
  /**
   * How much of the date the press gives: 1 the day, 2 the month, 3 the year,
   * 0 nothing, so `date` is the publication's.
   */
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
  /** The last arrest, seizure or sentence, when it came after the crime. */
  moved: string | null;
  groups: GroupRef[];
};

/** An act a brief tells, with the stories that back it. */
export type BriefAct = Act & { sources: BriefSource[] };

/** One moment of a crime:the attack, an arrest, the trial. */
export type Step = Pick<
  Act,
  "id" | "outcome" | "date" | "dated" | "summary" | "stories"
>;

export type ActSources = {
  act: Act;
  detail: ActDetail;
  steps: Step[];
  sources: ActSource[];
  /** The acts an analyst says are not this one, though they looked like it. */
  separated: Act[];
};

/** What two acts have in common, beyond the crime, the province and the time. */
export type { Shared } from "../../src/news/similar.ts";

export type Source = {
  id: number;
  url: string;
  outlet: string;
  title: string;
  published: string;
  /** The sentences that name the act's groups. */
  quotes: string[];
};

/** What a story tells of one act: a story may tell of several. */
export type ActSource = Source & {
  incident: number;
  step: number;
  /** How the story came to the act, and why when a model decided it. */
  how: How;
  why: string | null;
  sure: boolean;
};

/** A group within some acts. */
export type Group = {
  id: number;
  name: string;
  /** The acts the press says it did. */
  acts: number;
  /** The acts where it appears otherwise. */
  mentions: number;
  last: string;
  /** Its most frequent crime and province. */
  crime: string;
  place: string | null;
};

/** Counts over the filtered acts. Each list leaves its own filter out. */
export type Summary = {
  total: number;
  /** The total with the common crimes that the lists leave out. */
  all: number;
  /** The acts of the whole province when a district is chosen. */
  around: number;
  /** Crimes from before the period with an arrest or a sentence inside it. */
  moved: number;
  places: Count[];
  months: Count[];
  crimes: Count[];
  targets: Count[];
  /** "abierto", "captura" or "condena": how far the press says each case got. */
  states: Count[];
  arms: Count[];
  groups: Group[];
  /** Of the chosen group: whom it appears with, and who says it did its acts. */
  relations: Relation[];
  backing: Count[];
  /** The same counts over as many days just before the period. */
  before:
    | (Pick<Summary, "total" | "places" | "crimes"> & {
        from: string;
        to: string;
        /** The groups of either period, counted in both. */
        groups: { id: number; name: string; now: number; before: number }[];
        /** Stories the reader has seen of the period, and of the days before. */
        read: [now: number, before: number];
        /** Of every 100 acts, those already checked for repeats. */
        compared: [now: number, before: number];
      })
    | null;
};

export type GroupInfo = {
  group: { id: number; name: string; hidden: number };
  spellings: { id: number; name: string }[];
  /** Groups that may be this one under another spelling. */
  similar: number[];
  /** The groups that carry this one's name, and those whose name it carries. */
  members: { id: number; name: string; acts: number }[];
  heads: { id: number; name: string; acts: number }[];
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
    error: path ? state.error : null,
    loading: path !== null && state.path !== path,
    reload,
  };
}

/**
 * Reads a list one page at a time. The last list stays while the first page of
 * another path loads.
 */
export function usePages<T>(path: string) {
  const [asked, setAsked] = useState({ path, count: 1 });
  const [loaded, setLoaded] = useState<{
    path: string;
    pages: T[];
    error: string | null;
  }>({ path: "", pages: [], error: null });
  const current = loaded.path === path;
  const wanted = asked.path === path ? asked.count : 1;
  const have = current ? loaded.pages.length : 0;

  useEffect(() => {
    if (have >= wanted) return;
    let live = true;
    request<T>(`${path}${path.includes("?") ? "&" : "?"}page=${have}`)
      .then(
        (page) =>
          live &&
          setLoaded((l) => ({
            path,
            pages: have ? [...l.pages, page] : [page],
            error: null,
          })),
      )
      .catch(
        (err: Error) =>
          live &&
          setLoaded((l) => ({
            path,
            pages: have ? l.pages : [],
            error: err.message,
          })),
      );
    return () => {
      live = false;
    };
  }, [path, have, wanted]);

  return {
    pages: loaded.pages,
    error: current ? loaded.error : null,
    loading: have < wanted && !(current && loaded.error),
    more: () => setAsked({ path, count: have + 1 }),
  };
}
