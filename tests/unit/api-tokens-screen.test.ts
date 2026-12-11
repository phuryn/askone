import { createElement, isValidElement, useEffect, useRef, useState, useTransition, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/app/token-actions", () => ({
  createToken: vi.fn(),
  loadApiTokens: vi.fn(),
  revokeToken: vi.fn(),
}));
vi.mock("react", async importOriginal => {
  const react = await importOriginal<typeof import("react")>();
  return {
    ...react,
    useState: vi.fn(react.useState),
    useTransition: vi.fn(react.useTransition),
    useRef: vi.fn(react.useRef),
    useEffect: vi.fn(react.useEffect),
  };
});

import { createToken, loadApiTokens, revokeToken } from "@/app/token-actions";
import { Field, MonoAction } from "@/components/kit";
import { ApiTokens } from "@/components/screens/ApiTokens";
import type { TokenSummary } from "@/lib/api-tokens";
import {
  ORGANIZATION_CHANGED_ERROR,
  ORGANIZATION_CHANGED_LOAD_ERROR,
  ORGANIZATION_CHANGED_TOKEN_REFRESH_ERROR,
  ORGANIZATION_FIELD,
} from "@/lib/organization-binding";

const load = vi.mocked(loadApiTokens);
const create = vi.mocked(createToken);
const revoke = vi.mocked(revokeToken);

const tokenA: TokenSummary = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Org A token",
  kid: "kid-aaaa-1234",
  scopes: ["rooms:read", "rooms:write"],
  created_at: "2026-10-06T09:12:03.001Z",
  last_used_at: null,
  revoked_at: null,
};

const tokenA2: TokenSummary = {
  id: "00000000-0000-4000-8000-000000000002",
  name: "FAQ assistant",
  kid: "kid-bbbb-5678",
  scopes: ["rooms:read", "rooms:write"],
  created_at: "2026-10-07T09:12:03.001Z",
  last_used_at: null,
  revoked_at: null,
};

beforeEach(() => {
  load.mockReset();
  create.mockReset();
  revoke.mockReset();
});

function walk(node: ReactNode, visit: (element: ReactElement) => void) {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit);
    return;
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) return;
  visit(node);
  if (node.props.children !== undefined) walk(node.props.children, visit);
}

