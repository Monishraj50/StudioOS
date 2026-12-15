#!/usr/bin/env python3
"""Build the Café floor theme: a beachfront café, its own map and tileset.

    python3 scripts/build-cafe-theme.py

Writes src/renderer/src/assets/tilesets/cafe-tileset.png and src/renderer/src/assets/maps/cafe.tmj.

A café on the beach, not the office re-dressed. The map keeps the office's size (34x22) so the framing (framing.ts)
fits it the same way; everything inside is its own:

    indoors (rows 3-9)   the bar on the right (back shelves, the STUDIO CAFE neon, a marble counter with the water
                         station, grinder, espresso machine, register, ticket pass and pastry case; Michael works
                         behind it), a long communal laptop table and two small laptop tables, surfboards, a bookshelf
                         and a window on the back wall, the community board (task boards, ASK ME)
    the deck (rows 10-14) sofas facing the sea, two small laptop tables at the rail, and the coffee-break tables under
                         beach umbrellas; a rope railing with steps down to the sand
    the beach (rows 15-18) deckchairs facing the sea (laptops on little driftwood tables), beach umbrellas, palms, a
                         surfboard in the sand, a sandcastle and a beach ball; agents arrive from the beach
    the sea (rows 19-21) water and foam (CafeDecor.ts adds the moving surf, sparkles and gulls)

How it is built: each layer (floor, walls, furniture-below, furniture-above) is painted as one map-sized image, with
sprites placed at any pixel; the images are then cut into 16x16 tiles and deduplicated into the café tileset, padded
to a fixed SHEET_ROWS so the registry's tileset size stays put while the art changes. The collision layer, the spawn
points (seats, stands, the entrance) and the zones are written from the same plan.

The laptop seats (facing up at a table) carry a 2x2 laptop block at (seat.x, seat.y - 2) in furniture-above, so the
floor finds the desk, lights the screen when the agent sits and parks its coffee there. Those gids are FIXED (the
café tileset's first eight tiles) because scene/office/themeRegistry.ts names them:
    off block: CAFE_FIRSTGID + 0..3   (top-left, top-right, bottom-left, bottom-right)
    on  block: CAFE_FIRSTGID + 4..7
The lounge seats (deck sofas, deckchairs) face the sea; their laptops are drawn live by CafeDecor.ts.
Everything themeRegistry.ts's CAFE_THEME and CafeDecor.ts read about this plan is in the PLAN section below; keep the
two in step (test/cafe-theme.test.cjs checks the seats, stands and anchors against this map).

Art: LimeZu "Modern Interiors" (edited for this project, as its licence allows) plus pixel art drawn here.
"""
import json
import os

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '..', 'src', 'renderer', 'src', 'assets')
TS_DIR = os.path.join(ASSETS, 'tilesets')
MAP_IN = os.path.join(ASSETS, 'maps', 'office.tmj')
MAP_OUT = os.path.join(ASSETS, 'maps', 'cafe.tmj')
SHEET_OUT = os.path.join(TS_DIR, 'cafe-tileset.png')

T = 16
W, H = 34, 22
ID = 0x1FFFFFFF
OFFICE_FIRST, A5_FIRST, INT_FIRST = 1, 513, 1025
CAFE_FIRSTGID = 1025 + 1424  # after interiors.png

office = Image.open(os.path.join(TS_DIR, 'office-tileset.png')).convert('RGBA')
a5 = Image.open(os.path.join(TS_DIR, 'a5-office-floors-walls.png')).convert('RGBA')
interiors = Image.open(os.path.join(TS_DIR, 'interiors.png')).convert('RGBA')
SHEETS = [(OFFICE_FIRST, office), (A5_FIRST, a5), (INT_FIRST, interiors)]


