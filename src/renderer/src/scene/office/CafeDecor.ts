import { Container, Graphics } from 'pixi.js';
import type { CafeLayout, Tile } from './themeRegistry';

// The Café theme's live touches (Settings, Office backgrounds: "Café"). The map is scripts/build-cafe-theme.py's
// beachfront café; everything here is drawn in code on top of it and follows the real floor, never a timer of its own:
//   - the neon: "STUDIO CAFÉ" always glows; the OPEN sign under it flickers on when any agent is busy (CLOSED when
//     the whole team is quiet), with one bean per busy agent;
//   - the string lights on the walls and over the deck: the more agents are busy, the more bulbs are lit;
//   - the lounge laptops (sofas, deckchairs): open and glowing while their agent works, shut while it idles;
//   - the order rail over the pass: one ticket per card in "doing", in its assignee's colour; when a card is done a
//     ticket drops and "ORDER UP!" rings out over the bar;
//   - the window and the sea: day, golden hour or night by the local clock; the surf rolls in and out, the water
//     sparkles, gulls drift over the beach.
// Every position comes from the theme's CafeLayout. Nothing here moves a character or decides a seat.

const INK = 0x2b1a14;
const NEON_PINK = 0xff6fae;
const NEON_MINT = 0x6ff2d6;
const NEON_OFF = 0x6a3a3a;
const BULBS = [0xffc861, 0xff8fa3, 0x9ef0d0, 0xfff2c4, 0xffb26b];
const TICKETS = [0xff7aa8, 0x7ce8c4, 0xffd666, 0x78beff, 0xc79bff, 0xff9f5a];
const SILVER = 0xbac0ca;
const SILVER_D = 0x8e94a2;

// ── a 3x5 pixel font, enough for the signs ──────────────────────────────────────────────────────────────────────────
const GLYPHS: Record<string, string[]> = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'], C: ['.##', '#..', '#..', '#..', '.##'], D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '##.', '#..', '###'], F: ['###', '#..', '##.', '#..', '#..'], I: ['###', '.#.', '.#.', '.#.', '###'],
  L: ['#..', '#..', '#..', '#..', '###'], N: ['#.#', '###', '###', '#.#', '#.#'], O: ['###', '#.#', '#.#', '#.#', '###'],
  P: ['##.', '#.#', '##.', '#..', '#..'], R: ['##.', '#.#', '##.', '#.#', '#.#'], S: ['.##', '#..', '.#.', '..#', '##.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'], U: ['#.#', '#.#', '#.#', '#.#', '###'], '!': ['.#.', '.#.', '.#.', '...', '.#.'],
  '+': ['...', '.#.', '###', '.#.', '...'], ' ': ['...', '...', '...', '...', '...'],
  0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['##.', '..#', '.#.', '#..', '###'],
  3: ['##.', '..#', '.#.', '..#', '##.'], 4: ['#.#', '#.#', '###', '..#', '..#'], 5: ['###', '#..', '##.', '..#', '##.'],
  6: ['.##', '#..', '###', '#.#', '###'], 7: ['###', '..#', '.#.', '.#.', '.#.'], 8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '##.'],
};

/** Lit pixels of `text` in the 3x5 font, at `scale` map px per font px, from (0, 0). */
function textPixels(text: string, scale: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  [...text].forEach((ch, i) => {
    const g = GLYPHS[ch] ?? GLYPHS[' '];
    for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if (g[y][x] === '#') out.push([(i * 4 + x) * scale, y * scale]);
  });
  return out;
}
const textWidth = (text: string, scale: number): number => (text.length * 4 - 1) * scale;

/** Neon tube text: a soft glow round each lit pixel, then a bright core. */
function paintNeon(g: Graphics, text: string, x: number, y: number, scale: number, color: number, lit: boolean): void {
  const px = textPixels(text, scale);
  if (lit) {
    for (const [dx, dy] of px) g.rect(x + dx - 1.5, y + dy - 1.5, scale + 3, scale + 3).fill({ color, alpha: 0.16 });
    for (const [dx, dy] of px) g.rect(x + dx - 0.5, y + dy - 0.5, scale + 1, scale + 1).fill({ color, alpha: 0.35 });
  }
  const core = lit ? mix(color, 0xffffff, 0.45) : color;
  for (const [dx, dy] of px) g.rect(x + dx, y + dy, scale, scale).fill({ color: core, alpha: lit ? 1 : 0.75 });
}