function mountApiTokens(initial: ComponentProps<typeof ApiTokens>) {
  let props = initial;
  const states: unknown[] = [];
  const refs: { current: unknown }[] = [];
  const transitions: Promise<unknown>[] = [];
  type Effect = Parameters<typeof useEffect>[0];
  let effectDeps: readonly unknown[] | undefined;
  let effectCleanup: ReturnType<Effect>;
  let pendingEffect: Effect | undefined;
  let tree!: ReactElement;

  function Harness() {
    for (const index of [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
      vi.mocked(useState<unknown>).mockImplementationOnce((value?: unknown) => {
        if (!(index in states)) states[index] = typeof value === "function" ? (value as () => unknown)() : value;
        return [states[index], next => {
          states[index] = typeof next === "function" ? (next as (previous: unknown) => unknown)(states[index]) : next;
        }];
      });
    }
    vi.mocked(useTransition).mockImplementationOnce(() => [false, work => {
      transitions.push(Promise.resolve(work()));
    }]);
    for (const index of [0, 1, 2]) {
      vi.mocked(useRef<unknown>).mockImplementationOnce((value?: unknown) => {
        if (!(index in refs)) refs[index] = { current: value };
        return refs[index];
      });
    }
    vi.mocked(useEffect).mockImplementationOnce((effect, deps) => {
      const changed = !effectDeps || !deps || deps.length !== effectDeps.length
        || deps.some((dep, i) => !Object.is(dep, effectDeps![i]));
      if (changed) {
        pendingEffect = effect;
        effectDeps = deps;
      }
    });
    tree = ApiTokens(props);
    return tree;
  }

  async function render(next?: Partial<ComponentProps<typeof ApiTokens>>) {
    if (next) props = { ...props, ...next };
    const html = renderToStaticMarkup(createElement(Harness));
    if (pendingEffect) {
      const run = pendingEffect;
      pendingEffect = undefined;
      if (typeof effectCleanup === "function") effectCleanup();
      effectCleanup = run();
      if (transitions.length > 0) {
        await Promise.all(transitions.splice(0));
        return renderToStaticMarkup(createElement(Harness));
      }
    }
    return html;
  }

  async function submitCreate(name: string) {
    let action: ((form: FormData) => void) | undefined;
    walk(tree, element => {
      if (element.type === Field && typeof (element.props as { action?: (form: FormData) => void }).action === "function") {
        action = (element.props as { action: (form: FormData) => void }).action;
      }
    });
    if (!action) throw new Error("No create token form found");
    const form = new FormData();
    form.set("name", name);
    action(form);
    if (transitions.length > 0) await Promise.all(transitions.splice(0));
    return render();
  }

  async function clickMonoAction(label: string) {
    let onClick: (() => void) | undefined;
    walk(tree, element => {
      if (element.type === MonoAction && (element.props as { children?: ReactNode }).children === label) {
        onClick = (element.props as { onClick?: () => void }).onClick;
      }
    });
    if (!onClick) throw new Error(`No MonoAction named ${label}`);
    onClick();
    if (transitions.length > 0) await Promise.all(transitions.splice(0));
    return render();
  }

  return { render, submitCreate, clickMonoAction };
}

describe("API tokens screen binding, reload on match and post-create wording", () => {
  it("reloads the bound organization's list when the organization matches again after a refused first load, without ever loading another organization", async () => {
    load
      .mockResolvedValueOnce({ code: "organization_changed", error: ORGANIZATION_CHANGED_LOAD_ERROR })
      .mockResolvedValueOnce({ tokens: [tokenA], organization: "org-a" });

    const screen = mountApiTokens({ organization: "org-a" });
    const refused = await screen.render();
    expect(load).toHaveBeenCalledExactlyOnceWith({ organization: "org-a" });
    expect(refused).toContain(ORGANIZATION_CHANGED_LOAD_ERROR);
    expect(refused).not.toContain(ORGANIZATION_CHANGED_ERROR);
    expect(refused).not.toContain("No active API tokens.");

    // Switching to org B marks the view mismatched and must never load org B.
    const switchedToB = await screen.render({ organization: "org-b" });
    expect(load).toHaveBeenCalledTimes(1);
    expect(switchedToB).toContain(ORGANIZATION_CHANGED_LOAD_ERROR);

    // Switching back to org A reloads org A's list and clears the refusal.
    const backToA = await screen.render({ organization: "org-a" });
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenNthCalledWith(2, { organization: "org-a" });
    expect(backToA).toContain("Org A token");
    expect(backToA).not.toContain(ORGANIZATION_CHANGED_LOAD_ERROR);
    expect(backToA).not.toContain(ORGANIZATION_CHANGED_ERROR);
  });

  it("shows the token-created refresh notice instead of nothing-was-saved when the org flips between create and refresh, and keeps the secret across a later reload", async () => {
    load
      .mockResolvedValueOnce({ tokens: [tokenA], organization: "org-a" })
      .mockResolvedValueOnce({ code: "organization_changed", error: ORGANIZATION_CHANGED_LOAD_ERROR })
      .mockResolvedValueOnce({ tokens: [tokenA, tokenA2], organization: "org-a" });
    create.mockResolvedValueOnce({ plaintext: "ask_secret_once_123" });

    const screen = mountApiTokens({ organization: "org-a" });
    await screen.render();

    const afterCreate = await screen.submitCreate("FAQ assistant");
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0][0].get(ORGANIZATION_FIELD)).toBe("org-a");
    expect(load).toHaveBeenNthCalledWith(2, { organization: "org-a" });
    expect(afterCreate).toContain("ask_secret_once_123");
    expect(afterCreate).toContain(ORGANIZATION_CHANGED_TOKEN_REFRESH_ERROR.replaceAll("'", "&#x27;"));
    expect(afterCreate).not.toContain("nothing was saved");

    // Switching away and back while the secret dialog is still open refreshes
    // the list behind it without dropping the once-shown plaintext.
    await screen.render({ organization: undefined });
    const recovered = await screen.render({ organization: "org-a" });
    expect(load).toHaveBeenCalledTimes(3);
    expect(load).toHaveBeenNthCalledWith(3, { organization: "org-a" });
    expect(recovered).toContain("ask_secret_once_123");
    expect(recovered).toContain("FAQ assistant");
    expect(recovered).not.toContain(ORGANIZATION_CHANGED_TOKEN_REFRESH_ERROR.replaceAll("'", "&#x27;"));
  });

  it("revokes against the bound organization and removes the token from the list", async () => {
    load.mockResolvedValueOnce({ tokens: [tokenA], organization: "org-a" });
    revoke.mockResolvedValueOnce({ success: "Token revoked." });

    // The list entry's own line: the dialog's title also names the token, and
    // this harness attaches no ref, so `revokeDialog.current?.close()` never
    // fires the Overlay's onClose and the title stays in the markup.
    const listEntry = `ask_${tokenA.kid.slice(0, 8)}…`;
    const screen = mountApiTokens({ organization: "org-a" });
    expect(await screen.render()).toContain(listEntry);
    await screen.clickMonoAction("Revoke");
    const revoked = await screen.clickMonoAction("Revoke token");
    expect(revoke).toHaveBeenCalledOnce();
    expect(revoke.mock.calls[0][0].get("id")).toBe(tokenA.id);
    expect(revoke.mock.calls[0][0].get(ORGANIZATION_FIELD)).toBe("org-a");
    expect(revoked).toContain("Token revoked.");
    expect(revoked).not.toContain(listEntry);
  });
});
