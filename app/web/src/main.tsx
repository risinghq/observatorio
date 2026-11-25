import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";
import { Gate } from "./auth/Gate.tsx";
import { PublicMap } from "./map/PublicMap.tsx";
import "./styles.css";

const { pathname, search } = window.location;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {pathname.replace(/\/$/, "") === "/mapa" ? (
      <PublicMap search={search} />
    ) : (
      <Gate>
        {(session, logout) => <App session={session} logout={logout} />}
      </Gate>
    )}
  </StrictMode>,
);
