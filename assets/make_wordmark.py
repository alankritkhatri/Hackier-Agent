"""Build the Hackier wordmark: the logo's H + 'ackier' extruded exactly like the H.

Same construction as logo.svg: a mask where 3 back layers (each stepped +14.69,-10.78) are drawn back to
front with black fill and a white 5-unit stroke, the visible side faces between layers as quads, and the
front face filled white. Letters come from Russo One (OFL), sized and placed as the header showed them.
usage: pip install fonttools shapely; python assets/make_wordmark.py RussoOne-Regular.ttf frontend/public/logo.svg frontend/public/wordmark.svg
(font: https://github.com/google/fonts/raw/main/ofl/russoone/RussoOne-Regular.ttf)
"""

import re
import sys

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont
from shapely.geometry import Polygon

FONT, LOGO, OUT = sys.argv[1:4]
STEP = (14.69, -10.78)  # one layer back, in logo units
LAYERS = 3
STROKE = 5
BASELINE = 457.31  # bottom of the H's front face
H_CAP = 457.31 - 87.02  # height of the H's front face
H_RIGHT = 427.92  # right-most point of the H's front face
TRACK = 0.03  # letter-spacing, em
TEXT = "ackier"  # the letters after the H
THIN = float(sys.argv[5]) if len(sys.argv) > 5 else 12  # how much to shave off every edge of the letters (less bold)
H_GAP = float(sys.argv[6]) if len(sys.argv) > 6 else 0.6  # H-to-a gap as a fraction of the letter gap
WIDTH = float(sys.argv[4]) if len(sys.argv) > 4 else 0.88  # horizontal squeeze of A-R, to match the H's proportions
CURVE_SEGS = 4


class FlatPen(BasePen):
    def __init__(self, gs):
        super().__init__(gs)
        self.contours, self.cur = [], []

    def _moveTo(self, p):
        self.cur = [p]

    def _lineTo(self, p):
        self.cur.append(p)

    def _qCurveToOne(self, p1, p2):
        p0 = self.cur[-1]
        for i in range(1, CURVE_SEGS + 1):
            t = i / CURVE_SEGS
            self.cur.append(((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]))

    def _curveToOne(self, p1, p2, p3):
        p0 = self.cur[-1]
        for i in range(1, CURVE_SEGS + 1):
            t = i / CURVE_SEGS
            mt = 1 - t
            self.cur.append(tuple(mt**3 * a + 3 * mt * mt * t * b + 3 * mt * t * t * c + t**3 * d for a, b, c, d in zip(p0, p1, p2, p3)))

    def _closePath(self):
        c = self.cur
        if len(c) > 1 and c[0] == c[-1]:
            c = c[:-1]
        if len(c) >= 3:
            self.contours.append(c)
        self.cur = []

    _endPath = _closePath


font = TTFont(FONT)
gs, cmap, hmtx = font.getGlyphSet(), font.getBestCmap(), font["hmtx"]
upm = font["head"].unitsPerEm
# Same cap height as the H, so the letters and the H carry the same 3D depth in proportion.
EM = H_CAP / (font["OS/2"].sCapHeight / upm)
# Thinning takes THIN off every edge, so the letters are first enlarged by 2*THIN over the cap height
# to keep the ascenders level with the top of the H.
s = (EM + 2 * THIN * upm / font["OS/2"].sCapHeight) / upm


def thin(contours):
    """Inward offset by THIN; holes (the a's and e's counters) stay holes."""
    if THIN <= 0:
        return contours
    shape = None
    for p in sorted((Polygon(c).buffer(0) for c in contours), key=lambda p: -p.area):
        shape = p if shape is None else (shape.difference(p) if shape.contains(p) else shape.union(p))
    shape = shape.buffer(-THIN, join_style="mitre")
    return [[(px, py + THIN) for px, py in list(r.coords)[:-1]] for poly in getattr(shape, "geoms", [shape]) for r in [poly.exterior, *poly.interiors]]


