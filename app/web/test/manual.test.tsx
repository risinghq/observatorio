import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";

import { ManualPage } from "../src/pages/Manual.tsx";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

test("the manual lists each domain's confidence levels from the catalog, by rank", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      node_types: [],
      edge_types: [],
      confidence_levels: [
        {
          domain: "social",
          code: "prensa",
          rank: 2,
          criterion: "Nota con fuentes.",
        },
        {
          domain: "social",
          code: "oficial",
          rank: 1,
          criterion: "Comunicado oficial.",
        },
        {
          domain: "crimen-organizado",
          code: "judicial",
          rank: 1,
          criterion: "Sentencia firme.",
        },
      ],
    }),
  );
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  root.render(<ManualPage />);

  await vi.waitFor(() =>
    expect(el.querySelectorAll("caption")).toHaveLength(2),
  );
  const social = [...el.querySelectorAll("table")].find(
    (t) => t.caption?.textContent === "Social",
  )!;
  const rows = [...social.querySelectorAll("tbody tr")].map(
    (r) => r.querySelector("td")!.textContent,
  );
  expect(rows).toEqual(["Oficial", "Prensa"]);
  root.unmount();
});