def src_tile(gid):
    gid &= ID
    first, img = [s for s in SHEETS if s[0] <= gid][-1]
    i = gid - first
    cols = img.width // T
    return img.crop(((i % cols) * T, (i // cols) * T, (i % cols) * T + T, (i // cols) * T + T))


def sprite(sheet, x, y, w, h):
    return sheet.crop((x, y, x + w, y + h))


def recolor(img, mapping):
    out = img.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            if a and (r, g, b) in mapping:
                px[x, y] = mapping[(r, g, b)] + (a,)
    return out


INK = (57, 22, 36)
DARK = (43, 26, 20)

# ══ PLAN ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
# Seats (spawn name -> tile). Laptop seats face up at a table and carry the laptop block. Lounge seats (deck sofas,
# deckchairs) face the sea: CAFE_THEME.seatFacing says so, and CafeDecor draws their laptops on the table in front.
GOD_SEAT = ('desk-ceo', (26, 5))                                            # behind the bar
COMMUNAL = [(f'desk-c{i + 1}', (2 + 2 * i, 8)) for i in range(5)]            # indoors: the long table (rows 6-7)
INDOOR2 = [('desk-i1', (14, 8)), ('desk-i2', (17, 8))]                      # indoors: two small tables
DECK2 = [('desk-d1', (14, 13)), ('desk-d2', (17, 13))]                      # the deck: two small tables at the rail
DECK_SOFAS = [(f'desk-s{i + 1}', p) for i, p in enumerate([(1, 11), (3, 11), (5, 11), (7, 11), (9, 11), (11, 11)])]
BEACH = [(f'desk-b{i + 1}', p) for i, p in enumerate([(2, 16), (4, 16), (8, 16), (10, 16), (22, 16), (24, 16), (28, 16), (30, 16)])]
CAFE_SEATS = [(f'cafe-seat-{i + 1}', p) for i, p in enumerate(
    [(22, 10), (22, 12), (25, 10), (25, 12), (28, 10), (28, 12), (31, 10), (31, 12)])]
STANDS = [('cafe-stand-coffee', (26, 7)), ('cafe-stand-vending', (30, 7))]
ENTRANCE = ('entrance', (16, 17))  # on the sand, below the deck steps
OVERFLOW = (2, 5, 10, 1)           # zone 'boardroom': the stools across the communal table
CAFETERIA = (21, 10, 11, 3)        # zone 'cafeteria': the umbrella tables on the deck
LAPTOP_SEATS = COMMUNAL + INDOOR2 + DECK2
LOUNGE_SEATS = DECK_SOFAS + BEACH

# Rows of the plan
BAR_Y = 6                     # the bar counter
BAR_X0, BAR_X1 = 21, 31
FRONT_Y = 9                   # the last row under the roof
DECK_Y0, RAIL_Y = 10, 14      # the deck, and its railing row
SAND_Y0, SEA_Y = 15, 19       # the beach, and the first row of sea
STEPS = (15, 16)              # the main steps down from the deck (x); two more single gaps
RAIL_GAPS = {4, 15, 16, 26}
SHEET_ROWS = 48               # the café tileset is padded to 256 x SHEET_ROWS*16 (the registry names this size)


# ══ the café tileset ═════════════════════════════════════════════════════════════════════════════════════════════════
tiles = []
index = {}


def add(img):
    k = img.tobytes()
    if k in index:
        return index[k]
    tiles.append(img)
    index[k] = CAFE_FIRSTGID + len(tiles) - 1
    return index[k]


SILVER, SILVER_D, SILVER_L = (186, 192, 202), (142, 148, 162), (222, 226, 234)


def laptop_block(on):
    """A 32x32 block like the office monitor's: a laptop over the seat's column. The floor draws the coffee mug."""
    b = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(b)
    d.rectangle([1, 12, 14, 23], fill=INK)
    d.rectangle([2, 13, 13, 22], fill=SILVER_D)
    if on:
        d.rectangle([3, 14, 12, 21], fill=(30, 38, 66))
        for x0, y, x1, c in [(4, 15, 9, (255, 122, 178)), (5, 16, 11, (124, 232, 196)), (5, 17, 8, (255, 214, 102)),
                             (4, 18, 10, (120, 190, 255)), (6, 19, 11, (124, 232, 196)), (4, 20, 7, (255, 122, 178))]:
            d.line([x0, y, x1, y], fill=c)
        d.point([11, 20], fill=(255, 255, 255))
    else:
        d.rectangle([3, 14, 12, 21], fill=(52, 56, 74))
        d.line([4, 20, 9, 15], fill=(78, 84, 106))
        d.line([6, 21, 11, 16], fill=(70, 76, 98))
    d.rectangle([0, 23, 15, 28], fill=INK)
    d.rectangle([1, 24, 14, 27], fill=SILVER)
    d.line([2, 25, 13, 25], fill=SILVER_D)
    d.line([3, 26, 12, 26], fill=SILVER_D)
    d.line([6, 27, 9, 27], fill=SILVER_L)
    d.line([1, 29, 14, 29], fill=(0, 0, 0, 60))
    return [b.crop((0, 0, 16, 16)), b.crop((16, 0, 32, 16)), b.crop((0, 16, 16, 32)), b.crop((16, 16, 32, 32))]


for t in laptop_block(False) + laptop_block(True):  # the fixed first eight slots
    tiles.append(t)
LAPTOP_OFF = [CAFE_FIRSTGID + i for i in range(4)]

# ══ paint helpers ════════════════════════════════════════════════════════════════════════════════════════════════════
MW, MH = W * T, H * T


def canvas():
    return Image.new('RGBA', (MW, MH), (0, 0, 0, 0))


FLOOR, WALLS, BELOW, ABOVE = canvas(), canvas(), canvas(), canvas()
blocked = set()


def blit(layer, img, x, y):
    layer.alpha_composite(img, (int(x), int(y)))


def block(x0, y0, x1=None, y1=None):
    x1 = x0 if x1 is None else x1
    y1 = y0 if y1 is None else y1
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            blocked.add((x, y))


def on_floor(img, tx, ty, w_tiles=1, dx=0):
    """Place a sprite standing on the floor: its bottom at the bottom of row ty, centred on w_tiles from tx."""
    x = tx * T + (w_tiles * T - img.width) / 2 + dx
    y = (ty + 1) * T - img.height
    return x, y


# ── walls: a beach shack's painted clapboard, white trim ─────────────────────────────────────────────────────────────
CAP, FACE = (255, 255, 255), (235, 232, 224)
SIDING = [(196, 230, 232), (186, 222, 226)]
SIDING_SHADOW = (146, 186, 194)


def siding_at(X, Y):
    if Y % 5 == 4:
        return SIDING_SHADOW
    row = Y // 5
    c = SIDING[row % 2]
    if (X * 3 + row * 11) % 37 == 0:  # a weathered knot now and then
        c = SIDING_SHADOW
    return c


def wall_tile(gid, ox, oy):
    t = src_tile(gid)
    px = t.load()
    for y in range(T):
        for x in range(T):
            r, g, b, a = px[x, y]
            if a and (r, g, b) == FACE:
                px[x, y] = siding_at(ox * T + x, oy * T + y) + (a,)
    return t


# ── floors (every texture repeats within 48 px, so the sliced tiles dedupe) ───────────────────────────────────────────
HONEY = {'base': (200, 146, 94), 'dark': (176, 124, 78), 'seam': (132, 88, 56), 'light': (216, 166, 112)}
CREAM, ESPRESSO = (238, 226, 200), (66, 50, 44)


def plank(X, Y, wood=HONEY):
    row = Y // 4
    off = (row * 9) % 24
    if Y % 4 == 3 or (X + off) % 24 == 0:
        return wood['seam']
    n = ((X + off) // 24 + row * 5) % 3
    c = (wood['base'], wood['dark'], wood['light'])[n]
    if Y % 4 == 1 and (X * 7 + row * 3) % 11 == 0:
        c = wood['dark']
    return c


def checker(X, Y):
    return CREAM if ((X // 8) + (Y // 8)) % 2 == 0 else ESPRESSO


DECK = {'base': (190, 156, 116), 'dark': (172, 138, 100), 'light': (206, 174, 132), 'seam': (122, 94, 68)}


def deck(X, Y):
    """Weathered deck boards running toward the sea: 6 px wide, butt joints staggered, a nail at each end."""
    col = X // 6
    if X % 6 == 5:
        return DECK['seam']
    joint = (col * 13) % 32
    if (Y + joint) % 32 == 0:
        return DECK['seam']
    if (Y + joint) % 32 in (2, 29) and X % 6 == 2:
        return (110, 96, 86)
    return (DECK['base'], DECK['dark'], DECK['light'])[(col * 7 + (Y + joint) // 32) % 3]


SAND, SAND_D, SAND_L, SAND_WET = (240, 218, 168), (224, 198, 146), (250, 234, 196), (212, 188, 138)


def sand(X, Y):
    h = ((X % 48) * 73 + (Y % 48) * 151 + (X % 48) * (Y % 48) * 7) % 97
    if h < 6:
        return SAND_D
    if h > 92:
        return SAND_L
    return SAND


SEA = [(98, 196, 212), (78, 178, 204), (62, 158, 196), (52, 140, 186)]


def sea(X, Y, y0):
    d = Y - y0
    c = SEA[min(3, d // 9)]
    # lazy wave crests: short light dashes in staggered rows
    if d > 4 and (d % 8) == 3 and ((X + (d // 8) * 17) % 48) < 10:
        return (150, 220, 230)
    return c


# ── drawn sprites ─────────────────────────────────────────────────────────────────────────────────────────────────────
MARBLE, MARBLE_V = (240, 236, 228), (214, 208, 200)
WALNUT, WALNUT_D, WALNUT_L = (118, 76, 52), (88, 54, 38), (146, 98, 68)
CORAL, CORAL_D = (255, 122, 102), (214, 84, 72)
TEAL, TEAL_D = (64, 178, 176), (40, 132, 134)
SUN, SUN_D = (255, 206, 92), (226, 164, 56)
WHITE = (250, 248, 240)


def bar_counter(n):
    """The bar, n tiles long. Drawn from 4 px above its row: a deep marble top (the floor stands the clean cups and
    the sink on it) and a walnut front that drops 8 px into the row below, where people order."""
    w = n * T
    img = Image.new('RGBA', (w, 29), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, w - 1, 27], fill=INK)
    d.rectangle([1, 1, w - 2, 18], fill=MARBLE)
    for x in range(5, w - 6, 13):
        d.line([x, 4 + (x % 5), x + 5, 7 + (x % 5)], fill=MARBLE_V)
    d.line([1, 19, w - 2, 19], fill=(200, 192, 182))
    d.rectangle([1, 20, w - 2, 26], fill=WALNUT)
    for x in range(4, w - 8, 16):
        d.rectangle([x, 21, x + 11, 25], outline=WALNUT_D)
        d.line([x + 1, 22, x + 10, 22], fill=WALNUT_L)
    d.line([2, 28, w - 3, 28], fill=(0, 0, 0, 70))
    return img


def striped_disc(w, h, colours, outline=INK):
    """A parasol canopy seen from above: an ellipse in wedge stripes, a scalloped rim and a knob."""
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    px = img.load()
    cx, cy = (w - 1) / 2, (h - 1) / 2
    import math
    for y in range(h):
        for x in range(w):
            dx, dy = (x - cx) / (w / 2), (y - cy) / (h / 2)
            r = dx * dx + dy * dy
            if r > 1:
                continue
            a = (math.atan2(dy, dx) + math.pi) / (2 * math.pi)
            c = colours[int(a * 8) % len(colours)]
            if r > 0.78:
                c = outline if r > 0.9 else tuple(max(0, v - 30) for v in c)
            elif r < 0.5 and y < cy:
                c = tuple(min(255, v + 18) for v in c)
            px[x, y] = c + (255,)
    d = ImageDraw.Draw(img)
    d.ellipse([cx - 1.5, cy - 1.5, cx + 1.5, cy + 1.5], fill=(240, 236, 220), outline=outline)
    return img


def parasol(colours, pole=14, w=32, h=18):
    img = Image.new('RGBA', (w, h + pole), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([4, h + pole - 5, w - 5, h + pole - 1], fill=(0, 0, 0, 40))
    d.rectangle([w // 2 - 1, h // 2, w // 2, h + pole - 2], fill=(236, 232, 220))
    d.line([w // 2 + 1, h // 2, w // 2 + 1, h + pole - 2], fill=(150, 140, 126))
    img.alpha_composite(striped_disc(w, h, colours), (0, 0))
    return img


def deckchair(colour):
    """A canvas deckchair seen from behind-above, facing the sea: frame, striped sling, legs in the sand."""
    img = Image.new('RGBA', (16, 22), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([1, 17, 14, 21], fill=(0, 0, 0, 45))
    wood, wood_d = (176, 122, 74), (120, 80, 48)
    d.rectangle([1, 0, 2, 19], fill=wood_d)
    d.rectangle([13, 0, 14, 19], fill=wood_d)
    d.line([1, 0, 14, 0], fill=wood)
    for y in range(1, 15):
        c = colour if (y // 2) % 2 == 0 else WHITE
        d.line([3, y, 12, y], fill=c)
    d.line([3, 15, 12, 15], fill=tuple(max(0, v - 50) for v in colour))
    d.rectangle([0, 11, 3, 12], fill=wood)   # armrests
    d.rectangle([12, 11, 15, 12], fill=wood)
    return img


def low_table():
    """A driftwood crate table, low in the sand, in front of a deckchair: CafeDecor puts the laptop on it."""
    img = Image.new('RGBA', (16, 12), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([1, 8, 15, 11], fill=(0, 0, 0, 45))
    d.rectangle([0, 1, 15, 9], fill=INK)
    d.rectangle([1, 2, 14, 4], fill=(214, 196, 168))
    d.rectangle([1, 5, 14, 8], fill=(168, 140, 108))
    d.line([1, 6, 14, 6], fill=(140, 112, 84))
    return img


def coffee_table():
    """A low driftwood table for the deck sofas."""
    img = Image.new('RGBA', (30, 13), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([2, 9, 27, 12], fill=(0, 0, 0, 45))
    d.rectangle([1, 0, 28, 9], fill=INK)
    d.rectangle([0, 1, 29, 8], fill=INK)
    d.rectangle([1, 1, 28, 6], fill=(206, 186, 156))
    d.line([3, 3, 26, 3], fill=(188, 166, 136))
    d.rectangle([1, 7, 28, 8], fill=(150, 122, 92))
    d.rectangle([3, 9, 4, 11], fill=INK)
    d.rectangle([25, 9, 26, 11], fill=INK)
    return img


def palm_tree(lean=1):
    """A beach palm: a ringed trunk leaning a little, a crown of fronds, coconuts."""
    import math
    img = Image.new('RGBA', (48, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([10, 58, 38, 63], fill=(0, 0, 0, 45))
    pts = []
    for i in range(44):
        t = i / 43
        x = 24 + lean * (6 * t * t)
        y = 61 - i
        pts.append((x, y))
        w = 3 if t > 0.5 else 4
        c = (150, 104, 62) if (i // 3) % 2 else (126, 86, 52)
        d.line([x - w / 2, y, x + w / 2, y], fill=c)
        d.point([x - w / 2 - 1, y], fill=INK)
        d.point([x + w / 2 + 1, y], fill=INK)
    cx, cy = pts[-1]
    leaf, leaf_d, leaf_l = (70, 164, 78), (42, 118, 60), (126, 204, 104)
    for ang, length, droop in [(-170, 22, 9), (-135, 19, 6), (-100, 15, 2), (-60, 17, 3), (-25, 21, 8), (10, 20, 12),
                               (165, 18, 12), (50, 14, 10), (130, 15, 10)]:
        a = math.radians(ang)
        tipx, tipy = cx + math.cos(a) * length, cy + math.sin(a) * length * 0.7 + droop
        midx, midy = cx + math.cos(a) * length * 0.55, cy + math.sin(a) * length * 0.5 - 2
        d.line([cx, cy, midx, midy, tipx, tipy], fill=leaf_d, width=5, joint='curve')
        d.line([cx, cy, midx, midy, tipx, tipy], fill=leaf, width=3, joint='curve')
        d.line([cx, cy, midx, midy], fill=leaf_l, width=1)
    for ox, oy in ((-2, 2), (2, 3), (0, 5)):
        d.ellipse([cx + ox - 2, cy + oy - 2, cx + ox + 2, cy + oy + 2], fill=(110, 72, 40), outline=INK)
    return img


def tiki_torch():
    img = Image.new('RGBA', (8, 30), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([3, 9, 4, 29], fill=(172, 128, 76))
    for y in range(11, 29, 4):
        d.point([3, y], fill=(120, 84, 48))
    d.rectangle([1, 5, 6, 10], fill=INK)
    d.rectangle([2, 6, 5, 9], fill=(150, 104, 60))
    d.polygon([(3.5, 0), (6, 5), (1, 5)], fill=(255, 150, 50))
    d.polygon([(3.5, 2), (5, 5), (2, 5)], fill=(255, 230, 120))
    return img


def lifebuoy():
    img = Image.new('RGBA', (12, 12), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([0, 0, 11, 11], fill=INK)
    d.ellipse([1, 1, 10, 10], fill=WHITE)
    d.pieslice([1, 1, 10, 10], 0, 90, fill=(232, 72, 64))
    d.pieslice([1, 1, 10, 10], 180, 270, fill=(232, 72, 64))
    d.ellipse([4, 4, 7, 7], fill=(0, 0, 0, 0), outline=INK)
    return img


def surfboard(colour, stripe, h=30):
    img = Image.new('RGBA', (9, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, 8, h - 1], radius=4, fill=INK)
    d.rounded_rectangle([1, 1, 7, h - 2], radius=3, fill=colour)
    d.line([4, 3, 4, h - 4], fill=stripe)
    d.line([2, 2, 2, h // 2], fill=(255, 255, 255))
    return img


def surfboards_wall():
    """Three boards leaning on the back wall."""
    img = Image.new('RGBA', (32, 44), (0, 0, 0, 0))
    for i, (c, s) in enumerate([(CORAL, SUN), (TEAL, WHITE), (SUN, CORAL)]):
        b = surfboard(c, s, 40 - i * 3)
        img.alpha_composite(b, (2 + i * 10, 44 - b.height))
    return img


def beanbag(colour):
    img = Image.new('RGBA', (14, 13), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([1, 8, 13, 12], fill=(0, 0, 0, 45))
    d.ellipse([0, 1, 13, 11], fill=INK)
    d.ellipse([1, 2, 12, 10], fill=colour)
    d.ellipse([3, 3, 9, 7], fill=tuple(min(255, v + 30) for v in colour))
    d.arc([2, 5, 11, 11], 20, 160, fill=tuple(max(0, v - 50) for v in colour))
    return img


def sandcastle():
    img = Image.new('RGBA', (18, 15), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s, sd = (226, 196, 132), (186, 152, 96)
    d.ellipse([0, 10, 17, 14], fill=(0, 0, 0, 40))
    d.rectangle([2, 6, 15, 12], fill=sd)
    d.rectangle([3, 6, 14, 11], fill=s)
    for x in (2, 7, 12):
        d.rectangle([x, 2, x + 3, 7], fill=sd)
        d.rectangle([x + 1, 2, x + 2, 6], fill=s)
        d.point([x, 1], fill=sd)
        d.point([x + 3, 1], fill=sd)
    d.rectangle([7, 9, 9, 11], fill=(150, 116, 70))
    d.line([8, 0, 8, -3], fill=INK)
    d.polygon([(8, -2), (12, -1), (8, 1)], fill=CORAL)
    return img


def beach_ball():
    img = Image.new('RGBA', (11, 11), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([1, 8, 10, 10], fill=(0, 0, 0, 40))
    d.ellipse([0, 0, 9, 9], fill=INK)
    d.ellipse([1, 1, 8, 8], fill=WHITE)
    d.pieslice([1, 1, 8, 8], 200, 260, fill=CORAL)
    d.pieslice([1, 1, 8, 8], 320, 20, fill=SUN)
    d.pieslice([1, 1, 8, 8], 80, 140, fill=TEAL)
    d.point([3, 2], fill=(255, 255, 255))
    return img


def starfish(d, x, y, c=(240, 128, 90)):
    for dx, dy in ((0, -2), (-2, -1), (2, -1), (-1, 2), (1, 2), (0, -1), (-1, 0), (1, 0), (0, 0), (0, 1)):
        d.point([x + dx, y + dy], fill=c)


def shell(d, x, y):
    d.point([x, y], fill=(250, 226, 214))
    d.point([x + 1, y], fill=(236, 196, 184))
    d.point([x, y + 1], fill=(236, 196, 184))


CHAIR_RED = {(193, 169, 108): (200, 76, 62), (161, 120, 73): (160, 54, 46), (115, 73, 52): (112, 36, 34)}
CHAIR_TEAL = {(193, 169, 108): (72, 162, 150), (161, 120, 73): (50, 124, 118), (115, 73, 52): (34, 88, 86)}
CHAIR_WOOD = {(193, 169, 108): (150, 100, 66), (161, 120, 73): (118, 76, 52), (115, 73, 52): (84, 52, 36)}


def office_chair(scheme):
    """The office's desk chair (seen from behind, two tiles) recoloured."""
    img = Image.new('RGBA', (16, 32), (0, 0, 0, 0))
    img.alpha_composite(recolor(src_tile(289), scheme), (0, 0))
    img.alpha_composite(recolor(src_tile(305), scheme), (0, 16))
    return img


# Sheet sprites
SOFA_BROWN = sprite(interiors, 112, 1157, 48, 31)
SOFA_GREY = sprite(interiors, 16, 1157, 48, 31)
SOFA_LIGHT = sprite(interiors, 64, 1157, 48, 31)
SMALL_TABLE = sprite(interiors, 117, 216, 38, 21)
BOOKSHELF = sprite(interiors, 192, 1142, 32, 42)
BOTTLES = sprite(interiors, 160, 1094, 32, 34)
JARS = sprite(interiors, 224, 1094, 32, 34)
POTTED_PALM = sprite(interiors, 213, 704, 23, 31)
TREE = sprite(interiors, 167, 713, 18, 31)
POTTED = sprite(interiors, 193, 722, 14, 23)
BAR_STOOL_BLUE = sprite(interiors, 192, 856, 15, 33)
BAR_STOOL_RED = sprite(interiors, 208, 856, 15, 33)
A_FRAME = sprite(interiors, 210, 647, 28, 23)


def espresso_machine():
    img = Image.new('RGBA', (28, 22), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([1, 2, 26, 17], fill=INK)
    d.rectangle([2, 3, 25, 16], fill=(196, 202, 210))
    d.rectangle([2, 3, 25, 6], fill=(226, 230, 236))
    d.line([3, 4, 24, 4], fill=(250, 250, 252))
    d.rectangle([4, 0, 23, 2], fill=INK)                  # cups warming on top
    for x in (6, 11, 16):
        d.rectangle([x, 0, x + 3, 1], fill=(244, 238, 228))
    d.ellipse([11, 7, 16, 12], fill=INK)                   # pressure gauge
    d.ellipse([12, 8, 15, 11], fill=(250, 246, 236))
    d.point([13, 9], fill=(200, 40, 40))
    for gx in (5, 19):                                     # group heads and portafilters
        d.rectangle([gx, 12, gx + 3, 15], fill=(110, 114, 124))
        d.rectangle([gx - 1, 16, gx + 4, 17], fill=INK)
        d.line([gx + 4, 16, gx + 7, 16], fill=(40, 30, 28))
        d.rectangle([gx, 18, gx + 3, 20], fill=(250, 248, 242), outline=INK)
    d.point([24, 14], fill=(255, 80, 80))                  # power light
    d.line([25, 8, 27, 12], fill=(150, 156, 166))          # steam wand
    return img


def grinder():
    img = Image.new('RGBA', (11, 20), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.polygon([(1, 0), (9, 0), (7, 7), (3, 7)], fill=INK)
    d.polygon([(2, 1), (8, 1), (6, 6), (4, 6)], fill=(168, 196, 212))
    for x, y in ((3, 3), (5, 2), (6, 4), (4, 5), (5, 4)):
        d.point([x, y], fill=(92, 56, 36))
    d.rectangle([2, 7, 8, 17], fill=INK)
    d.rectangle([3, 8, 7, 16], fill=(52, 52, 60))
    d.rectangle([4, 13, 6, 14], fill=(160, 166, 176))
    d.rectangle([1, 17, 9, 19], fill=INK)
    return img


def register():
    img = Image.new('RGBA', (14, 13), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.polygon([(2, 0), (12, 0), (13, 7), (1, 7)], fill=INK)
    d.polygon([(3, 1), (11, 1), (12, 6), (2, 6)], fill=(60, 170, 150))
    d.line([4, 3, 9, 3], fill=(200, 250, 236))
    d.rectangle([5, 7, 8, 10], fill=INK)
    d.rectangle([2, 10, 11, 12], fill=INK)
    d.rectangle([3, 10, 10, 11], fill=(90, 90, 100))
    return img


def water_station():
    img = Image.new('RGBA', (10, 18), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([1, 0, 8, 13], fill=INK)
    d.rectangle([2, 1, 7, 12], fill=(200, 232, 244))
    d.rectangle([2, 5, 7, 12], fill=(160, 214, 236))
    d.ellipse([3, 6, 5, 8], fill=(255, 220, 80))
    d.ellipse([5, 9, 7, 11], fill=(255, 220, 80))
    d.rectangle([0, 14, 9, 17], fill=INK)
    d.rectangle([1, 14, 8, 16], fill=(150, 156, 166))
    d.point([8, 12], fill=(120, 120, 130))
    return img


def pastry_case(foods):
    """A glass dome case on the counter, three treats under the glass."""
    w = 30
    img = Image.new('RGBA', (w, 20), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, w - 1, 17], radius=4, fill=INK)
    d.rounded_rectangle([1, 1, w - 2, 16], radius=3, fill=(214, 236, 242))
    d.rectangle([1, 12, w - 2, 16], fill=(244, 238, 228))
    for i, f in enumerate(foods):
        t = src_tile(f).crop((1, 1, 15, 14)).resize((10, 9), Image.NEAREST)
        img.alpha_composite(t, (2 + i * 9, 5))
    d = ImageDraw.Draw(img)
    d.line([3, 2, 7, 2], fill=(255, 255, 255))
    d.line([3, 3, 4, 3], fill=(255, 255, 255))
    d.rectangle([0, 17, w - 1, 19], fill=WALNUT_D)
    return img


def back_counter(n):
    """The low back counter behind the bar: coffee bags and jars on a walnut cabinet."""
    w = n * T
    img = Image.new('RGBA', (w, 22), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 8, w - 1, 21], fill=INK)
    d.rectangle([1, 9, w - 2, 11], fill=(236, 228, 214))
    d.rectangle([1, 12, w - 2, 20], fill=WALNUT)
    for x in range(3, w - 8, 12):
        d.rectangle([x, 13, x + 9, 19], outline=WALNUT_D)
        d.point([x + 5, 16], fill=(214, 176, 112))
    bags = [(176, 132, 84), (92, 62, 44), (210, 168, 110), (140, 96, 64)]
    for i, x in enumerate(range(4, w - 6, 9)):
        if i % 3 == 2:                                     # a glass jar of beans
            d.rectangle([x, 2, x + 5, 9], fill=INK)
            d.rectangle([x + 1, 3, x + 4, 8], fill=(150, 104, 70))
            d.rectangle([x + 1, 1, x + 4, 2], fill=(200, 200, 210))
        else:                                              # a paper coffee bag
            c = bags[i % len(bags)]
            d.polygon([(x, 9), (x + 6, 9), (x + 6, 1), (x + 3, 0), (x, 1)], fill=INK)
            d.rectangle([x + 1, 2, x + 5, 8], fill=c)
            d.rectangle([x + 2, 4, x + 4, 6], fill=(244, 236, 220))
    return img


def drinks_fridge():
    img = Image.new('RGBA', (18, 24), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 17, 23], fill=INK)
    d.rectangle([1, 1, 16, 22], fill=(190, 196, 206))
    d.rectangle([2, 2, 15, 19], fill=(40, 60, 70))
    cols = [(240, 90, 80), (250, 200, 80), (120, 210, 140), (110, 170, 240), (240, 140, 60)]
    for r, y in enumerate((4, 10, 15)):
        d.line([2, y + 3, 15, y + 3], fill=(150, 160, 170))
        for i, x in enumerate(range(3, 15, 3)):
            d.rectangle([x, y, x + 1, y + 2], fill=cols[(i + r) % len(cols)])
    d.line([14, 6, 14, 14], fill=(220, 226, 232))
    d.line([2, 21, 15, 21], fill=(120, 126, 136))
    return img


def round_table():
    """A one-tile marble bistro table, seen from above, with a cup and a cookie."""
    img = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([2, 10, 13, 15], fill=(0, 0, 0, 50))
    d.rectangle([7, 9, 8, 13], fill=INK)
    d.ellipse([0, 1, 15, 11], fill=INK)
    d.ellipse([1, 2, 14, 10], fill=(112, 72, 50))
    d.ellipse([1, 2, 14, 8], fill=MARBLE)
    d.line([3, 4, 6, 6], fill=MARBLE_V)
    d.ellipse([4, 3, 8, 6], fill=(250, 248, 242), outline=INK)
    d.point([6, 4], fill=(112, 70, 46))
    d.ellipse([9, 4, 12, 6], fill=(206, 150, 82), outline=(140, 90, 50))
    return img


def stool(colour, dark):
    img = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([3, 11, 12, 15], fill=(0, 0, 0, 50))
    d.line([5, 10, 4, 14], fill=INK)
    d.line([10, 10, 11, 14], fill=INK)
    d.line([7, 11, 8, 14], fill=INK)
    d.ellipse([3, 5, 12, 11], fill=INK)
    d.ellipse([4, 6, 11, 10], fill=colour)
    d.line([5, 9, 10, 9], fill=dark)
    d.point([6, 7], fill=(255, 255, 255, 140))
    return img


def long_table(n_tiles):
    """The communal table: walnut planks, two tiles deep."""
    w = n_tiles * T + 8
    img = Image.new('RGBA', (w, 30), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([2, 25, w - 3, 29], fill=(0, 0, 0, 50))
    d.rectangle([0, 0, w - 1, 24], fill=INK)
    d.rectangle([1, 1, w - 2, 21], fill=WALNUT_L)
    for y in (6, 11, 16):
        d.line([1, y, w - 2, y], fill=WALNUT)
    for x in range(14, w - 4, 37):
        d.line([x, 1, x, 21], fill=WALNUT)
    d.rectangle([1, 22, w - 2, 23], fill=WALNUT_D)
    for x in (3, w - 6):
        d.rectangle([x, 24, x + 2, 28], fill=INK)
    return img



def main():
    office_map = json.load(open(MAP_IN))
    olayers = {l['name']: l for l in office_map['layers']}
    o_walls = olayers['walls']['data']

    # ── the building's walls: the office's back wall and side walls (down to the front), in clapboard ──
    for y in range(H):
        for x in range(W):
            if not (y <= 2 or ((x == 0 or x == W - 1) and y <= FRONT_Y)):
                if x == 0 or x == W - 1 or y == H - 1:
                    blocked.add((x, y))      # the map's edge stays closed
                continue
            g = o_walls[y * W + x] & ID
            if A5_FIRST <= g < INT_FIRST:
                WALLS.alpha_composite(wall_tile(g, x, y), (x * T, y * T))
            blocked.add((x, y))

    # ── floors: planks indoors, a checkerboard behind and before the bar, the deck, sand, the sea ──
    fpx = FLOOR.load()
    for Y in range(3 * T, MH):
        y = Y // T
        for X in range(MW):
            x = X // T
            if y <= FRONT_Y:
                if x in (0, W - 1):
                    continue
                c = checker(X, Y) if (x >= 20 and y <= 8) else plank(X, Y)
            elif y < SAND_Y0:
                c = deck(X, Y)
                if Y < DECK_Y0 * T + 4:  # the roof's shade on the deck
                    c = tuple(int(v * 0.86) for v in c)
            elif y < SEA_Y:
                c = sand(X, Y)
                if y == SEA_Y - 1 and Y % T >= 11:
                    c = SAND_WET
            else:
                c = sea(X, Y, SEA_Y * T)
            fpx[X, Y] = c + (255,)
    fd = ImageDraw.Draw(FLOOR)
    # the surf line: a scalloped band of foam where the sand meets the sea
    import math
    for X in range(MW):
        top = SEA_Y * T + 1 + round(1.5 * math.sin(X / 5.0) + math.sin(X / 13.0))
        fd.line([X, top - 1, X, top + 1], fill=WHITE)
        fd.point([X, top + 2], fill=(200, 236, 240))
    for y in range(SEA_Y, H):
        blocked.update((x, y) for x in range(W))
    # a natural jute rug under the communal table; an outdoor rug under the deck sofas
    rug_px = [(1 * T + 2, 4 * T + 10, 12 * T + 14, 9 * T + 8), (0 * T + 10, 10 * T + 4, 12 * T + 14, 13 * T + 12)]
    for (x0, y0, x1, y1), (field, border, stripe) in zip(rug_px, [((214, 190, 140), (160, 120, 84), (196, 168, 118)),
                                                                   ((236, 226, 200), TEAL_D, TEAL)]):
        for Y in range(y0, y1):
            for X in range(x0, x1):
                e = min(X - x0, Y - y0, x1 - 1 - X, y1 - 1 - Y)
                c = border if e <= 1 else (stripe if ((Y - y0) // 4) % 3 == 0 and e > 3 else field)
                fd.point((X, Y), fill=c)
    # starfish, shells and footprints in the sand
    for x, y in ((92, 287), (330, 291), (470, 250), (212, 262), (520, 280)):
        starfish(fd, x, y)
    for x, y in ((60, 284), (150, 250), (252, 290), (398, 284), (438, 262), (500, 256), (180, 293)):
        shell(fd, x, y)
    for (x0, y0, w, cols) in ((5 * T + 2, 18 * T - 1, 40, (CORAL, WHITE)), (13 * T + 2, 17 * T + 10, 26, (TEAL, SUN)),
                              (24 * T + 4, 18 * T - 1, 40, ((120, 170, 240), WHITE)), (30 * T + 6, 17 * T + 12, 30, (SUN, CORAL))):
        fd.rectangle([x0 - 1, y0 - 1, x0 + w, y0 + 12], fill=(0, 0, 0, 0))
        for k in range(w):
            fd.line([x0 + k, y0, x0 + k, y0 + 11], fill=cols[(k // 4) % 2])
        fd.line([x0, y0 + 12, x0 + w - 1, y0 + 12], fill=SAND_D)
    for x, c in ((13, CORAL), (16, TEAL), (19, SUN)):       # beanbags on the rug (decor: people walk past them)
        bb = beanbag(c)
        blit(BELOW, bb, x * T + 1, 5 * T + 1)
    for Y in range(4 * T + 3, 6 * T - 3):
        for X in range(12 * T + 6, 20 * T - 6):
            e = min(X - (12 * T + 6), Y - (4 * T + 3), (20 * T - 7) - X, (6 * T - 4) - Y)
            c = (176, 96, 70) if e <= 1 else ((230, 206, 160) if ((X // 3) + (Y // 3)) % 2 else (214, 184, 132))
            fd.point((X, Y), fill=c)
    for i, Y in enumerate(range(SAND_Y0 * T + 4, SEA_Y * T - 2, 7)):
        X = STEPS[0] * T + 12 + (4 if i % 2 else 0) + i
        fd.rectangle([X, Y, X + 1, Y + 2], fill=SAND_D)

    # ── indoors: the back wall ──
    blit(BELOW, surfboards_wall(), 1 * T, 4 * T - 44)
    block(1, 3, 2, 3)
    blit(BELOW, BOOKSHELF, *on_floor(BOOKSHELF, 6, 3, 2))
    block(6, 3, 7, 3)
    blit(BELOW, POTTED, *on_floor(POTTED, 8, 3))
    block(8, 3)
    blit(BELOW, TREE, *on_floor(TREE, 18, 3))
    block(18, 3)
    for gid, dx, dy in ((327, 0, 0), (328, 1, 0), (343, 0, 1), (344, 1, 1)):  # a window onto the sky
        ABOVE.alpha_composite(src_tile(gid), ((4 + dx) * T, (1 + dy) * T))

    # ── indoors: the communal table (laptops on the near side, stools across) and two small tables ──
    blit(BELOW, long_table(10), 2 * T - 4, 6 * T + 2)
    block(2, 6, 11, 7)
    for _, (x, y) in COMMUNAL:
        blit(BELOW, office_chair(CHAIR_WOOD), x * T, y * T)
    for x in range(OVERFLOW[0], OVERFLOW[0] + OVERFLOW[2]):
        blit(BELOW, stool((150, 100, 66), (118, 76, 52)), x * T, OVERFLOW[1] * T)
    for i, (_, (x, y)) in enumerate(INDOOR2):
        blit(BELOW, SMALL_TABLE, x * T - 7, (y - 1) * T - 5)
        block(x - 1, y - 1, x + 1, y - 1)
        blit(BELOW, office_chair(CHAIR_RED if i % 2 == 0 else CHAIR_TEAL), x * T, y * T)
    blit(BELOW, POTTED_PALM, *on_floor(POTTED_PALM, 12, FRONT_Y))
    block(12, FRONT_Y)
    blit(BELOW, POTTED_PALM, *on_floor(POTTED_PALM, 1, FRONT_Y))
    block(1, FRONT_Y)

    # ── indoors: the bar ──
    blit(BELOW, BOTTLES, *on_floor(BOTTLES, 21, 3, 2))
    blit(BELOW, JARS, *on_floor(JARS, 23, 3, 2))
    blit(BELOW, back_counter(6), 25 * T, 4 * T - 22)
    fridge = drinks_fridge()
    blit(BELOW, fridge, *on_floor(fridge, 31, 3, 1, 1))
    block(21, 3, 31, 3)
    blit(BELOW, bar_counter(BAR_X1 - BAR_X0 + 1), BAR_X0 * T, BAR_Y * T - 4)
    block(BAR_X0, BAR_Y, BAR_X1, BAR_Y)
    rest = BAR_Y * T + 9                                    # where things stand on the counter (their bottom)
    # (26, 6) stays clear: Michael's laptop goes there (CafeDecor draws it)
    for img, x in ((water_station(), 21 * T + 3), (grinder(), 23 * T + 3), (espresso_machine(), 24 * T + 2),
                   (register(), 28 * T + 1)):
        blit(BELOW, img, x, rest - img.height)
    case = pastry_case([INT_FIRST + 13 * 16 + 11, INT_FIRST + 12 * 16 + 11, INT_FIRST + 14 * 16 + 12])
    blit(BELOW, case, 30 * T + 1, rest - case.height)
    blit(BELOW, stool(CORAL, CORAL_D), GOD_SEAT[1][0] * T, GOD_SEAT[1][1] * T)
    for x, (c, cd) in ((28, (TEAL, TEAL_D)), (29, (CORAL, CORAL_D)), (31, (TEAL, TEAL_D))):
        blit(BELOW, stool(c, cd), x * T, (BAR_Y + 1) * T)   # bar stools by the pass: decor, people walk past them
    blit(BELOW, src_tile(297), 20 * T, 8 * T)               # a bin at the end of the bar
    block(20, 8)
    blit(BELOW, A_FRAME, *on_floor(A_FRAME, 32, 8))
    block(32, 8)

    # ── the deck: sofas facing the sea, small tables at the rail, the umbrella tables ──
    for (sx, sofa) in ((1, SOFA_BROWN), (5, SOFA_LIGHT), (9, SOFA_GREY)):
        blit(BELOW, sofa, sx * T, (DECK_Y0 + 2) * T + 2 - sofa.height)
        block(sx, DECK_Y0, sx + 2, DECK_Y0)
        block(sx + 1, DECK_Y0 + 1)
        blit(BELOW, coffee_table(), (sx + 1) * T + 8 - 15, (DECK_Y0 + 2) * T + 1)
        block(sx + 1, DECK_Y0 + 2)
    for i, (_, (x, y)) in enumerate(DECK2):
        blit(BELOW, SMALL_TABLE, x * T - 7, (y - 1) * T - 5)
        block(x - 1, y - 1, x + 1, y - 1)
        blit(BELOW, office_chair(CHAIR_TEAL if i % 2 == 0 else CHAIR_RED), x * T, y * T)
    umbrella_cols = [[CORAL, WHITE], [TEAL, WHITE], [SUN, WHITE], [CORAL, SUN]]
    for i in range(0, len(CAFE_SEATS), 2):
        (_, (x, y0)), (_, (_, y1)) = CAFE_SEATS[i], CAFE_SEATS[i + 1]
        blit(BELOW, stool(TEAL, TEAL_D), x * T, y0 * T)
        blit(BELOW, stool(CORAL, CORAL_D), x * T, y1 * T)
        blit(BELOW, round_table(), x * T, (y0 + 1) * T)
        block(x, y0 + 1)
        p = parasol(umbrella_cols[(i // 2) % len(umbrella_cols)], pole=6, w=30, h=16)
        blit(BELOW, p, x * T + 8 - p.width // 2, (y0 + 1) * T + 6 - p.height)
    for x, y in ((20, 12), (13, DECK_Y0), (18, DECK_Y0)):
        blit(BELOW, POTTED_PALM, *on_floor(POTTED_PALM, x, y))
        block(x, y)
    blit(BELOW, POTTED, *on_floor(POTTED, 32, 13))
    block(32, 13)
    blit(BELOW, src_tile(297), 19 * T, 13 * T)              # a bin by the steps
    block(19, 13)

    # ── the railing, with steps down to the sand ──
    rail_y = RAIL_Y * T
    for x in range(1, W - 1):
        if x in RAIL_GAPS:
            for k, dy in enumerate((9, 13)):                  # two steps down
                fd.rectangle([x * T, rail_y + dy, x * T + 15, rail_y + dy + 3], fill=DECK['light'] if k == 0 else DECK['base'])
                fd.line([x * T, rail_y + dy + 3, x * T + 15, rail_y + dy + 3], fill=DECK['seam'])
            continue
        blocked.add((x, RAIL_Y))
        fd.rectangle([x * T, rail_y + 13, x * T + 15, rail_y + 15], fill=DECK['seam'])   # the deck's edge board
        fd.line([x * T, rail_y + 16, x * T + 15, rail_y + 16], fill=(0, 0, 0, 0))
        bd = ImageDraw.Draw(BELOW)
        bd.rectangle([x * T, rail_y + 3, x * T + 15, rail_y + 4], fill=(222, 196, 150))  # top rail
        bd.line([x * T, rail_y + 5, x * T + 15, rail_y + 5], fill=(120, 90, 60))
        bd.line([x * T, rail_y + 9, x * T + 15, rail_y + 9], fill=(196, 170, 128))     # rope
        bd.line([x * T, rail_y + 10, x * T + 15, rail_y + 10], fill=(140, 112, 80))
        for px_ in (x * T + 1, x * T + 14) if (x - 1 in RAIL_GAPS or x + 1 in RAIL_GAPS or x % 3 == 0) else ():
            if (px_ == x * T + 1 and (x - 1 in RAIL_GAPS or x % 3 == 0)) or (px_ == x * T + 14 and x + 1 in RAIL_GAPS):
                bd.rectangle([px_ - 1, rail_y + 1, px_ + 1, rail_y + 13], fill=INK)
                bd.rectangle([px_, rail_y + 2, px_, rail_y + 12], fill=(176, 140, 98))
    for x in (8, 29):
        blit(BELOW, lifebuoy(), x * T + 2, rail_y + 1)
    for x in (11, 20):
        t = tiki_torch()
        blit(BELOW, t, x * T + 4, rail_y + 14 - t.height)

    # ── the beach: deckchairs under umbrellas, facing the sea; palms; things in the sand ──
    chair_cols = [CORAL, TEAL, SUN, (120, 170, 240)]
    for i, (_, (x, y)) in enumerate(BEACH):
        blit(BELOW, deckchair(chair_cols[(i // 2) % len(chair_cols)]), x * T, y * T - 6)
        blit(BELOW, low_table(), x * T, (y + 1) * T + 2)
        block(x, y + 1)
    for i, x in enumerate((3, 9, 23, 29)):
        p = parasol(umbrella_cols[(i + 1) % len(umbrella_cols)], pole=16, w=38, h=20)
        blit(BELOW, p, x * T + 8 - p.width // 2, (SAND_Y0 + 2) * T - p.height)
        block(x, SAND_Y0 + 1)
    for x, lean in ((12, 1), (20, -1), (32, -1)):
        p = palm_tree(lean)
        blit(BELOW, p, x * T + 8 - 24, (SAND_Y0 + 2) * T - p.height)
        block(x, SAND_Y0 + 1)
    blit(BELOW, surfboard(TEAL, SUN, 28), 6 * T + 4, (SAND_Y0 + 2) * T - 28)
    block(6, SAND_Y0 + 1)
    blit(BELOW, sandcastle(), 18 * T, (SEA_Y - 1) * T + 1)
    block(18, SEA_Y - 1)
    blit(BELOW, beach_ball(), 26 * T + 3, (SAND_Y0 + 1) * T + 4)
    block(26, SAND_Y0 + 1)

    # ── slice the layers into tiles ──
    laptop_cells = {}
    for _, (x, y) in LAPTOP_SEATS:
        for k, (dx, dy) in enumerate(((0, 0), (1, 0), (0, 1), (1, 1))):
            laptop_cells[(x + dx, y - 2 + dy)] = LAPTOP_OFF[k]

    def slice_layer(img, fixed=None):
        data = []
        for y in range(H):
            for x in range(W):
                if fixed and (x, y) in fixed:
                    data.append(fixed[(x, y)])
                    continue
                t = img.crop((x * T, y * T, x * T + T, y * T + T))
                data.append(add(t) if t.getbbox() else 0)
        return data

    floor_data = slice_layer(FLOOR)
    walls_data = slice_layer(WALLS)
    below_data = slice_layer(BELOW)
    above_data = slice_layer(ABOVE, laptop_cells)
    seats = [GOD_SEAT, ENTRANCE] + LAPTOP_SEATS + LOUNGE_SEATS + CAFE_SEATS + STANDS
    coll = [0] * (W * H)
    for (x, y) in blocked:
        coll[y * W + x] = 1
    for _, (x, y) in seats:  # a seat or stand is never blocked
        assert (x, y) not in blocked, f'seat on a blocked tile: {(x, y)}'

    def obj(i, name, x, y, w=0, h=0):
        return {'id': i, 'name': name, 'type': '', 'x': x * T, 'y': y * T, 'width': w * T, 'height': h * T,
                'rotation': 0, 'visible': True, **({} if w else {'point': True})}

    spawn_objs = [obj(i + 1, n, x, y) for i, (n, (x, y)) in enumerate(seats)]
    zone_objs = [obj(100, 'boardroom', *OVERFLOW), obj(101, 'cafeteria', *CAFETERIA)]

    assert len(tiles) <= SHEET_ROWS * 16, f'{len(tiles)} tiles do not fit in {SHEET_ROWS} rows: raise SHEET_ROWS (and the registry)'
    sheet = Image.new('RGBA', (256, SHEET_ROWS * T), (0, 0, 0, 0))
    for i, t in enumerate(tiles):
        sheet.alpha_composite(t, ((i % 16) * T, (i // 16) * T))
    sheet.save(SHEET_OUT)

    def tl(name, data, lid):
        return {'id': lid, 'name': name, 'type': 'tilelayer', 'width': W, 'height': H, 'x': 0, 'y': 0,
                'opacity': 1, 'visible': True, 'data': data}

    out = {k: v for k, v in office_map.items() if k not in ('layers', 'tilesets')}
    out['tilesets'] = office_map['tilesets'] + [{
        'firstgid': CAFE_FIRSTGID, 'name': 'cafe', 'image': 'cafe-tileset.png', 'imagewidth': 256,
        'imageheight': SHEET_ROWS * T, 'tilewidth': 16, 'tileheight': 16, 'columns': 16, 'tilecount': SHEET_ROWS * 16,
    }]
    out['layers'] = [
        tl('floor', floor_data, 1), tl('walls', walls_data, 2), tl('furniture-below', below_data, 3),
        tl('furniture-above', above_data, 4), tl('collision', coll, 5),
        {'id': 6, 'name': 'spawn-points', 'type': 'objectgroup', 'objects': spawn_objs, 'opacity': 1, 'visible': True, 'x': 0, 'y': 0},
        {'id': 7, 'name': 'zones', 'type': 'objectgroup', 'objects': zone_objs, 'opacity': 1, 'visible': True, 'x': 0, 'y': 0},
    ]
    json.dump(out, open(MAP_OUT, 'w'), separators=(',', ':'))
    print(f'cafe tileset: {len(tiles)} of {SHEET_ROWS * 16} tiles used (256x{SHEET_ROWS * T}); firstgid {CAFE_FIRSTGID}')


if __name__ == '__main__':
    main()
