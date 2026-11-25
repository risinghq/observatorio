import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

import { request, type User } from "./session.ts";

export const passkeysSupported = browserSupportsWebAuthn;

// The browser reports a cancelled or timed-out prompt as NotAllowedError.
// Anything else from the authenticator gets the generic message.
function ceremonyError(err: unknown): Error {
  const name = err instanceof Error ? err.name : "";
  return new Error(
    name === "NotAllowedError"
      ? "Se canceló o se acabó el tiempo. Vuelve a intentar."
      : "Tu dispositivo no pudo usar la llave de acceso. Vuelve a intentar.",
  );
}

export async function registerPasskey(token: string): Promise<User> {
  const { challengeId, options } = await request<{
    challengeId: string;
    options: PublicKeyCredentialCreationOptionsJSON;
  }>("/auth/invite/options", "POST", { token });
  const response = await startRegistration({ optionsJSON: options }).catch(
    (err: unknown) => Promise.reject(ceremonyError(err)),
  );
  const { user } = await request<{ user: User }>(
    "/auth/invite/accept",
    "POST",
    { token, challengeId, response },
  );
  return user;
}

export async function signInWithPasskey(): Promise<User> {
  const { challengeId, options } = await request<{
    challengeId: string;
    options: PublicKeyCredentialRequestOptionsJSON;
  }>("/auth/passkey/options", "POST");
  const response = await startAuthentication({ optionsJSON: options }).catch(
    (err: unknown) => Promise.reject(ceremonyError(err)),
  );
  const { user } = await request<{ user: User }>("/auth/passkey", "POST", {
    challengeId,
    response,
  });
  return user;
}
