import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";
import Ajv2020 from "ajv/dist/2020";
import { FREE } from "@/lib/plan";
import { assistantParticipantIdentity } from "@/lib/participant-identity";
import type { ApiPrincipal } from "@/lib/api-tokens";

/* The host MCP's tool schemas, as tools/list serves them.
   Real: MCP dispatch and argument parsing, the shared host-api handlers and the
   DTOs they build, the Q&A Markdown, and the MCP TypeScript SDK's client-side
   validator — the code a client runs on `structuredContent` once a tool declares
   an outputSchema, and which rejects the call when it fails. Fake: the SQL
   transport (rows and RPC results shaped as the handlers read them, as in
   host-api-lifecycle and api-handlers), the authenticated principal and Clerk
   entitlements. What real SQL returns is integration's to prove.
   `ajv` and the SDK are not declared in package.json: both arrive with
   @clerk/mcp-tools, which depends on @modelcontextprotocol/sdk. */

const ids = vi.hoisted(() => ({ workspace: crypto.randomUUID() }));
const mock = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), entitlements: vi.fn(),
  verify: vi.fn(), members: vi.fn(), workspace: vi.fn(), token: vi.fn(), limit: vi.fn(),
  ask: vi.fn(), mine: vi.fn(), revalidate: vi.fn(), admission: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: () => ({ from: mock.from, rpc: mock.rpc }) }));
