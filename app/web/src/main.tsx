import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";
import { Gate } from "./auth/Gate.tsx";
import { PublicMap } from "./map/PublicMap.tsx";
import { parsePlace } from "./router.ts";
import "./styles.css";

const { pathname, search } = window.location;
const opening = parsePlace(pathname, search);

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
