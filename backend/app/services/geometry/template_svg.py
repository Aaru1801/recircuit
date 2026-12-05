"""Cardboard cradle template: a 1:1 SVG in millimetres to print, cut, fold and glue.

Piece A is one long strip, laid out rear wall -> rear deck -> riser -> front deck (wheel
window) -> front wall (cable notch), with glue tabs on both long edges. B and C are the
left and right side panels with the stepped profile. Inside sizes equal the printed
hood's cavity. Every piece is drawn printed side out with the front at the bottom of the
page, so +X (right, seen from the front) is to the right on the strip.
"""

from __future__ import annotations

from math import hypot
from xml.sax.saxutils import escape

from ...models import CradleParams
from .cradle import CradleLayout

LETTER = (215.9, 279.4)  # US Letter portrait, mm
MARGIN = 6.0
TITLE_H = 22.0
TAB_W = 8.0  # glue tab depth
TAB_INSET = 1.0  # tabs stop short of the folds
COL_GAP = 10.0
PANEL_GAP = 8.0
INFO_GAP = 8.0
INFO_MIN_W = 104.0
SQUARE = 50.0
GLYPH = 0.55  # rough sans-serif glyph width as a share of the font size, for layout only

CUT = 'fill="none" stroke="#000" stroke-width="0.35"'
FOLD_AWAY = 'fill="none" stroke="#000" stroke-width="0.3" stroke-dasharray="3 2"'
FOLD_TOWARD = 'fill="none" stroke="#000" stroke-width="0.3" stroke-dasharray="3 1.5 0.6 1.5"'
DIM = 'fill="none" stroke="#666" stroke-width="0.2"'
TAB_FILL = 'fill="#e6e6e6" stroke="none"'

STEPS = [
    "Print at 100% (turn off fit to page) and check that the square measures 50 mm.",
    "Glue the sheet to thin card, such as a cereal box, and cut along every solid line, "
    "including the wheel window and the cable notch.",
    "Score the dashed lines against a ruler. Fold dashed lines away from you and dash-dot "
    "lines toward you, keeping the printed side out.",
    "Glue the grey tabs of strip A to the inside of sides B and C. B goes on the left and C "
    "on the right as you look at the front, where the cable notch is.",
    "Lower the hood over the mouse so the cable leaves through the notch and the wheel sits "
    "under the window.",
]

Point = tuple[float, float]


def _n(value: float) -> str:
    return f"{value:.2f}".rstrip("0").rstrip(".")


def _text_w(text: str, size: float) -> float:
    return len(text) * size * GLYPH


def _wrap(text: str, width: float, size: float) -> list[str]:
    lines: list[str] = []
    line = ""
    for word in text.split():
        trial = f"{line} {word}".strip()
        if line and _text_w(trial, size) > width:
            lines.append(line)
            line = word
        else:
            line = trial
    if line:
        lines.append(line)
    return lines


def _inside(pt: Point, poly: list[Point]) -> bool:
    x, y = pt
    hit = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hit = not hit
    return hit


class _Svg:
    def __init__(self) -> None:
        self.parts: list[str] = []

    def path(self, d: list[str], style: str) -> None:
        self.parts.append(f'<path d="{" ".join(d)}" {style}/>')

    def poly(self, pts: list[Point], style: str) -> None:
        d = [f"M {_n(pts[0][0])} {_n(pts[0][1])}"]
        d += [f"L {_n(x)} {_n(y)}" for x, y in pts[1:]]
        self.path(d + ["Z"], style)

    def line(self, a: Point, b: Point, style: str) -> None:
        self.parts.append(
            f'<line x1="{_n(a[0])}" y1="{_n(a[1])}" x2="{_n(b[0])}" y2="{_n(b[1])}" {style}/>'
        )

    def rect(self, x: float, y: float, w: float, h: float, style: str, ident: str = "") -> None:
        attr = f' id="{ident}"' if ident else ""
        self.parts.append(
            f'<rect{attr} x="{_n(x)}" y="{_n(y)}" width="{_n(w)}" height="{_n(h)}" {style}/>'
        )

    def text(
        self,
        x: float,
        y: float,
        content: str,
        size: float,
        anchor: str = "middle",
        rotate: bool = False,
        bold: bool = False,
    ) -> None:
        turn = f' transform="rotate(-90 {_n(x)} {_n(y)})"' if rotate else ""
        weight = ' font-weight="bold"' if bold else ""
        self.parts.append(
            f'<text x="{_n(x)}" y="{_n(y)}" font-size="{_n(size)}" text-anchor="{anchor}" '
            f'dominant-baseline="central"{weight}{turn}>{escape(content)}</text>'
        )

    def edge_labels(self, poly: list[Point], roles: list[str], size: float = 2.5) -> None:
        """Label each edge just inside the piece with its role and length (one decimal)."""
        for (p, q), role in zip(zip(poly, poly[1:] + poly[:1]), roles):
            dx, dy = q[0] - p[0], q[1] - p[1]
            length = hypot(dx, dy)
            if length < 1e-6:
                continue
            nx, ny = -dy / length, dx / length
            mx, my = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
            if not _inside((mx + nx * 0.5, my + ny * 0.5), poly):
                nx, ny = -nx, -ny
            label = f"{role} {length:.1f}"
            if _text_w(label, size) > length - 2:
                label = f"{length:.1f}"
            self.text(mx + nx * 3.0, my + ny * 3.0, label, size, rotate=abs(dy) > abs(dx))