/** Plain pixel text with a dark outline, for the "ORDER UP!" call. */
function paintOutlined(g: Graphics, text: string, x: number, y: number, color: number): void {
  const px = textPixels(text, 1);
  for (const [dx, dy] of px) g.rect(x + dx - 1, y + dy - 1, 3, 3).fill(INK);
  for (const [dx, dy] of px) g.rect(x + dx, y + dy, 1, 1).fill(color);
}

function mix(a: number, b: number, t: number): number {
  const ch = (c: number, s: number): number => (c >> s) & 0xff;
  const m = (s: number): number => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

function hashColor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return TICKETS[h % TICKETS.length];
}

type Sky = 'day' | 'golden' | 'night';
function skyAt(now: Date): Sky {
  const h = now.getHours() + now.getMinutes() / 60;
  if (h >= 8 && h < 17) return 'day';
  if ((h >= 17 && h < 19.5) || (h >= 6 && h < 8)) return 'golden';
  return 'night';
}

interface Bulb { x: number; y: number; color: number; phase: number; level: number; }
interface Ticket { color: number; x: number; targetX: number; drop: number; }
interface Pop { t: number; }
interface Spark { x: number; y: number; vx: number; vy: number; t: number; color: number; }
interface Gull { x: number; y: number; vx: number; flap: number; }
interface Laptop { seat: Tile; x: number; y: number; glow: number; g: Graphics; }

export interface CafeDecorOptions {
  /** The map's root: [tile layers..., charLayer]. */
  root: Container;
  /** The sorted layer the characters live in. Wall and floor decor goes just under it; the overhead lights, the
   *  gulls and the ORDER UP! call just over it. The lounge laptops go in it, sorted just in front of their seat (a
   *  seated agent leans over the table, so a laptop drawn under the characters would vanish behind its owner). */
  charLayer: Container;
  layout: CafeLayout;
  /** The lounge laptops, by seat tile: bottom-centre in map px. */
  laptops: Array<{ seat: Tile; x: number; y: number }>;
  /** Steady lights, still water, no flicker for people who asked for less motion. */
  reducedMotion: boolean;
}

/** What the floor knows right now: drives every live part of the café. */
export interface CafeState {
  /** Every agent's seat, and whether that agent is busy (working, thinking, compacting). */
  seats: Array<{ x: number; y: number; busy: boolean }>;
  busy: number;
  total: number;
}

export class CafeDecor {
  private readonly under = new Container();
  private readonly over = new Container();
  private readonly neon = new Graphics();
  private readonly openSign = new Graphics();
  private readonly lights = new Graphics();
  private readonly overhead = new Graphics();
  private readonly rail = new Graphics();
  private readonly tint = new Graphics();
  private readonly surf = new Graphics();
  private readonly gullG = new Graphics();
  private readonly popG = new Graphics();
  private readonly wallBulbs: Bulb[] = [];
  private readonly deckBulbs: Bulb[] = [];
  private readonly laptops: Laptop[];
  private readonly gulls: Gull[] = [];
  private tickets: Ticket[] = [];
  private dropping: Ticket[] = [];
  private pops: Pop[] = [];
  private sparks: Spark[] = [];
  private open: boolean | null = null;
  private flicker = 0;
  private t = 0;
  private skyCheck = 0;
  private sky: Sky | '' = '';
  private overflow = 0;
  private readonly mapW: number;
  private readonly mapH: number;

