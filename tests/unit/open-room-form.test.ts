import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Real form and kit markup; the server action is inert. The browser suite
// exercises changing Starts, implicit submission and the persisted lifecycle.
vi.mock("@/app/actions", () => ({ openRoom: vi.fn(), updatePreparedRoom: vi.fn() }));
import { NewRoom, OpenRoomForm, enterSubmits, nextNewRoomBinding } from "@/components/screens/OpenRoomForm";
import { HOST_INSTRUCTIONS } from "@/lib/room-copy";
import { PreparedRoomEditor } from "@/components/screens/PreparedRoomEditor";

function expectOptionalStartsName(markup: string) {
  const input = markup.match(/<input\b[^>]*type="datetime-local"[^>]*>/)?.[0];
  expect(input).toBeDefined();
  const id = input!.match(/\bid="([^"]+)"/)?.[1];
  const hint = input!.match(/\baria-describedby="([^"]+)"/)?.[1];
  expect(id).toBeTruthy();
  expect(hint).toBe(`${id}-hint`);
  expect(input).not.toMatch(/\baria-label(?:ledby)?=/);
  expect(markup).toContain(`<label class="label" for="${id}">Starts (optional)</label>`);
  expect(markup).toContain(`<span class="field__hint" id="${hint}">`);
}

