import { describe, expect, it } from "vitest";
import { createPresenterPointerGuard } from "@/components/screens/presenter-pointer";

const position = { clientX: 120, clientY: 240 };
const click = { ...position, detail: 1 };

describe("presenter pointer guard", () => {
  it("holds the coordinates of a pointer after a write until it moves", () => {
    const pointer = createPresenterPointerGuard();
    expect(pointer.allowsClick(click)).toBe(true);
    pointer.hold();
    pointer.move(position);
    expect(pointer.allowsClick({ ...click, detail: 2 })).toBe(false);
    expect(pointer.allowsClick(click)).toBe(false);

    const next = { ...click, clientY: 244 };
    pointer.move(next);
    expect(pointer.allowsClick(next)).toBe(true);
    pointer.hold();
    expect(pointer.allowsClick(next)).toBe(false);
  });

  it("allows keyboard activation immediately without releasing a held pointer", () => {
    const pointer = createPresenterPointerGuard();
    pointer.move(position);
    pointer.hold();
    expect(pointer.allowsClick({ clientX: 0, clientY: 0, detail: 0 })).toBe(true);
    expect(pointer.allowsClick(click)).toBe(false);
  });

  it("accepts a click at a new position even without a pointermove", () => {
    const pointer = createPresenterPointerGuard();
    pointer.hold();
    expect(pointer.allowsClick(click)).toBe(true);
    pointer.hold();
    expect(pointer.allowsClick({ ...click, clientX: 142 })).toBe(true);
  });
});
