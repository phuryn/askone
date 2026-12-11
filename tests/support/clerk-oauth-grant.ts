// Synthetic claim values preserve the shape consumed by the offline verifier tests.
export const clerkOAuthGrant = {
  header: { alg: "RS256", kid: "local-test", typ: "at+jwt" },
  payload: {
    aud: "https://askone.example/api/mcp", client_id: "fixture-client",
    exp: 1791374779, iat: 1791288378,
    iss: "https://clerk.example", jti: "fixture-jti",
    nbf: 1791288368, org_id: "org_fixture",
    scope: "openid profile email user:org:read offline_access",
    sub: "user_fixture",
  },
};