describe("new room choices", () => {
  it.each([undefined, false, true])("shows the saved email choice %s only when offered", lastAnswersByEmail => {
    const markup = renderToStaticMarkup(createElement(NewRoom, { organization: "org-a", lastAnswersByEmail }));
    const input = markup.match(/<input\b[^>]*name="answersByEmail"[^>]*>/)?.[0];
    if (lastAnswersByEmail === undefined) {
      expect(markup).not.toMatch(/answersByEmail|Answers by email|answers-by-email/);
      return;
    }
    expect(input).toContain('type="checkbox"');
    expect(input).toContain("aria-describedby");
    expect(input!.includes('checked=""')).toBe(lastAnswersByEmail);
    expect(markup).toContain('href="/docs/answers-by-email"');
    expect(markup).toContain(`People can follow their questions to get your written answers by email. ${HOST_INSTRUCTIONS}`);
    expect(markup).toContain("We remember your organization’s last email choice.");
    expect(markup).not.toContain("Moderation always starts on AI");
  });

  // A dialog since `2026-11-07` (owner: "this should be a popup"). The dialog
  // and its one form stay mounted while closed, so a draft and its request id
  // survive a close; the browser suite proves a created room closes it.
  it("starts with a closed dialog and keeps the same form mounted inside it", () => {
    const markup = renderToStaticMarkup(createElement(NewRoom, { organization: "org-a" }));
    expect(markup).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"[^>]*aria-controls="new-room-form"/);
    expect(markup).toMatch(/<dialog[^>]*id="new-room-form"[^>]*aria-label="New room"/);
    expect(markup).not.toMatch(/<dialog[^>]*\bopen\b/);
    const nameInput = markup.match(/<input\b[^>]*\bname="name"[^>]*>/)?.[0];
    expect(nameInput, "the name field is the dialog's first focus").toContain('data-overlay-autofocus=""');
    const orgInput = markup.match(/<input\b[^>]*\bname="organization"[^>]*>/)?.[0];
    expect(orgInput).toContain('type="hidden"');
    expect(orgInput).toContain('value="org-a"');
    expect(markup.match(/<form\b/g)).toHaveLength(1);
    expect(markup).toContain('id="open-room"');
    expect(markup).toContain("Save as upcoming");
    expect(markup).not.toMatch(/\bprepared\b|Save for later|Create and open now/i);
  });

  it("renders no New room button or dialog when a member lacks room:manage", () => {
    const markup = renderToStaticMarkup(createElement(NewRoom, {
      canManage: false,
      organization: "org-b",
      fallback: createElement("p", null, "Moderator head"),
    }));
    expect(markup).toContain("Moderator head");
    expect(markup).not.toContain("New room");
    expect(markup).not.toContain("<dialog");
    expect(markup).not.toContain('id="open-room"');
  });

  it("keeps A's binding across an A→B→A switch while closed, and rebinds B clean only on open", () => {
    const orgA = { organization: "org-a", disabled: false, preparedDisabled: false, limit: 1 };
    const orgAUpdated = { organization: "org-a", disabled: true, preparedDisabled: false, limit: 1 };
    const orgB = { organization: "org-b", disabled: true, preparedDisabled: false, limit: 10 };

    expect(nextNewRoomBinding(null, orgA, false)).toEqual(orgA);
    expect(nextNewRoomBinding(orgA, { ...orgA }, false)).toBe(orgA);
    expect(nextNewRoomBinding(orgA, orgAUpdated, false)).toEqual(orgAUpdated);

    // Cross-tab switch A→B→A while closed keeps A's binding and retry identity.
    const afterB = nextNewRoomBinding(orgA, orgB, false);
    expect(afterB).toBe(orgA);
    const backToA = nextNewRoomBinding(afterB, orgA, false);
    expect(backToA).toBe(orgA);
    expect(nextNewRoomBinding(backToA, orgA, true)).toBe(orgA);

    // Same-tab switch A→B while closed starts B clean when opened.
    const switchedToB = nextNewRoomBinding(orgA, orgB, false);
    expect(switchedToB).toBe(orgA);
    expect(nextNewRoomBinding(switchedToB, orgB, true)).toEqual(orgB);
  });
  // The available action leads (design review `2026-11-06`): when the plan
  // refuses Open now, Save as upcoming is first, primary and Enter's target,
  // and the refused one follows as a disabled ghost with its reason beside it.
  it.each([
    { disabled: false, preparedDisabled: false, order: ["Open now", "Save as upcoming"], enabled: [true, true] },
    { disabled: true, preparedDisabled: false, order: ["Save as upcoming", "Open now"], enabled: [true, false] },
    { disabled: false, preparedDisabled: true, order: ["Open now", "Save as upcoming"], enabled: [true, false] },
    { disabled: true, preparedDisabled: true, order: ["Open now", "Save as upcoming"], enabled: [false, false] },
  ])("keeps each action behind only its own quota: $disabled / $preparedDisabled", ({ disabled, preparedDisabled, order, enabled }) => {
    const markup = renderToStaticMarkup(createElement(OpenRoomForm, { organization: "org-a", disabled, preparedDisabled }));
    const buttons = [...markup.matchAll(/<button ([^>]+)>([^<]+)<\/button>/g)].map(match => ({
      attributes: match[1], label: match[2], enabled: !match[1].includes('disabled=""'),
    })).filter(button => button.label === "Open now" || button.label === "Save as upcoming");
    expect(buttons.map(button => button.label)).toEqual(order);
    expect(buttons.map(button => button.enabled)).toEqual(enabled);
    expect(buttons[0].attributes).toContain("btn--primary");
    expect(buttons[1].attributes).toContain("btn--ghost");
    const open = buttons.find(button => button.label === "Open now")!;
    const save = buttons.find(button => button.label === "Save as upcoming")!;
    expect(open.attributes).toContain('formNoValidate=""');
    expect(save.attributes).not.toContain("formNoValidate");
    // A refused action names its reason, and the reason is the next thing after it.
    for (const button of buttons.filter(item => !item.enabled)) {
      const described = button.attributes.match(/aria-describedby="([^"]+)"/)?.[1];
      expect(described, `${button.label} is described by its reason`).toBeTruthy();
      const reason = markup.match(new RegExp(`<button [^>]*aria-describedby="${described}"[^>]*>[^<]+</button><span class="field__hint" id="${described}">([^<]+)</span>`))?.[1];
      expect(reason, `${button.label}'s reason sits beside it`).toMatch(button.label === "Open now" ? /^Close the open room first/ : /^All \d+ upcoming slots are in use/);
    }
    // Said once, beside the control, not again in the meta row under Cancel.
    if (disabled) expect(markup.split("Close the open room first").length - 1).toBe(1);
    expect(markup).not.toContain("Starts applies to Prepare");
    // With saving refused, the hint would promise a default that cannot happen.
    expect(markup).toContain(preparedDisabled ? "A start time needs Save as upcoming."
      : "Adding a start time makes Save as upcoming the default. The room will not open automatically.");
    expect(markup).toContain('aria-label="Choose date and time"');
    expectOptionalStartsName(markup);
  });

  // Review round 1, `2026-11-07`: with every upcoming slot in use, a typed
  // start time made Open now the first button, so Enter opened the room live
  // and dropped the time. Enter does nothing in exactly that state.
  it("never lets Enter open a room live when the person asked for a start time", () => {
    expect(enterSubmits("prepare", "open")).toBe(false);
    expect(enterSubmits("prepare", "prepare")).toBe(true);
    expect(enterSubmits("open", "open")).toBe(true);
    expect(enterSubmits("open", "prepare")).toBe(true);
  });

  it("gives the prepared editor the same calendar with a hint about editing its label, not changing its action", () => {
    const markup = renderToStaticMarkup(createElement(PreparedRoomEditor, {
      code: "ABC123", name: "Workshop", startsAt: "2027-03-25T15:30", startsTz: "Europe/Warsaw",
    }));
    expect(markup).toContain('aria-label="Choose date and time"');
    expect(markup).toMatch(/<span class="field__hint"[^>]*>Europe\/Warsaw\. This time is a label; the room opens when you choose Open now\.<\/span>/);
    expect(markup).toContain("Save details");
    expect(markup).not.toContain("Save as upcoming");
    expect(markup).toMatch(/<input[^>]*step="any"[^>]*type="datetime-local"/);
    expectOptionalStartsName(markup);
  });
});