def cardboard_template_svg(params: CradleParams, layout: CradleLayout) -> str:
    L = layout
    W = L.inner_w
    riser = L.rear_h - L.front_h if L.stepped else 0.0
    if L.stepped:
        segments = [
            ("Rear wall", L.rear_h),
            ("Rear deck", L.inner_y1 - L.step_y),
            ("Riser", riser),
            ("Front deck", L.step_y - L.inner_y0),
            ("Front wall", L.front_h),
        ]
        folds = [FOLD_AWAY, FOLD_AWAY, FOLD_TOWARD, FOLD_AWAY]
    else:
        segments = [("Rear wall", L.rear_h), ("Deck", L.inner_l), ("Front wall", L.front_h)]
        folds = [FOLD_AWAY, FOLD_AWAY]
    strip_len = sum(length for _, length in segments)

    # ---------------------------------------------------------------- page layout
    uL = MARGIN + TAB_W
    uR = uL + W
    uC = uL + W / 2
    vT = MARGIN + TITLE_H
    vB = vT + strip_len
    col_x = uR + TAB_W + COL_GAP
    panels_w = 2 * L.rear_h + PANEL_GAP
    info_w = max(panels_w, INFO_MIN_W, LETTER[0] - MARGIN - col_x)
    step_lines = [_wrap(step, info_w - 5, 2.7) for step in STEPS]
    info_y = vT + L.inner_l + INFO_GAP
    steps_y = info_y + SQUARE + 15
    info_bottom = steps_y + sum(len(lines) for lines in step_lines) * 3.7 + 1
    page_w = max(LETTER[0], col_x + max(panels_w, info_w) + MARGIN)
    page_h = max(LETTER[1], max(vB, info_bottom) + MARGIN)
    grown = page_w > LETTER[0] + 1e-6 or page_h > LETTER[1] + 1e-6

    svg = _Svg()

    # ------------------------------------------------------------------- heading
    svg.text(MARGIN, MARGIN + 4, "ReCircuit mouse cradle: cardboard template", 5.2, "start", bold=True)
    if L.stepped:
        inside = (
            f"Inside: {W:.1f} × {L.inner_l:.1f} mm, {L.front_h:.1f} mm high at the front and "
            f"{L.rear_h:.1f} mm at the back."
        )
    else:
        inside = f"Inside: {W:.1f} × {L.inner_l:.1f} mm, {L.rear_h:.1f} mm high."
    svg.text(
        MARGIN,
        MARGIN + 10,
        f"For a mouse {params.mouse_width:.1f} mm wide and {params.mouse_length:.1f} mm long. "
        f"{inside} Sizes are in mm.",
        2.8,
        "start",
    )
    if grown:
        svg.text(
            MARGIN,
            MARGIN + 15,
            f"This template is bigger than US Letter: print it at 100% on paper at least "
            f"{page_w:.0f} × {page_h:.0f} mm, or tile it across sheets.",
            2.8,
            "start",
            bold=True,
        )

    # ------------------------------------------------------------- piece A: strip
    spans: list[tuple[str, float, float, float]] = []
    v = vT
    for name, length in segments:
        spans.append((name, length, v, v + length))
        v += length

    def tab_depth(length: float) -> float:
        depth = min(TAB_W, (length - 2 * TAB_INSET - 2) / 2)
        return depth if length >= 10 and depth >= 3 else 0.0

    for _, length, a, b in spans:
        tw = tab_depth(length)
        if not tw:
            continue
        for edge, out in ((uR, 1.0), (uL, -1.0)):
            pts = [
                (edge, a + TAB_INSET),
                (edge + out * tw, a + TAB_INSET + tw),
                (edge + out * tw, b - TAB_INSET - tw),
                (edge, b - TAB_INSET),
            ]
            svg.poly(pts, TAB_FILL)
            svg.line(pts[0], pts[3], FOLD_AWAY)
            if b - a - 2 * TAB_INSET - 2 * tw >= 8:
                svg.text(edge + out * tw / 2, (a + b) / 2, "glue", 2.2, rotate=True)

    # Outline (cut): clockwise from the top-left corner, tabs and cable notch included.
    n_l = uC + L.notch_cx - L.notch_w / 2
    n_r = n_l + L.notch_w
    nr = min(L.notch_w / 2, L.notch_top)
    d = [f"M {_n(uL)} {_n(vT)}", f"L {_n(uR)} {_n(vT)}"]
    for _, length, a, b in spans:
        tw = tab_depth(length)
        if tw:
            d += [
                f"L {_n(uR)} {_n(a + TAB_INSET)}",
                f"L {_n(uR + tw)} {_n(a + TAB_INSET + tw)}",
                f"L {_n(uR + tw)} {_n(b - TAB_INSET - tw)}",
                f"L {_n(uR)} {_n(b - TAB_INSET)}",
            ]
    d += [
        f"L {_n(uR)} {_n(vB)}",
        f"L {_n(n_r)} {_n(vB)}",
        f"L {_n(n_r)} {_n(vB - L.notch_top + nr)}",
        f"A {_n(nr)} {_n(nr)} 0 0 0 {_n(n_r - nr)} {_n(vB - L.notch_top)}",
        f"L {_n(n_l + nr)} {_n(vB - L.notch_top)}",
        f"A {_n(nr)} {_n(nr)} 0 0 0 {_n(n_l)} {_n(vB - L.notch_top + nr)}",
        f"L {_n(n_l)} {_n(vB)}",
        f"L {_n(uL)} {_n(vB)}",
    ]
    for _, length, a, b in reversed(spans):
        tw = tab_depth(length)
        if tw:
            d += [
                f"L {_n(uL)} {_n(b - TAB_INSET)}",
                f"L {_n(uL - tw)} {_n(b - TAB_INSET - tw)}",
                f"L {_n(uL - tw)} {_n(a + TAB_INSET + tw)}",
                f"L {_n(uL)} {_n(a + TAB_INSET)}",
            ]
    svg.path(d + ["Z"], CUT)

    for (_, _, _, b), style in zip(spans, folds):
        svg.line((uL, b), (uR, b), style)

    # Edge lengths: each segment along the left edge, the strip width at both ends.
    for name, length, a, b in spans:
        svg.text(uL + 3.0, (a + b) / 2, f"{length:.1f}", 2.5, rotate=length >= 5)
        if name == "Riser" and length < 7:
            svg.text(uR + 1.2, (a + b) / 2, "Riser", 2.4, "start")
    svg.text(uC, vT + 3.0, f"{W:.1f}", 2.5)
    for lo, hi in ((uL, n_l), (n_r, uR)):
        if hi - lo > 0.5:
            svg.text((lo + hi) / 2, vB - 3.0, f"{hi - lo:.1f}", 2.5)

    # Wheel window (cut out), sized and placed from the front-wall fold and the sides.
    def strip_v(y: float) -> float:
        t = L.front_h + (y - L.inner_y0) + (riser if y > L.step_y else 0.0)
        return vB - t

    w_l, w_r = uC - L.window_wid / 2, uC + L.window_wid / 2
    w_top, w_bot = strip_v(L.window_y1), strip_v(L.window_y0)
    svg.poly([(w_l, w_top), (w_r, w_top), (w_r, w_bot), (w_l, w_bot)], CUT)
    tall = (w_bot - w_top) > (w_r - w_l)
    w_mid = (w_top + w_bot) / 2
    if tall:
        svg.text(uC - 1.6, w_mid, "cut out", 2.3, rotate=True)
        svg.text(uC + 1.6, w_mid, f"{L.window_wid:.1f} × {L.window_len:.1f}", 2.3, rotate=True)
    else:
        svg.text(uC, w_mid - 1.6, "cut out", 2.3)
        svg.text(uC, w_mid + 1.6, f"{L.window_wid:.1f} × {L.window_len:.1f}", 2.3)
    fold_front = vB - L.front_h
    if w_bot - fold_front > 0.5:
        svg.line((uC, fold_front), (uC, w_bot), DIM)
        svg.line((uC - 1.2, w_bot), (uC + 1.2, w_bot), DIM)
        svg.text(uC + 1.2, (fold_front + w_bot) / 2, f"{w_bot - fold_front:.1f}", 2.3, "start")
    svg.line((uL, w_top), (w_l, w_top), DIM)
    svg.text((uL + w_l) / 2 + 2, w_top - 1.6, f"{w_l - uL:.1f}", 2.3)

    # Segment names, kept clear of the window and the notch.
    deck_name = "Front deck" if L.stepped else "Deck"
    for name, length, a, b in spans:
        if name == deck_name:
            room = (w_l - 1) - (uL + 5)
            if room >= _text_w(name, 3.0):
                svg.text((uL + 5 + w_l - 1) / 2, w_mid, name, 3.0)
            else:
                svg.text(uC, (b + w_bot) / 2 if b - w_bot > w_top - a else (a + w_top) / 2, name, 3.0)
        elif name == "Front wall":
            svg.text(uC, a + 4.0, name, 3.0)
        elif name != "Riser" or length >= 7:
            svg.text(uC, (a + b) / 2, name, 3.0)

    notch_label = f"notch {L.notch_w:.1f} × {L.notch_top:.1f}"
    n_c = (n_l + n_r) / 2
    label_c = min(max(n_c, uL + _text_w(notch_label, 2.3) / 2 + 1), uR - _text_w(notch_label, 2.3) / 2 - 1)
    if L.front_h - L.notch_top >= 10:
        svg.text(label_c, vB - L.notch_top - 2.0, notch_label, 2.3)
        if abs(L.notch_cx) >= 0.05:
            side = "right" if L.notch_cx > 0 else "left"
            svg.text(label_c, vB - L.notch_top - 5.0, f"centre {abs(L.notch_cx):.1f} {side} of middle", 2.3)
    else:
        right = uR - n_r >= n_l - uL
        svg.text(n_r + 1.5 if right else n_l - 1.5, vB - L.notch_top + 2.5, notch_label, 2.3, "start" if right else "end")

    # Piece letter on the biggest deck, clear of the window.
    big = next(s for s in spans if s[0] in ("Rear deck", "Deck"))
    _, _, a, b = big
    letter_y = (a + min(b, w_top - 2)) / 2 - 4
    svg.text(uC, letter_y, "A", 9.0, bold=True)
    svg.text(uC, letter_y + 7.0, "Top strip", 3.0)
    svg.text(uC, letter_y + 10.5, "printed side out", 2.3)

    # ------------------------------------------------------- pieces B and C: sides
    profile = [(L.inner_y0, 0.0), (L.inner_y1, 0.0), (L.inner_y1, L.rear_h)]
    roles = ["table edge", "rear", "top"]
    if L.stepped:
        profile += [(L.step_y, L.rear_h), (L.step_y, L.front_h), (L.inner_y0, L.front_h)]
        roles += ["step", "top", "front"]
    else:
        profile += [(L.inner_y0, L.rear_h)]
        roles += ["front"]

    for letter, name, x0, mirrored in (
        ("B", "Left side", col_x, False),
        ("C", "Right side", col_x + L.rear_h + PANEL_GAP, True),
    ):
        pts = [
            (x0 + (L.rear_h - z if mirrored else z), vT + (L.inner_y1 - y)) for y, z in profile
        ]
        svg.poly(pts, CUT)
        svg.edge_labels(pts, roles)
        rear_span = L.inner_y1 - L.step_y if L.stepped else L.inner_l
        cy = vT + (rear_span if rear_span >= 24 else L.inner_l) / 2 - 4
        cx = x0 + L.rear_h / 2
        svg.text(cx, cy, letter, 9.0, bold=True)
        svg.text(cx, cy + 7.0, name, 3.0)
        svg.text(cx, cy + 10.5, "printed side out", 2.3)

    # ------------------------------------------- calibration square, legend, steps
    svg.rect(col_x, info_y, SQUARE, SQUARE, CUT, ident="calibration-square")
    svg.text(col_x, info_y + SQUARE + 4, "Print at 100%: this square must measure 50 mm", 2.8, "start")
    lx = col_x + SQUARE + 6
    legend: list[tuple[str, str]] = [
        (CUT, "Cut"),
        (FOLD_AWAY, "Fold away from you"),
        (FOLD_TOWARD, "Fold toward you"),
        (TAB_FILL, "Glue tab"),
    ]
    for i, (style, label) in enumerate(legend):
        ly = info_y + 6 + i * 7
        if style == TAB_FILL:
            svg.rect(lx, ly - 2, 10, 4, style)
        else:
            svg.line((lx, ly), (lx + 10, ly), style)
        svg.text(lx + 12, ly, label, 2.7, "start")

    svg.text(col_x, steps_y - 5, "How to build it", 3.2, "start", bold=True)
    y = steps_y
    for number, lines in enumerate(step_lines, start=1):
        svg.text(col_x, y, f"{number}.", 2.7, "start")
        for line in lines:
            svg.text(col_x + 5, y, line, 2.7, "start")
            y += 3.7

    body = "\n  ".join(svg.parts)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{_n(page_w)}mm" height="{_n(page_h)}mm" '
        f'viewBox="0 0 {_n(page_w)} {_n(page_h)}" font-family="sans-serif" fill="#000">\n'
        f"  <title>ReCircuit mouse cradle cardboard template ({W:.1f} mm)</title>\n"
        '  <rect width="100%" height="100%" fill="#fff"/>\n'
        f"  {body}\n"
        "</svg>\n"
    )
