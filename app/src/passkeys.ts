import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";

// The relying party is the origin the request came to. A passkey is bound to
// the hostname it was made on, so a request that names another host cannot
// pass verification with it.
export type RelyingParty = { id: string; origin: string };

export function relyingParty(requestUrl: string): RelyingParty {
  const url = new URL(requestUrl);
  return { id: url.hostname, origin: url.origin };
}

export type Credential = {
  id: string;
  publicKey: string;
  counter: number;
  transports: string[];
};

export function registrationOptions(rp: RelyingParty, email: string) {
  return generateRegistrationOptions({
    rpName: "Observatorio",
    rpID: rp.id,
    userName: email,
    userDisplayName: email,
    attestationType: "none",
    // A discoverable passkey lets sign-in skip the email.
    authenticatorSelection: {
      residentKey: "required",
      userVerification: "preferred",
    },
  });
}

export async function verifyRegistration(
  rp: RelyingParty,
  response: RegistrationResponseJSON,
  challenge: string,
): Promise<Credential | null> {
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    requireUserVerification: false,
  }).catch(() => null);
  if (!result?.verified) return null;
  const { credential } = result.registrationInfo;
  return {
    id: credential.id,
    publicKey: isoBase64URL.fromBuffer(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports ?? [],
  };
}

export function authenticationOptions(rp: RelyingParty) {
  return generateAuthenticationOptions({
    rpID: rp.id,
    userVerification: "preferred",
  });
}

// Returns the new signature counter, or null when the signature fails.
export async function verifyAuthentication(
  rp: RelyingParty,
  response: AuthenticationResponseJSON,
  challenge: string,
  stored: Credential,
): Promise<number | null> {
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    requireUserVerification: false,
    credential: {
      id: stored.id,
      publicKey: isoBase64URL.toBuffer(stored.publicKey),
      counter: stored.counter,
      transports: stored.transports as AuthenticatorTransport[],
    },
  }).catch(() => null);
  return result?.verified ? result.authenticationInfo.newCounter : null;
}