glyphs = []  # each: list of contours in logo units (y down)
x = 0.0
for ch in TEXT:
    name = cmap[ord(ch)]
    pen = FlatPen(gs)
    gs[name].draw(pen)
    glyphs.append(thin([[(x + px * s * WIDTH, BASELINE - py * s) for px, py in c] for c in pen.contours]))
    x += hmtx[name][0] * s * WIDTH + TRACK * EM - 2 * THIN  # thinning opens each gap by 2*THIN: take it back

# The H-to-A gap: a fraction of the average gap between the letters' front faces (1 = the same).
xmin = lambda g: min(p[0] for c in g for p in c)  # noqa: E731
xmax = lambda g: max(p[0] for c in g for p in c)  # noqa: E731
gap = sum(xmin(b) - xmax(a) for a, b in zip(glyphs, glyphs[1:])) / (len(glyphs) - 1)
shift = H_RIGHT + gap * H_GAP - xmin(glyphs[0])
glyphs = [[[(px + shift, py) for px, py in c] for c in g] for g in glyphs]
text_right = xmax(glyphs[-1]) + TRACK * EM
print("letter gap", round(gap, 1))


def inside(pt, contours):
    """Even-odd test over all contours of a glyph."""
    px, py, hit = *pt, False
    for c in contours:
        for (x1, y1), (x2, y2) in zip(c, c[1:] + c[:1]):
            if (y1 > py) != (y2 > py) and px < x1 + (py - y1) * (x2 - x1) / (y2 - y1):
                hit = not hit
    return hit


def visible_edges(contours):
    """Edges whose side face shows: outward normal points the way the layers step (up-right)."""
    out = []
    for c in contours:
        for a, b in zip(c, c[1:] + c[:1]):
            dx, dy = b[0] - a[0], b[1] - a[1]
            ln = (dx * dx + dy * dy) ** 0.5
            if ln < 1e-6:
                continue
            n = (dy / ln, -dx / ln)
            mid = ((a[0] + b[0]) / 2 + n[0] * 0.5, (a[1] + b[1]) / 2 + n[1] * 0.5)
            if inside(mid, contours):
                n = (-n[0], -n[1])
            if n[0] * STEP[0] + n[1] * STEP[1] > 1e-6:
                out.append((a, b))
    return out


f = lambda v: f"{v:.2f}".rstrip("0").rstrip(".")  # noqa: E731
pt = lambda p, k: f"{f(p[0] + STEP[0] * k)},{f(p[1] + STEP[1] * k)}"  # noqa: E731
ATTR = f'stroke="#fff" stroke-width="{STROKE}" stroke-linejoin="round"'


def face(k: int, fill: str) -> list[str]:
    return [
        f'<path d="{" ".join("M" + " L".join(pt(p, k) for p in c) + "Z" for c in g)}" fill="{fill}" fill-rule="evenodd" {ATTR}/>'
        for g in glyphs
    ]


def sides(k: int) -> list[str]:
    """Side faces between layer k and layer k-1."""
    return [
        f'<polygon points="{pt(a, k - 1)} {pt(b, k - 1)} {pt(b, k)} {pt(a, k)}" fill="#000" {ATTR}/>'
        for g in glyphs
        for a, b in visible_edges(g)
    ]


text = face(LAYERS, "#000")
for k in range(LAYERS, 0, -1):
    text += sides(k)
    text += face(k - 1, "#fff" if k == 1 else "#000")

logo = open(LOGO, encoding="utf-8").read()
h_parts = re.findall(r"<polygon [^>]*/>", logo)
width = round(text_right - TRACK * EM + STEP[0] * LAYERS + 8)
svg = (
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} 512" width="{width}" height="512">\n'
    f'  <defs>\n    <mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="{width}" height="512">\n'
    f'      <rect width="{width}" height="512" fill="#000"/>\n'
    + "".join(f"      {p}\n" for p in h_parts + text)
    + f'    </mask>\n  </defs>\n  <rect width="{width}" height="512" fill="#FFFFFF" mask="url(#m)"/>\n</svg>\n'
)
open(OUT, "w", encoding="utf-8").write(svg)
print("width", width, "aspect", round(width / 512, 4), "parts", len(h_parts) + len(text))
