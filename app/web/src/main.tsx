import "@fontsource-variable/archivo/wdth.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";
import { Gate } from "./auth/Gate.tsx";
import { PublicMap } from "./map/PublicMap.tsx";
import { parsePlace } from "./router.ts";
import "./styles.css";
import { applySavedTheme } from "./theme.ts";

const { pathname, search } = window.location;
const opening = parsePlace(pathname, search);

applySavedTheme();

// The map is open data: a visitor without a session sees it instead of the
// login, and a signed-in reader sees it inside the app.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Gate
      guest={
        opening.page === "mapa" ? <PublicMap search={search} /> : undefined
      }
    >
      {(session, logout) => <App session={session} logout={logout} />}
    </Gate>
  </StrictMode>,
);
