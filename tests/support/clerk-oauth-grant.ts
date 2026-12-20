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

// The stabilized tool directory contract, used by the live grant acceptance.
export const hostMcpToolNames = [
  "answer_question", "ask_question", "close_room", "close_survey", "create_room", "create_survey",
  "get_my_questions", "get_room_qa", "get_survey_results", "list_rooms", "moderate_question", "open_room",
] as const;
