import { useContext, type ReactNode } from "react";

import { GoContext, placeUrl, type Place } from "./router.ts";

/** A link inside the app. A click with a modifier opens a tab, as any link. */
export function Link({
  to,
  children,
  className,
  current,
}: {
  to: Place;
  children: ReactNode;
  className?: string;
  current?: boolean;
}) {
  const go = useContext(GoContext);
  return (
    <a
      href={placeUrl(to)}
      className={className}
      aria-current={current ? "page" : undefined}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        go(to);
      }}
    >
      {children}
    </a>
  );
}