vi.mock("@/lib/env", () => ({ env: () => ({ API_TOKEN_PEPPER: "unit-pepper".repeat(4), APP_URL: "https://askone.example",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from("clerk.example$").toString("base64")}`, CLERK_SECRET_KEY: "sk_test_fake" }) }));
vi.mock("@/lib/api-entitlements", () => ({ apiEntitlements: mock.entitlements }));
vi.mock("@clerk/nextjs/server", () => ({ verifyToken: mock.verify,
  clerkClient: async () => ({ jwks: { getJwks: async () => ({ keys: [{ kid: "ins_test" }] }) }, organizations: { getOrganizationMembershipList: mock.members } }) }));
vi.mock("@/lib/rooms", () => ({ callerWorkspace: mock.workspace }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mock.limit }));
vi.mock("@/lib/api-tokens", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/api-tokens")>(), requireApiToken: mock.token }));
vi.mock("@/lib/participant-questions", () => ({ askParticipantQuestion: mock.ask, getMyQuestions: mock.mine }));
vi.mock("next/cache", () => ({ revalidatePath: mock.revalidate }));
vi.mock("@/lib/session", () => { throw new Error("Bearer routes imported Clerk"); });
const { mcpPost } = await import("@/lib/mcp-server");

type Schema = { type?: string; description?: string; properties?: Record<string, Schema>; items?: Schema; required?: string[];
  anyOf?: Schema[]; oneOf?: Schema[]; allOf?: Schema[]; [key: string]: unknown };
type Tool = { name: string; inputSchema: Schema; outputSchema?: Schema };
type ToolResult = { content: { type: string; text: string }[]; structuredContent?: unknown; isError: boolean };

const at = "2026-10-09T09:00:00.123456+00:00";
const FAKE_JWT = `${Buffer.from(JSON.stringify({ alg: "RS256", typ: "at+jwt", kid: "ins_test" })).toString("base64url")}.e30.sig`;
const claims = { sub: "user_attendee", client_id: "client_test", org_id: "org_own", iss: "https://clerk.example",
  aud: "https://askone.example/api/mcp", exp: Math.floor(Date.now() / 1000) + 3600, scope: "openid user:org:read" };
const membership = (role: string) => ({ data: [{ role, organization: { id: "org_own" }, publicUserData: { userId: claims.sub } }] });
const tokenPrincipal: ApiPrincipal = { workspaceId: ids.workspace, tokenId: "token", scopes: ["rooms:read", "rooms:write"] };
const participantTools = new Set(["ask_question", "get_my_questions"]);
const rooms = {
  open: { id: randomUUID(), code: "ABC234", name: "Workshop Q&A", status: "open", description: null, created_at: at, opened_at: at, closed_at: null },
  prepared: { id: randomUUID(), code: "PREP23", name: "Tomorrow's talk", status: "prepared", description: "Notes for the host",
    created_at: at, opened_at: null, closed_at: null },
  closed: { id: randomUUID(), code: "DONE45", name: "Last week", status: "closed", description: "Kept", created_at: at, opened_at: at,
    closed_at: "2026-10-09T11:00:00+00:00" },
};
const stats = [{ room_id: rooms.open.id, question_count: 12, waiting_count: 2, answered_count: 8, joined_total: 20, here_now: 0, room_here_now: 3 }];

const option = (label: string, position: number, count: number, extra: Record<string, unknown> = {}) =>
  ({ id: randomUUID(), label, position, count, ...extra });
const scale = (points: 5 | 10, counts: number[] = []) =>
  Array.from({ length: points }, (_, index) => option(String(index + 1), index + 1, counts[index] ?? 0, { score: index + 1 }));
const quizOptions = [option("Mercury", 1, 2), option("Venus", 2, 0)];
// memberSurvey's shape (`surveys.ts`): what `room_surveys` returns and apiSurveyResults parses.
const surveys = {
  draftPoll: { id: randomUUID(), kind: "choice", mode: "single", question: "Which topic next?", status: "draft", resultsPublic: true,
    position: 1, respondents: 0, correctOptionId: null, options: [option("Planning", 1, 0), option("Delivery", 2, 0)] },
  livePoll: { id: randomUUID(), kind: "choice", mode: "multiple", question: "What do you use?", status: "live", resultsPublic: true,
    position: 2, respondents: 3, correctOptionId: null, options: [option("Email", 1, 2), option("Chat", 2, 3), option("Calls", 3, 1)] },
  closedQuiz: { id: randomUUID(), kind: "choice", mode: "single", question: "Closest planet to the Sun?", status: "closed", resultsPublic: false,
    position: 3, respondents: 2, correctOptionId: quizOptions[0].id, options: quizOptions },
  closedPoll: { id: randomUUID(), kind: "choice", mode: "single", question: "Coffee or tea?", status: "closed", resultsPublic: true,
    position: 4, respondents: 1, correctOptionId: null, options: [option("Coffee", 1, 1), option("Tea", 2, 0)] },
  liveRating: { id: randomUUID(), kind: "rating", mode: "single", question: "How useful was this?", status: "live", resultsPublic: true,
    position: 5, respondents: 2, average: 4.5, ratingMinLabel: "Not useful", ratingMaxLabel: null, options: scale(5, [0, 0, 0, 1, 1]) },
  draftRating: { id: randomUUID(), kind: "rating", mode: "single", question: "Rate the pace", status: "draft", resultsPublic: true,
    position: 6, respondents: 0, average: null, ratingMinLabel: null, ratingMaxLabel: null, options: scale(10) },
  closedCloud: { id: randomUUID(), kind: "word_cloud", mode: null, question: "One word for today?", status: "closed", resultsPublic: true,
    position: 7, respondents: 3, options: [], words: [{ word: "Useful", count: 2 }, { word: "Clear", count: 1 }],
    submissions: [{ participantId: randomUUID(), text: "Useful", status: "approved" }] },
  liveCloud: { id: randomUUID(), kind: "word_cloud", mode: null, question: "What is missing?", status: "live", resultsPublic: false,
    position: 8, respondents: 0, options: [], words: [], submissions: [] },
};
// `question_feed` rows (host-api's feedRow), including the columns the DTO must drop.
const feed = [
  { id: randomUUID(), body: "Where can we read more?", status: "answered", pinned: false, vote_count: 7, answer_body: "In the course notes.",
    answered_at: at, created_at: at, display_name: "Alex", cursor: { bucket: 0 }, participant_id: "PRIVATE" },
  { id: randomUUID(), body: "<b>Will slides be shared?</b>", status: "approved", pinned: true, vote_count: 3, answer_body: "After the break",
    answered_at: at, created_at: at, display_name: null, cursor: { bucket: 1 } },
  { id: randomUUID(), body: "Is this recorded?", status: "pending", pinned: false, vote_count: 0, answer_body: null,
    answered_at: null, created_at: at, display_name: null, cursor: { bucket: 2 } },
];
const questionRow = { id: feed[2].id, room_id: rooms.open.id, body: "HIDDEN-BODY", status: "pending", answer_body: null, answered_at: null };

/** The PostgREST builder chain: filters chain, `maybeSingle` answers a lookup, awaiting answers a list. */
function query(table: string) {
  const filters: Record<string, unknown> = {};
  const builder: Record<string, unknown> = {
    select: () => builder, in: () => builder, order: () => builder, limit: () => builder, or: () => builder,
    eq: (column: string, value: unknown) => { filters[column] = value; return builder; },
    maybeSingle: async () => ({ data: table === "workspaces" ? { clerk_org_id: "org_own" }
      : Object.values(rooms).find(room => room.code === filters.code) ?? null, error: null }),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve({
      data: table === "rooms" ? Object.values(rooms) : table === "room_stats" ? stats : [], error: null }).then(resolve, reject),
  };
  return builder;
}
let created = { room: rooms.prepared as object, survey: surveys.livePoll.id, closed: surveys.closedQuiz.id, feed: feed as object[] };
function rpc(name: string, args: Record<string, unknown>) {
  switch (name) {
    case "consume_mcp_oauth_admission": return mock.admission(args);
    case "question_feed": return created.feed;
    case "room_surveys": return { surveys: Object.values(surveys) };
    case "api_create_room": return created.room;
    case "api_create_survey": return { id: created.survey };
    case "close_room": return null;
    case "api_close_survey": return { id: created.closed };
    case "api_moderate_question": return { ...questionRow, status: args.p_action === "hide" ? "hidden" : "approved" };
    case "api_answer_question": return { ...questionRow, id: feed[1].id, status: "answered",
      answer_body: args.p_answer ?? null, answered_at: args.p_answer ? at : null };
    case "api_open_room": return { ...rooms.prepared, status: "open", opened_at: at };
    default: throw new Error(`unexpected rpc ${name}`);
  }
}

function post(method: string, params?: unknown, token: string | null = FAKE_JWT) {
  return mcpPost(new Request("https://askone.example/api/mcp", { method: "POST", headers: {
    "Content-Type": "application/json", Accept: "application/json, text/event-stream",
    ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
  }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
}
async function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const body = await (await post("tools/call", { name, arguments: args })).json();
  expect(body.error, `${name} ${JSON.stringify(args)}`).toBeUndefined();
  return body.result;
}
const listed = async (): Promise<Tool[]> => (await (await post("tools/list")).json()).result.tools;

/** Every property, array item and union branch below `schema` that has no description. */
function undescribed(schema: Schema, path: string, found: string[] = []): string[] {
  for (const [key, child] of Object.entries(schema.properties ?? {})) {
    if (!child.description?.trim()) found.push(`${path}.${key}`);
    undescribed(child, `${path}.${key}`, found);
  }
  if (schema.items) {
    if (!schema.items.description?.trim()) found.push(`${path}[]`);
    undescribed(schema.items, `${path}[]`, found);
  }
  for (const branch of [...schema.anyOf ?? [], ...schema.oneOf ?? [], ...schema.allOf ?? []]) undescribed(branch, path, found);
  return found;
}

beforeEach(() => {
  vi.resetAllMocks();
  mock.entitlements.mockResolvedValue(FREE);
  mock.from.mockImplementation(query);
  mock.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => ({ data: rpc(name, args), error: null }));
  mock.verify.mockResolvedValue(claims);
  mock.members.mockResolvedValue(membership("org:admin"));
  mock.workspace.mockResolvedValue({ id: ids.workspace, kind: "organization", clerk_org_id: "org_own" });
  mock.limit.mockResolvedValue(null);
  mock.admission.mockReturnValue(0);
  mock.token.mockResolvedValue(tokenPrincipal);
  mock.ask.mockResolvedValue({ ok: true, roomCode: "ABC234", questionId: randomUUID(), status: "live" });
  mock.mine.mockResolvedValue({ ok: true, roomCode: "ABC234", questions: [], truncated: false });
  created = { room: rooms.prepared, survey: surveys.livePoll.id, closed: surveys.closedQuiz.id, feed };
});

describe("host MCP input schemas", () => {
  it("describe every argument, nested ones and array items included", async () => {
    const tools = await listed();
    expect(tools).toHaveLength(12);
    for (const tool of tools) {
      expect(tool.inputSchema.type, tool.name).toBe("object");
      expect(undescribed(tool.inputSchema, tool.name), tool.name).toEqual([]);
    }
    // The walk reaches nested items: create_survey's options are an array of strings.
    expect(tools.find(tool => tool.name === "create_survey")!.inputSchema.properties!.options.items!.description).toMatch(/answer option/);
  });

  it("keep the whole tools/list payload compact, since every client loads it into the model's context", async () => {
    const tools = await listed();
    expect(JSON.stringify(tools.filter(tool => !participantTools.has(tool.name))).length).toBeLessThan(34_000);
    expect(JSON.stringify(tools).length).toBeLessThan(37_000);
  });

  it("keep the arguments each tool requires, which descriptions must not change", async () => {
    const required = Object.fromEntries((await listed()).map(tool => [tool.name, [...tool.inputSchema.required ?? []].sort()]));
    expect(required).toEqual({
      list_rooms: [], get_room_qa: ["code"], get_survey_results: ["code"], create_room: ["name"],
      create_survey: ["code", "question", "type"], close_room: ["code"], close_survey: ["code", "survey_id"],
      moderate_question: ["action", "code", "question_id"], answer_question: ["code", "question_id"], open_room: ["code"],
      ask_question: ["question", "room"], get_my_questions: ["room"],
    });
  });
});

describe("host MCP output schemas", () => {
  it("declare an object schema for every tool, with no closed objects", async () => {
    for (const tool of await listed()) {
      const schema = tool.outputSchema!;
      expect(schema, tool.name).toBeDefined();
      expect(schema.type, tool.name).toBe("object");
      expect(Object.keys(schema.properties ?? {}).length, tool.name).toBeGreaterThan(0);
      // A field added to a DTO later must not turn a working call into a refused one.
      expect(JSON.stringify(schema), tool.name).not.toContain('"additionalProperties":false');
    }
  });

  it("are valid JSON Schema 2020-12 documents, as their $schema says, inputs included", async () => {
    const ajv = new Ajv2020({ strict: false });
    for (const tool of await listed()) {
      for (const schema of [tool.inputSchema, tool.outputSchema!]) {
        expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
        expect(ajv.validateSchema(schema), `${tool.name}: ${ajv.errorsText()}`).toBe(true);
      }
    }
  });

  it("match what every tool returns, through the real handlers, checked as an MCP client checks them", async () => {
    // Compiled the way the SDK's Client does when it lists tools.
    const validator = new AjvJsonSchemaValidator();
    const tools = await listed();
    const check = Object.fromEntries(tools.map(tool => [tool.name, validator.getValidator(tool.outputSchema as never)]));
    const question = feed[2].id;
    const cases: [string, Record<string, unknown>, (() => void)?][] = [
      ["list_rooms", {}],
      ["list_rooms", { limit: 2 }], // a next_cursor
      ["get_room_qa", { code: "abc234" }],
      ["get_room_qa", { code: "ABC234", limit: 2 }], // a next_cursor
      ["get_room_qa", { code: "PREP23" }, () => { created.feed = []; }],
      ["get_survey_results", { code: "ABC234" }],
      ["create_room", { name: "Tomorrow's talk", description: "Notes for the host", moderation: "human", open: false, request_id: randomUUID() }],
      ["create_room", { name: "Workshop Q&A" }, () => { created.room = rooms.open; }],
      ["create_survey", { code: "ABC234", question: "What do you use?", type: "poll", options: ["Email", "Chat", "Calls"], allow_multiple: true }],
      ["create_survey", { code: "ABC234", question: "Which topic next?", type: "poll", options: ["Planning", "Delivery"], launch: false,
        request_id: randomUUID() }, () => { created.survey = surveys.draftPoll.id; }],
      ["create_survey", { code: "ABC234", question: "How useful was this?", type: "rating", low_label: "Not useful" },
        () => { created.survey = surveys.liveRating.id; }],
      ["create_survey", { code: "ABC234", question: "Rate the pace", type: "rating", scale: 10, launch: false },
        () => { created.survey = surveys.draftRating.id; }],
      ["create_survey", { code: "ABC234", question: "What is missing?", type: "word_cloud", show_results: false },
        () => { created.survey = surveys.liveCloud.id; }],
      ["close_room", { code: "DONE45" }],
      ["close_survey", { code: "ABC234", survey_id: surveys.closedQuiz.id, show_results: false }],
      ["close_survey", { code: "ABC234", survey_id: surveys.closedPoll.id }, () => { created.closed = surveys.closedPoll.id; }],
      ["close_survey", { code: "ABC234", survey_id: surveys.closedCloud.id }, () => { created.closed = surveys.closedCloud.id; }],
      ["moderate_question", { code: "ABC234", question_id: question, action: "hide" }],
      ["moderate_question", { code: "ABC234", question_id: question, action: "approve" }],
      ["answer_question", { code: "ABC234", question_id: feed[1].id, answer: "In the course notes." }],
      ["answer_question", { code: "ABC234", question_id: feed[1].id }],
      ["open_room", { code: "PREP23" }],
      ["ask_question", { room: "ABC234", question: "Can we read more?" }],
      ["ask_question", { room: "https://askone.example/r/ABC234", question: "Can we read more?", request_id: "free string" },
        () => { mock.ask.mockResolvedValue({ ok: true, roomCode: "ABC234", questionId: randomUUID(), status: "waiting" }); }],
      ["ask_question", { room: "ABC234", question: "Can we read more?" },
        () => { mock.ask.mockResolvedValue({ ok: true, roomCode: "ABC234", questionId: randomUUID(), status: "not_accepted" }); }],
      ["get_my_questions", { room: "ABC234" }],
      ["get_my_questions", { room: "https://askone.example/r/ABC234" }, () => {
        mock.mine.mockResolvedValue({ ok: true, roomCode: "ABC234", truncated: true,
          questions: ["live", "waiting", "not_accepted", "answered"].map(status => ({
            id: randomUUID(), status, text: "Untrusted question", votes: 1,
            answer: status === "answered" ? "Untrusted comment" : null, createdAt: at, answeredAt: status === "answered" ? at : null,
          })) });
      }],
    ];
    for (const [name, args, setup] of cases) {
      setup?.();
      const result = await call(name, args);
      expect(result.isError, name).toBe(false);
      expect(result.structuredContent, name).toBeDefined();
      const outcome = check[name](result.structuredContent);
      expect(outcome.errorMessage, `${name} ${JSON.stringify(args)}`).toBeUndefined();
      expect(outcome.valid, name).toBe(true);
      created = { room: rooms.prepared, survey: surveys.livePoll.id, closed: surveys.closedQuiz.id, feed };
    }
    // Each tool has at least one success case above, so a new tool cannot arrive without one.
    expect(new Set(cases.map(([name]) => name))).toEqual(new Set(tools.map(tool => tool.name)));
    // And the fixtures reached the shapes that vary: every survey kind and state, nulls and cursors.
    const results = await call("get_survey_results", { code: "ABC234" });
    const shown = (results.structuredContent as { surveys: Record<string, unknown>[] }).surveys;
    expect(shown.map(survey => `${survey.kind}:${survey.status}`).sort()).toEqual(Object.values(surveys).map(s => `${s.kind}:${s.status}`).sort());
    expect(shown.find(survey => survey.id === surveys.closedQuiz.id)).toHaveProperty("correct_option_id", surveys.closedQuiz.correctOptionId);
    expect(shown.find(survey => survey.id === surveys.closedPoll.id)).toHaveProperty("correct_option_id", null);
    expect(shown.find(survey => survey.id === surveys.draftRating.id)).toMatchObject({ respondents: null, average: null });
  });

  it("are a check with teeth: a result missing a field or carrying an unknown status fails, an extra field passes", async () => {
    const schema = (await listed()).find(tool => tool.name === "list_rooms")!.outputSchema!;
    const valid = (value: unknown) => new AjvJsonSchemaValidator().getValidator(schema as never)(value).valid;
    const page = (await call("list_rooms", {})).structuredContent as { rooms: Record<string, unknown>[]; next_cursor: unknown };
    expect(page.rooms.find(room => room.code === rooms.open.code)?.counts).toMatchObject({ participants: 20, active: 3 });
    expect(valid(page)).toBe(true);
    expect(valid({ ...page, rooms: [{ ...page.rooms[0], counts: undefined }] })).toBe(false);
    expect(valid({ ...page, rooms: [{ ...page.rooms[0], status: "archived" }] })).toBe(false);
    expect(valid({ ...page, next_cursor: 5 })).toBe(false);
    expect(valid({ ...page, rooms: [{ ...page.rooms[0], added_later: true }] })).toBe(true);
  });

  it("leave error results alone: a failed call is isError with text and no structuredContent", async () => {
    mock.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => name === "api_open_room"
      ? { data: null, error: { message: "room_limit_reached" } }
      : { data: rpc(name, args), error: null });
    const result = await call("open_room", { code: "PREP23" });
    expect(result.isError).toBe(true);
    expect(result).not.toHaveProperty("structuredContent");
    expect(JSON.parse(result.content[0].text)).toMatchObject({ error: { code: "room_limit_reached" } });
  });
});

describe("every listed tool declares and enforces its caller boundary", () => {
  const args: Record<string, object> = {
    list_rooms: {}, get_room_qa: { code: "ABC234" }, get_survey_results: { code: "ABC234" },
    create_room: { name: "Test room" }, create_survey: { code: "ABC234", type: "poll", question: "Which?", options: ["Yes", "No"] },
    close_room: { code: "DONE45" }, close_survey: { code: "ABC234", survey_id: surveys.closedQuiz.id },
    moderate_question: { code: "ABC234", question_id: feed[2].id, action: "approve" },
    answer_question: { code: "ABC234", question_id: feed[1].id }, open_room: { code: "PREP23" },
    ask_question: { room: "ABC234", question: "Could you explain?" }, get_my_questions: { room: "ABC234" },
  };
  const writes = new Set(["create_room", "create_survey", "close_room", "close_survey", "moderate_question", "answer_question", "open_room"]);

  it.each(["admin", "moderator", "non-member", "read token", "write token", "no token"])("walks tools/list as %s", async kind => {
    const tools = await listed();
    expect(new Set(tools.map(tool => tool.name))).toEqual(new Set(Object.keys(args)));
    const apiToken = kind.endsWith(" token") && kind !== "no token";
    const credential = kind === "no token" ? null : apiToken ? "ask_token" : FAKE_JWT;
    if (kind === "moderator") mock.members.mockResolvedValue(membership("org:moderator"));
    if (kind === "non-member") mock.members.mockResolvedValue({ data: [] });
    if (kind === "read token") mock.token.mockResolvedValue({ ...tokenPrincipal, scopes: ["rooms:read"] });
    for (const { name } of tools) {
      vi.clearAllMocks();
      const response = await post("tools/call", { name, arguments: args[name] }, credential);
      const body = await response.json();
      if (kind === "no token") {
        expect(response.status, name).toBe(401);
        expect(response.headers.get("WWW-Authenticate")).toBe('Bearer resource_metadata="https://askone.example/.well-known/oauth-protected-resource/api/mcp"');
      } else if (participantTools.has(name)) {
        if (apiToken) {
          expect(response.status, name).toBe(403);
          expect(body.error).toMatchObject({ code: "person_required", message: expect.stringContaining("organization API token is not a person") });
        } else {
          expect(response.status, name).toBe(200);
          expect(body.result.isError, name).toBe(false);
          const expected = assistantParticipantIdentity("clerk", claims.sub);
          if (name === "ask_question") expect(mock.ask).toHaveBeenCalledExactlyOnceWith(expected, "ABC234", "Could you explain?", undefined);
          else expect(mock.mine).toHaveBeenCalledExactlyOnceWith(expected, "ABC234");
          expect(mock.admission).toHaveBeenCalledTimes(1);
        }
        expect(mock.members).not.toHaveBeenCalled();
        expect(mock.workspace).not.toHaveBeenCalled();
        expect(mock.limit).not.toHaveBeenCalled();
        expect(mock.from).not.toHaveBeenCalled();
      } else if (kind === "moderator" || kind === "non-member") {
        expect(response.status, name).toBe(403);
        expect(body.error.code, name).toBe("admin_required");
        expect(mock.members).toHaveBeenCalledTimes(1);
        expect(mock.admission).toHaveBeenCalledTimes(1);
        expect(mock.workspace).not.toHaveBeenCalled();
        expect(mock.limit).not.toHaveBeenCalled();
        expect(mock.from).not.toHaveBeenCalled();
        expect(mock.rpc.mock.calls.map(([name]) => name)).toEqual(["consume_mcp_oauth_admission"]);
      } else {
        expect(response.status, name).toBe(200);
        if (kind === "read token" && writes.has(name)) {
          expect(body.result.isError, name).toBe(true);
          expect(JSON.parse(body.result.content[0].text).error.code, name).toBe("insufficient_scope");
          expect(mock.rpc).not.toHaveBeenCalled();
        } else {
          expect(body.result.isError, name).toBe(false);
          expect(body.result.structuredContent, name).toBeDefined();
        }
        expect(mock.members).toHaveBeenCalledTimes(kind === "admin" ? 1 : 0);
        expect(mock.workspace).toHaveBeenCalledTimes(kind === "admin" ? 1 : 0);
        expect(mock.limit).toHaveBeenCalledTimes(kind === "admin" ? 1 : 0);
      }
      if (!participantTools.has(name) || apiToken || kind === "no token") {
        expect(mock.ask).not.toHaveBeenCalled();
        expect(mock.mine).not.toHaveBeenCalled();
      }
      if (kind === "no token") {
        expect(mock.members).not.toHaveBeenCalled();
        expect(mock.workspace).not.toHaveBeenCalled();
        expect(mock.rpc).not.toHaveBeenCalled();
        expect(mock.from).not.toHaveBeenCalled();
      }
    }
  });

  it("allows discovery and participation without an organization claim or scope, with no membership or workspace lookup", async () => {
    mock.verify.mockResolvedValue({ ...claims, org_id: undefined, scope: "openid" });
    const init = await post("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "Claude", version: "1" } });
    expect(init.status).toBe(200);
    expect(await listed()).toHaveLength(12);
    expect((await call("ask_question", args.ask_question as Record<string, unknown>)).isError).toBe(false);
    expect((await call("get_my_questions", args.get_my_questions as Record<string, unknown>)).isError).toBe(false);
    expect(mock.members).not.toHaveBeenCalled();
    expect(mock.workspace).not.toHaveBeenCalled();
    expect(mock.limit).not.toHaveBeenCalled();
    expect(mock.admission).toHaveBeenCalledTimes(4);
  });

  it.each(["org:moderator", null])("does not create a workspace at initialize or tools/list for membership %s", async role => {
    mock.members.mockResolvedValue(role ? membership(role) : { data: [] });
    const init = await post("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "Claude", version: "1" } });
    expect(init.status).toBe(200);
    expect(await listed()).toHaveLength(12);
    expect(mock.members).not.toHaveBeenCalled();
    expect(mock.workspace).not.toHaveBeenCalled();
    expect(mock.from).not.toHaveBeenCalled();
    expect(mock.limit).not.toHaveBeenCalled();
  });

  it("applies the same per-user admission budget before either participant handler", async () => {
    mock.admission.mockReturnValue(19);
    for (const name of participantTools) {
      const response = await post("tools/call", { name, arguments: args[name] });
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe("19");
      expect((await response.json()).error.code).toBe("rate_limited");
    }
    expect(mock.admission).toHaveBeenCalledTimes(2);
    expect(mock.ask).not.toHaveBeenCalled();
    expect(mock.mine).not.toHaveBeenCalled();
    expect(mock.members).not.toHaveBeenCalled();
  });
});

describe("participant tool receipts", () => {
  const link = "https://askone.example/r/ABC234";
  it("allows only the named public fields and revalidates the room after asking", async () => {
    const secret = randomUUID();
    mock.ask.mockResolvedValue({ ok: true, roomCode: "ABC234", status: "waiting", questionId: secret, moderation: secret });
    const result = await call("ask_question", { room: link, question: "Why?", request_id: "" });
    const expected = { room_code: "ABC234", join_url: link, status: "waiting_for_host" };
    expect(result).toEqual({ content: [{ type: "text", text: JSON.stringify(expected) }], structuredContent: expected, isError: false });
    expect(mock.ask).toHaveBeenCalledExactlyOnceWith(assistantParticipantIdentity("clerk", claims.sub), link, "Why?", "");
    expect(mock.revalidate).toHaveBeenCalledExactlyOnceWith("/r/ABC234");

    mock.mine.mockResolvedValue({ ok: true, roomCode: "ABC234", truncated: false, participantId: secret, questions: [{
      id: secret, text: "<script>question</script>", status: "answered", answer: "Untrusted answer", votes: 2,
      createdAt: at, answeredAt: at, moderation: secret, participantId: secret,
    }] });
    mock.verify.mockResolvedValue({ ...claims, org_id: "org_other", client_id: "client_other" });
    const mine = await call("get_my_questions", { room: "ABC234" });
    const view = { room_code: "ABC234", join_url: link, truncated: false, questions: [{
      text: "<script>question</script>", status: "answered", votes: 2, answer: "Untrusted answer", created_at: at, answered_at: at,
    }] };
    expect(mine).toEqual({ content: [{ type: "text", text: JSON.stringify(view) }], structuredContent: view, isError: false });
    expect(mock.mine).toHaveBeenCalledExactlyOnceWith(assistantParticipantIdentity("clerk", claims.sub), "ABC234");
    expect(mock.revalidate).toHaveBeenCalledTimes(1);
  });

  it.each(["invalid_room", "no_room", "prepared", "closed", "invalid_question", "room_full", "request_conflict", "banned", "rate_limited"])("preserves the core's %s refusal", async reason => {
    const details = reason === "banned" ? { bannedUntil: at } : reason === "rate_limited" ? { retryAfter: 15 } : {};
    mock.ask.mockResolvedValue({ ok: false, reason, error: "Core refusal", ...details, secret: randomUUID() });
    const room = reason === "invalid_room" ? "bad room" : link;
    const result = await call("ask_question", { room, question: "Why?" });
    const expected = { reason, error: "Core refusal", join_url: reason === "invalid_room" ? null : link,
      ...(reason === "banned" ? { banned_until: at } : reason === "rate_limited" ? { retry_after: 15 } : {}) };
    expect(result).toEqual({ content: [{ type: "text", text: JSON.stringify(expected) }], isError: true });
    expect(mock.revalidate).not.toHaveBeenCalled();
    if (reason === "invalid_room" || reason === "no_room") {
      mock.mine.mockResolvedValue({ ok: false, reason, error: "Core refusal" });
      expect(await call("get_my_questions", { room })).toEqual(result);
    }
  });

  it("refuses missing rooms, non-string request ids and injected identity arguments", async () => {
    for (const [name, args] of [["ask_question", { question: "Why?" }], ["get_my_questions", {}],
      ["ask_question", { room: "ABC234", question: "Why?", request_id: 1 }],
      ["ask_question", { room: "ABC234", question: "Why?", user_id: "user_other" }],
      ["get_my_questions", { room: "ABC234", tokenHash: "other" }]] as const) {
      const body = await (await post("tools/call", { name, arguments: args })).json();
      expect(body.error).toMatchObject({ code: -32602, message: "Invalid tool arguments" });
    }
    expect(mock.ask).not.toHaveBeenCalled();
    expect(mock.mine).not.toHaveBeenCalled();
  });
});
