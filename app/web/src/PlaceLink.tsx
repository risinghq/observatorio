import type { ReactNode } from "react";

import { placeUrl, type Go, type Place } from "./router.ts";

/** A real link to a place: a plain click moves in the app, a modified one opens a tab. */
export function PlaceLink({
  to,
  go,
  className,
  current,
  children,
}: {
  to: Place;
  go: Go;
  className?: string;
  /** Marks the link as the page the reader is on. */
  current?: boolean;
  children: ReactNode;
}) {
  return (
    <a
      href={placeUrl(to)}
      className={className}
      aria-current={current ? "page" : undefined}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        go(to);
      }}
    >
      {children}
    </a>
  );
}
