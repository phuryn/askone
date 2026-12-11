import { createElement, isValidElement, useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions", () => ({ openRoom: vi.fn(), updatePreparedRoom: vi.fn() }));
vi.mock("react", async importOriginal => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useState: vi.fn(react.useState) };
});

import { Btn, Overlay } from "@/components/kit";
import { NewRoom, OpenRoomForm } from "@/components/screens/OpenRoomForm";

function walk(node: ReactNode, visit: (element: ReactElement) => void) {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit);
    return;
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) return;
  visit(node);
  if (node.props.children !== undefined) walk(node.props.children, visit);
}

function mountNewRoom(initial: ComponentProps<typeof NewRoom>) {
  let props = initial;
  const slots: unknown[] = [];
  let tree!: ReactElement;
  function Harness() {
    for (const index of [0, 1, 2]) {
      vi.mocked(useState<unknown>).mockImplementationOnce((value?: unknown) => {
        if (!(index in slots)) slots[index] = typeof value === "function" ? (value as () => unknown)() : value;
        return [slots[index], next => {
          slots[index] = typeof next === "function" ? (next as (previous: unknown) => unknown)(slots[index]) : next;
        }];
      });
    }
    tree = NewRoom(props);
    return tree;
  }
  const render = (next?: Partial<ComponentProps<typeof NewRoom>>) => {
    if (next) props = { ...props, ...next };
    return renderToStaticMarkup(createElement(Harness));
  };
  const overlay = () => {
    let found: ReactElement<{ open?: boolean; onClose?: () => void; children?: ReactNode }> | undefined;
    walk(tree, element => {
      if (element.type === Overlay) found = element as typeof found;
    });
    return found;
  };
  const form = () => {
    let found: ReactElement<ComponentProps<typeof OpenRoomForm>> | undefined;
    walk(tree, element => {
      if (element.type === OpenRoomForm) found = element as typeof found;
    });
    return found;
  };
  const trigger = () => {
    let found: ReactElement<{ onClick?: () => void; "aria-controls"?: string }> | undefined;
    walk(tree, element => {
      if (element.type === Btn && (element.props as { "aria-controls"?: string })["aria-controls"] === "new-room-form") {
        found = element as typeof found;
      }
    });
    return found;
  };
  return {
    render,
    overlay,
    form,
    open() {
      const button = trigger();
      if (!button?.props.onClick) throw new Error("No New room button rendered");
      button.props.onClick();
      return render();
    },
    close() {
      const dialog = overlay();
      if (!dialog?.props.onClose) throw new Error("No New room dialog mounted");
      dialog.props.onClose();
      return render();
    },
  };
}

describe("New room dialog persistence and rebinding", () => {
  it("keeps an open dialog mounted and bound to A when room:manage flips on refresh, then unmounts it on close", () => {
    const dialog = mountNewRoom({
      canManage: true,
      organization: "org-a",
      actions: createElement("a", { href: "/rooms/branding" }, "Branding"),
      fallback: createElement("p", null, "Moderator view"),
    });
    expect(dialog.render()).toContain("New room");
    dialog.open();
    expect(dialog.overlay()?.props.open).toBe(true);
    expect(dialog.form()?.key).toBe("org-a");
    expect(dialog.form()?.props.organization).toBe("org-a");

    // Cross-tab switch to org B where the member is only a moderator.
    const behindModal = dialog.render({ canManage: false, organization: "org-b", actions: undefined });
    expect(behindModal).toContain("Moderator view");
    expect(behindModal).not.toContain('href="/rooms/branding"');
    expect(behindModal).not.toContain('aria-controls="new-room-form"');
    expect(dialog.overlay()?.props.open).toBe(true);
    expect(dialog.form()?.key).toBe("org-a");
    expect(dialog.form()?.props.organization).toBe("org-a");
    expect(behindModal).toContain('value="org-a"');
    expect(behindModal).not.toContain('value="org-b"');

    // Closing while lacking room:manage unmounts the dialog cleanly.
    const closed = dialog.close();
    expect(dialog.overlay()).toBeUndefined();
    expect(dialog.form()).toBeUndefined();
    expect(closed).toContain("Moderator view");
    expect(closed).not.toContain("<dialog");
    expect(closed).not.toContain('id="open-room"');
  });

  it("mounts no dialog for a member who starts without room:manage, and mounts clean if they later switch to an admin org", () => {
    const dialog = mountNewRoom({
      canManage: false,
      organization: "org-b",
      fallback: createElement("p", null, "Moderator view"),
    });
    const mod = dialog.render();
    expect(mod).toContain("Moderator view");
    expect(dialog.overlay()).toBeUndefined();
    expect(dialog.form()).toBeUndefined();

    const admin = dialog.render({ canManage: true, organization: "org-a" });
    expect(admin).toContain("New room");
    expect(dialog.overlay()?.props.open).toBe(false);
    expect(dialog.form()?.key).toBe("org-a");
    expect(dialog.form()?.props.organization).toBe("org-a");
  });

  it("keeps A's mounted form across A→B→A while closed, and remounts clean for B on a same-tab switch", () => {
    const aToBToA = mountNewRoom({ canManage: true, organization: "org-a" });
    aToBToA.render();
    aToBToA.open();
    aToBToA.close();
    aToBToA.render({ organization: "org-b" });
    expect(aToBToA.form()?.key).toBe("org-a");
    aToBToA.render({ organization: "org-a" });
    expect(aToBToA.form()?.key).toBe("org-a");
    aToBToA.open();
    expect(aToBToA.form()?.key).toBe("org-a");
    expect(aToBToA.form()?.props.organization).toBe("org-a");

    const sameTabB = mountNewRoom({ canManage: true, organization: "org-a" });
    sameTabB.render();
    sameTabB.open();
    sameTabB.close();
    sameTabB.render({ organization: "org-b", disabled: true, limit: 10 });
    expect(sameTabB.overlay()?.props.open).toBe(false);
    const openedB = sameTabB.open();
    expect(sameTabB.overlay()?.props.open).toBe(true);
    expect(sameTabB.form()?.key).toBe("org-b");
    expect(sameTabB.form()?.props.organization).toBe("org-b");
    expect(sameTabB.form()?.props.disabled).toBe(true);
    expect(openedB).toContain('value="org-b"');
    expect(openedB).not.toContain('value="org-a"');
  });
});
