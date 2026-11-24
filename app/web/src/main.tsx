import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";
import { Gate } from "./auth/Gate.tsx";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Gate>
      {(session, logout) => <App session={session} logout={logout} />}
    </Gate>
  </StrictMode>,
);
