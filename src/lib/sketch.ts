// Hand-drawn shapes for the home page story. Edges bow slightly, like a marker drawing, and a seeded random
// source makes the server and the browser draw the same lines.

export function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r = (value: number) => Math.round(value * 10) / 10;
const p = (x: number, y: number) => `${r(x)} ${r(y)}`;

export const circle = (cx: number, cy: number, radius: number) =>
  `M${p(cx - radius, cy)}a${r(radius)} ${r(radius)} 0 1 0 ${r(2 * radius)} 0a${r(radius)} ${r(radius)} 0 1 0 ${r(-2 * radius)} 0Z`;

// A rounded box with slightly bowed edges. The outline overshoots its starting corner, as a pen stroke does.
export function box(x: number, y: number, w: number, h: number, radius: number, seed = 1, bow = 1) {
  const rand = random(seed);
  const o = () => (rand() - 0.5) * 2 * bow;
  const rr = Math.min(radius, w / 2, h / 2);
  const edge = (ax: number, ay: number, bx: number, by: number) => `Q${p((ax + bx) / 2 + o(), (ay + by) / 2 + o())} ${p(bx, by)}`;
  const arc = (bx: number, by: number) => (rr ? `A${r(rr)} ${r(rr)} 0 0 1 ${p(bx, by)}` : `L${p(bx, by)}`);
  const d = `M${p(x + rr, y)}${edge(x + rr, y, x + w - rr, y)}${arc(x + w, y + rr)}${edge(x + w, y + rr, x + w, y + h - rr)}`
    + `${arc(x + w - rr, y + h)}${edge(x + w - rr, y + h, x + rr, y + h)}${arc(x, y + h - rr)}${edge(x, y + h - rr, x, y + rr)}${arc(x + rr, y)}`;
  return { fill: `${d}Z`, line: `${d}L${p(x + rr + Math.min(12, (w - 2 * rr) / 3), y + o() * 0.4)}` };
}

// A line through points, each segment bowed a little.
export function stroke(points: Array<[number, number]>, seed = 1, bow = 1) {
  const rand = random(seed);
  return points.slice(1).reduce((d, [bx, by], index) => {
    const [ax, ay] = points[index];
    return `${d}Q${p((ax + bx) / 2 + (rand() - 0.5) * 2 * bow, (ay + by) / 2 + (rand() - 0.5) * 2 * bow)} ${p(bx, by)}`;
  }, `M${p(points[0][0], points[0][1])}`);
}

// Splits text into lines of at most `limit` characters, breaking between words.
export function wrap(text: string, limit: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/)) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= limit) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}