  constructor(private readonly opts: CafeDecorOptions) {
    const { root, charLayer, layout } = opts;
    for (const g of [this.under, this.over, this.neon, this.openSign, this.lights, this.overhead, this.rail, this.tint,
      this.surf, this.gullG, this.popG]) {
      g.eventMode = 'none';
    }
    this.under.addChild(this.tint, this.surf, this.lights, this.neon, this.openSign, this.rail);
    this.over.addChild(this.overhead, this.gullG, this.popG);
    root.addChildAt(this.under, root.getChildIndex(charLayer));
    root.addChild(this.over);
    const b = root.getLocalBounds();
    this.mapW = Math.max(1, b.maxX);
    this.mapH = Math.max(1, b.maxY);
    this.laptops = opts.laptops.map((l) => {
      const g = new Graphics();
      g.eventMode = 'none';
      g.zIndex = l.y + 2; // in front of the seated agent (sorted by its feet, a row above), like the parked cup
      charLayer.addChild(g);
      return { ...l, glow: 0, g };
    });

    const { x, y } = layout.neon;
    paintNeon(this.neon, 'STUDIO CAFE', x, y, 2, NEON_PINK, true);
    // the accent of the É, and a little neon cup after the name
    const w = textWidth('STUDIO CAFE', 2);
    this.neon.rect(x + w - 4, y - 4, 2, 2).fill({ color: mix(NEON_PINK, 0xffffff, 0.45) });
    this.paintNeonCup(x + w + 6, y + 1);

    this.stringBulbs(layout.strands, this.wallBulbs);
    this.stringBulbs(layout.overhead, this.deckBulbs);
    for (let i = 0; i < 3; i++) {
      this.gulls.push({ x: Math.random() * this.mapW, y: layout.sea.y - 40 + i * 14, vx: (i % 2 ? -1 : 1) * (9 + i * 3), flap: Math.random() * 6 });
    }
    this.paintSky(new Date());
  }

