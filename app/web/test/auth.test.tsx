import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { cdp } from "vitest/browser";

import { Gate } from "../src/auth/Gate.tsx";

// Chromium's virtual authenticator answers the real WebAuthn prompts, so
// these tests run the browser half of both ceremonies. The server half is
// covered in app/test/accounts.test.ts.

type Call = { path: string; body: any };
let calls: Call[] = [];

function installServer(routes: Record<string, unknown>) {
  calls = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/api/v1", "");
    calls.push({
      path,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    if (!(path in routes)) return Response.json({}, { status: 401 });
    return Response.json(routes[path]);
  });
}

const challenge = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

const USER = { email: "ana@x.pe", role: "analyst" };

function render(hash = "") {
  history.replaceState(null, "", `${location.pathname}${hash}`);
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  root.render(<Gate>{(s) => <p>Dentro como {s.user.email}</p>}</Gate>);
  return { el, root };
}

async function click(el: HTMLElement, text: string) {
  const found = await vi.waitFor(() => {
    const b = [...el.querySelectorAll("button")].find(
      (x) => x.textContent === text && !x.disabled,
    );
    expect(b).toBeDefined();
    return b!;
  });
  found.click();
}

beforeAll(async () => {
  await cdp().send("WebAuthn.enable");
  await cdp().send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("sign-in", () => {
  // The second test signs in with the passkey the first one made.
  let credentialId = "";

  test("an invite link makes a passkey and signs in", async () => {
    installServer({
      "/auth/invite/check": { email: USER.email },
      "/auth/invite/options": {
        challengeId: "c1",
        options: {
          challenge: challenge(),
          rp: { id: location.hostname, name: "Observatorio" },
          user: { id: challenge(), name: USER.email, displayName: USER.email },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          authenticatorSelection: {
            residentKey: "required",
            userVerification: "preferred",
          },
          attestation: "none",
        },
      },
      "/auth/invite/accept": { user: USER },
    });
    const { el, root } = render("#clave=secreto");
    await vi.waitFor(() =>
      expect(el.textContent).toContain(`Para ${USER.email}`),
    );
    await click(el, "Crear y entrar");
    await vi.waitFor(() =>
      expect(el.textContent).toContain(`Dentro como ${USER.email}`),
    );

    const accept = calls.find((c) => c.path === "/auth/invite/accept")!;
    expect(accept.body.token).toBe("secreto");
    expect(accept.body.challengeId).toBe("c1");
    expect(accept.body.response.type).toBe("public-key");
    expect(location.hash).toBe("");
    credentialId = accept.body.response.id;
    root.unmount();
  });

  test("the sign-in button uses the stored passkey without an email", async () => {
    expect(credentialId).not.toBe("");
    installServer({
      "/auth/passkey/options": {
        challengeId: "c2",
        options: {
          challenge: challenge(),
          rpId: location.hostname,
          userVerification: "preferred",
        },
      },
      "/auth/passkey": { user: USER },
    });
    const { el, root } = render();
    await click(el, "Entrar");
    await vi.waitFor(() =>
      expect(el.textContent).toContain(`Dentro como ${USER.email}`),
    );
    const signIn = calls.find((c) => c.path === "/auth/passkey")!;
    expect(signIn.body.challengeId).toBe("c2");
    expect(signIn.body.response.id).toBe(credentialId);
    root.unmount();
  });

  test("a server refusal shows its message", async () => {
    installServer({
      "/auth/passkey/options": {
        challengeId: "c3",
        options: { challenge: challenge(), rpId: location.hostname },
      },
    });
    const { el, root } = render();
    await click(el, "Entrar");
    await vi.waitFor(() =>
      expect(el.querySelector('[role="alert"]')?.textContent).toBe(
        "No se pudo completar. Vuelve a intentar.",
      ),
    );
    root.unmount();
  });
});
