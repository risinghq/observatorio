import { useContext, type ComponentProps } from "react";

import { GoContext, placeUrl, type Place } from "./router.ts";

/** A link inside the app. A click with a modifier opens a tab, as any link. */
export function Link({
  to,
  onFollow,
  children,
  ...rest
}: Omit<ComponentProps<"a">, "href" | "onClick"> & {
  to: Place;
  onFollow?: () => void;
}) {
  const go = useContext(GoContext);
  return (
    <a
      {...rest}
      href={placeUrl(to)}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        go(to);
        onFollow?.();
      }}
    >
      {children}
    </a>
  );
}