  /** A card was done: drop a ticket from the rail and call it at the pass. */
  orderUp(): void {
    const tk = this.tickets.pop();
    if (tk) this.dropping.push(tk);
    this.pops.push({ t: 0 });
    const { pass } = this.opts.layout;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.sparks.push({ x: pass.x, y: pass.y - 6, vx: Math.cos(a) * 26, vy: Math.sin(a) * 26 - 18, t: 0, color: BULBS[i % BULBS.length] });
    }
  }

  /** The cards in "doing", by assignee id: one ticket each on the rail. */
  setOrders(assignees: string[]): void {
    const { rail } = this.opts.layout;
    const shown = assignees.slice(0, rail.max);
    this.overflow = Math.max(0, assignees.length - rail.max);
    const pitch = (rail.x1 - rail.x0 - 5) / Math.max(1, rail.max - 1);
    this.tickets = shown.map((id, i) => {
      const color = hashColor(id || 'unassigned');
      const prev = this.tickets[i];
      const targetX = rail.x0 + 1 + i * pitch;
      return prev && prev.color === color ? { ...prev, targetX } : { color, x: rail.x1 + 12, targetX, drop: 0 };
    });
  }

  update(dt: number, s: CafeState): void {
    this.t += dt;
    const calm = this.opts.reducedMotion;

    // the OPEN sign: flickers on (or off) when the floor changes between busy and quiet
    const open = s.busy > 0;
    if (open !== this.open) {
      this.open = open;
      this.flicker = calm ? 0 : 0.7;
    }
    if (this.flicker > 0) this.flicker = Math.max(0, this.flicker - dt);
    const flickOn = this.flicker > 0 ? Math.sin(this.t * 60) > 0.2 || this.flicker < 0.15 : true;
    this.paintOpenSign(open && flickOn, s.busy);

    // string lights: busy agents light more of the café; after dark every strand glows a little brighter
    const share = s.total > 0 ? s.busy / s.total : 0;
    const base = this.sky === 'night' ? 0.5 : 0.3;
    this.lights.clear();
    this.paintBulbs(this.lights, this.wallBulbs, base + (1 - base) * share, dt, calm);
    this.overhead.clear();
    this.paintBulbs(this.overhead, this.deckBulbs, base + (1 - base) * share, dt, calm);

    this.paintLaptops(s, dt);
    this.paintSurf(calm);
    this.paintGulls(dt, calm);
    this.paintRail(dt);
    this.paintPops(dt, calm);

    this.skyCheck -= dt;
    if (this.skyCheck <= 0) {
      this.skyCheck = 30;
      this.paintSky(new Date());
    }
  }

  destroy(): void {
    for (const l of this.laptops) l.g.destroy();
    this.under.destroy({ children: true });
    this.over.destroy({ children: true });
  }

  // ── painters ──────────────────────────────────────────────────────────────────────────────────────────────────────
  private stringBulbs(strands: CafeLayout['strands'], into: Bulb[]): void {
    for (const [x0, x1, y, sag] of strands) {
      const n = Math.max(2, Math.floor((x1 - x0) / 11));
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const k = (u * 2) % 1; // two swags per strand
        into.push({
          x: x0 + (x1 - x0) * u, y: y + Math.sin(k * Math.PI) * sag + 2,
          color: BULBS[(into.length * 3) % BULBS.length], phase: Math.random() * Math.PI * 2, level: 0.3,
        });
      }
    }
  }

  private paintBulbs(g: Graphics, bulbs: Bulb[], litShare: number, dt: number, calm: boolean): void {
    const litCount = Math.round(bulbs.length * Math.min(1, litShare));
    bulbs.forEach((b, i) => {
      const want = i < litCount ? 1 : 0.18;
      b.level += (want - b.level) * Math.min(1, dt * 2.5);
      const lv = b.level * (calm ? 1 : 0.85 + 0.15 * Math.sin(this.t * 2.2 + b.phase));
      const prev = bulbs[i - 1];
      if (prev && Math.abs(prev.x - b.x) < 14) {
        g.moveTo(prev.x, prev.y - 1).lineTo(b.x, b.y - 1).stroke({ color: INK, width: 0.6, alpha: 0.7 });
      }
      if (lv > 0.3) g.circle(b.x, b.y + 1, 3.2).fill({ color: b.color, alpha: 0.22 * lv });
      g.rect(b.x - 1, b.y, 2, 2.5).fill({ color: lv > 0.3 ? mix(b.color, 0xffffff, 0.35 * lv) : mix(b.color, 0x3a2a22, 0.6) });
    });
  }

  private paintNeonCup(x: number, y: number): void {
    const c = mix(NEON_PINK, 0xffffff, 0.45);
    const g = this.neon;
    g.rect(x - 1, y - 1, 9, 9).fill({ color: NEON_PINK, alpha: 0.14 });
    g.rect(x, y + 2, 6, 1).fill(c); g.rect(x, y + 2, 1, 5).fill(c); g.rect(x + 5, y + 2, 1, 5).fill(c);
    g.rect(x + 1, y + 7, 4, 1).fill(c); g.rect(x + 6, y + 3, 2, 1).fill(c); g.rect(x + 7, y + 3, 1, 3).fill(c);
    g.rect(x + 6, y + 5, 2, 1).fill(c);
    g.rect(x + 2, y - 2, 1, 2).fill({ color: c, alpha: 0.8 }); g.rect(x + 4, y - 3, 1, 2).fill({ color: c, alpha: 0.8 });
  }

  /** OPEN (or CLOSED) in mint under the neon, with a bean per busy agent. */
  private paintOpenSign(lit: boolean, busy: number): void {
    const g = this.openSign;
    g.clear();
    const { x, y } = this.opts.layout.neon;
    const center = x + textWidth('STUDIO CAFE', 2) / 2;
    const word = lit ? 'OPEN' : 'CLOSED';
    const tw = textWidth(word, 1);
    const wx = Math.round(center - tw / 2);
    const wy = y + 13;
    g.rect(wx - 3, wy - 2, tw + 6, 9).fill({ color: INK, alpha: 0.85 });
    g.rect(wx - 3, wy - 2, tw + 6, 9).stroke({ color: lit ? NEON_MINT : NEON_OFF, width: 1, alpha: lit ? 0.9 : 0.6 });
    paintNeon(g, word, wx, wy, 1, lit ? NEON_MINT : NEON_OFF, lit);
    if (lit) {
      const n = Math.min(busy, 6);
      for (let i = 0; i < n; i++) {
        const bx = wx + tw + 6 + i * 4;
        g.ellipse(bx + 1, wy + 2.5, 1.4, 1.9).fill({ color: 0xc48a4a });
        g.rect(bx + 1, wy + 1, 0.6, 3).fill({ color: 0x6a4024 });
      }
    }
  }

  /** The lounge laptops: open and glowing while their agent works, shut while it idles, gone from an empty seat. */
  private paintLaptops(s: CafeState, dt: number): void {
    const bySeat = new Map(s.seats.map((p) => [`${p.x},${p.y}`, p.busy]));
    for (const l of this.laptops) {
      const g = l.g;
      g.clear();
      const busy = bySeat.get(`${l.seat.x},${l.seat.y}`);
      if (busy === undefined) { l.glow = 0; continue; }
      l.glow += ((busy ? 1 : 0) - l.glow) * Math.min(1, dt * 3);
      const { x, y } = l;
      if (l.glow < 0.15) {
        // shut: a slim silver slab
        g.rect(x - 5, y - 3, 10, 3).fill(INK);
        g.rect(x - 4, y - 3, 8, 2).fill(SILVER);
        g.rect(x - 1, y - 2, 2, 1).fill(SILVER_D);
        continue;
      }
      // open, seen from behind: the base, the lid's back with its logo, the screen's light spilling over the top
      const a = l.glow;
      g.rect(x - 5, y - 2, 10, 2).fill(INK);
      g.rect(x - 4, y - 2, 8, 1).fill(SILVER_D);
      g.rect(x - 5, y - 9, 10, 8).fill(INK);
      g.rect(x - 4, y - 8, 8, 6).fill(SILVER);
      g.rect(x - 4, y - 8, 8, 1).fill(0xdfe3ea);
      g.rect(x - 1, y - 6, 2, 2).fill({ color: mix(SILVER_D, 0xffffff, a) });
      g.ellipse(x, y - 10, 6, 2.5).fill({ color: 0x9ef0ff, alpha: 0.16 * a });
    }
  }

  /** The surf rolling in and out over the shoreline, and sparkles on the water. */
  private paintSurf(calm: boolean): void {
    const g = this.surf;
    g.clear();
    const y0 = this.opts.layout.sea.y;
    const reach = calm ? 1 : 2.5 + 2.5 * Math.sin(this.t * 0.7);
    for (let x = 0; x < this.mapW; x += 2) {
      const wob = Math.sin(x / 6 + this.t * 1.3) * 1.2 + Math.sin(x / 17 - this.t * 0.6);
      const top = y0 - reach + wob;
      g.rect(x, top, 2, 1.5).fill({ color: 0xffffff, alpha: 0.85 });
      g.rect(x, top + 1.5, 2, reach + 1).fill({ color: 0xe8f8fa, alpha: 0.35 });
    }
    if (calm) return;
    for (let i = 0; i < 14; i++) {
      const sx = (i * 97.3 + Math.floor(this.t / 1.7 + i) * 53.1) % this.mapW;
      const sy = y0 + 8 + ((i * 37) % Math.max(8, this.mapH - y0 - 16));
      const p = ((this.t / 1.7 + i * 0.37) % 1);
      const a = p < 0.5 ? p * 2 : (1 - p) * 2;
      g.rect(sx, sy, 1, 1).fill({ color: 0xffffff, alpha: 0.9 * a });
      if (a > 0.6) g.rect(sx - 1, sy, 3, 1).fill({ color: 0xffffff, alpha: 0.35 * a });
    }
  }

  private paintGulls(dt: number, calm: boolean): void {
    const g = this.gullG;
    g.clear();
    for (const gl of this.gulls) {
      if (!calm) {
        gl.x += gl.vx * dt;
        gl.flap += dt * 5;
        if (gl.x > this.mapW + 20) gl.x = -20;
        if (gl.x < -20) gl.x = this.mapW + 20;
      }
      const up = Math.sin(gl.flap) > 0;
      const y = gl.y + Math.sin(this.t * 0.8 + gl.x / 40) * 2;
      // a white "v": two wings and a body
      g.rect(gl.x - 3, y + (up ? -1 : 1), 2, 1).fill(0xffffff);
      g.rect(gl.x + 1, y + (up ? -1 : 1), 2, 1).fill(0xffffff);
      g.rect(gl.x - 1, y, 2, 1).fill(0xf2f2f2);
      g.rect(gl.x - 4, y + (up ? -2 : 2), 1, 1).fill(0x8a94a0);
      g.rect(gl.x + 3, y + (up ? -2 : 2), 1, 1).fill(0x8a94a0);
    }
  }

  private paintRail(dt: number): void {
    const { rail } = this.opts.layout;
    const g = this.rail;
    g.clear();
    g.rect(rail.x0, rail.y, rail.x1 - rail.x0, 1.5).fill(0xc9ccd4);
    g.rect(rail.x0, rail.y + 1.5, rail.x1 - rail.x0, 0.6).fill(INK);
    const k = Math.min(1, dt * 6);
    const drawTicket = (tk: Ticket, yOff: number, alpha: number): void => {
      const x = Math.round(tk.x);
      const y = rail.y + 1 + yOff;
      g.rect(x - 0.5, y - 0.5, 6, 9).fill({ color: INK, alpha: 0.7 * alpha });
      g.rect(x, y, 5, 8).fill({ color: 0xfffaf0, alpha });
      g.rect(x, y, 5, 2).fill({ color: tk.color, alpha });
      g.rect(x + 1, y + 3.5, 3, 0.6).fill({ color: 0x8a7a70, alpha });
      g.rect(x + 1, y + 5.5, 2, 0.6).fill({ color: 0x8a7a70, alpha });
    };
    for (const tk of this.tickets) {
      tk.x += (tk.targetX - tk.x) * (this.opts.reducedMotion ? 1 : k);
      drawTicket(tk, 0, 1);
    }
    this.dropping = this.dropping.filter((tk) => (tk.drop += dt) < 0.6);
    for (const tk of this.dropping) drawTicket(tk, tk.drop * tk.drop * 60, 1 - tk.drop / 0.6);
    if (this.overflow > 0) paintOutlined(g, `+${Math.min(this.overflow, 99)}`, rail.x1 + 3, rail.y + 2, 0xfff2c4);
  }

  private paintPops(dt: number, calm: boolean): void {
    const { pass } = this.opts.layout;
    const g = this.popG;
    g.clear();
    this.pops = this.pops.filter((p) => (p.t += dt) < 1.8);
    for (const p of this.pops) {
      const rise = calm ? 0 : Math.min(1, p.t / 0.35) * 10 + p.t * 3;
      const w = textWidth('ORDER UP!', 1);
      const x = Math.round(pass.x - w / 2 + 3);
      const y = Math.round(pass.y - 16 - rise);
      g.alpha = p.t < 1.3 ? 1 : 1 - (p.t - 1.3) / 0.5;
      this.paintBell(x - 8, y - 1);
      paintOutlined(g, 'ORDER UP!', x, y, 0xfff2c4);
    }
    if (!this.pops.length) g.alpha = 1;
    this.sparks = this.sparks.filter((sp) => (sp.t += dt) < 0.7);
    if (calm) return;
    for (const sp of this.sparks) {
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vy += 60 * dt;
      g.rect(sp.x, sp.y, 1.5, 1.5).fill({ color: sp.color, alpha: 1 - sp.t / 0.7 });
    }
  }

  private paintBell(x: number, y: number): void {
    const g = this.popG;
    g.rect(x + 1, y + 1, 5, 4).fill(INK);
    g.rect(x + 2, y, 3, 2).fill(INK);
    g.rect(x, y + 4, 7, 2).fill(INK);
    g.rect(x + 2, y + 1, 3, 4).fill(0xffd666);
    g.rect(x + 1, y + 4, 5, 1).fill(0xffd666);
    g.rect(x + 3, y - 1, 1, 1).fill(0xffd666);
  }

  /** The time of day on the window glass and the sea: clear by day, warm at golden hour, dark with a moon at night. */
  private paintSky(now: Date): void {
    const sky = skyAt(now);
    if (sky === this.sky) return;
    this.sky = sky;
    const g = this.tint;
    g.clear();
    if (sky === 'day') return;
    const T = 16;
    const seaY = this.opts.layout.sea.y;
    for (const w of this.opts.layout.windows) {
      const x = w.x * T + 5;
      const y = w.y * T + 14;
      if (sky === 'golden') {
        g.rect(x, y, 21, 9).fill({ color: 0xff9a4a, alpha: 0.35 });
      } else {
        g.rect(x, y, 21, 9).fill({ color: 0x1b2448, alpha: 0.72 });
        g.rect(x + 4, y + 2, 1, 1).fill({ color: 0xfff6c8, alpha: 0.9 });
        g.rect(x + 17, y + 1, 2, 2).fill({ color: 0xf4f0d0, alpha: 0.85 }); // a moon
      }
    }
    if (sky === 'golden') {
      g.rect(0, seaY, this.mapW, this.mapH - seaY).fill({ color: 0xff8a3a, alpha: 0.22 });
    } else {
      g.rect(0, seaY, this.mapW, this.mapH - seaY).fill({ color: 0x0e1838, alpha: 0.55 });
      for (let i = 0; i < 6; i++) {  // the moon's path on the water
        g.rect(this.mapW * 0.72 - 6 + (i % 2) * 3, seaY + 6 + i * 4, 12 - i, 1).fill({ color: 0xfff6c8, alpha: 0.5 - i * 0.06 });
      }
    }
  }
}
