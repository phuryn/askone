/** Sample a same-origin logo in the browser. Group nearby pixels before
 * choosing colours so antialiased edges do not crowd out distinct fills. */
export function logoColors(image: HTMLImageElement): string[] {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 48;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return [];
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const bins = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, alpha] = data.subarray(i, i + 4);
    if (alpha < 200) continue;
    const key = ((r >> 5) * 8 + (g >> 5)) * 8 + (b >> 5);
    const bin = bins.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bin.count++;
    bin.r += r;
    bin.g += g;
    bin.b += b;
    bins.set(key, bin);
  }
  const picked: number[][] = [];
  for (const { count, r, g, b } of [...bins.values()].sort((a, b) => b.count - a.count)) {
    if (count < 4 || picked.length === 3) break;
    const rgb = [r, g, b].map(channel => Math.round(channel / count));
    if (picked.every(color => Math.hypot(...rgb.map((channel, i) => channel - color[i])) >= 60)) picked.push(rgb);
  }
  return picked.map(rgb => `#${rgb.map(channel => channel.toString(16).padStart(2, "0")).join("").toUpperCase()}`);
}
