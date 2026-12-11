type Point = { clientX: number; clientY: number };

export function createPresenterPointerGuard() {
  let position: Point | undefined;
  let held = false;

  function move({ clientX, clientY }: Point) {
    // Click coordinates are in whole CSS pixels, even for fractional pointer moves.
    const x = Math.floor(clientX);
    const y = Math.floor(clientY);
    if (position?.clientX === x && position.clientY === y) return;
    position = { clientX: x, clientY: y };
    held = false;
  }

  return {
    move,
    hold() { held = position !== undefined; },
    allowsClick(event: Point & { detail: number }) {
      if (event.detail === 0) return true; // Keyboard or assistive activation.
      move(event);
      return !held;
    },
  };
}
