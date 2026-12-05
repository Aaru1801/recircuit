"""Parametric snap-on cradle: a one-piece, open-bottom hood that drops over a wired mouse.

Frame (see models.CradleParams): mm, Z up from the table, Y from the mouse's front edge
(cable end, y = 0) to its rear, X centred with +X to the right seen from the front.

The hood prints deck-down without supports, so its outer top is one flat plane at the
rear-deck height. Inside, the ceiling steps down over the wheel section (the low front
deck) and the material between that ceiling and the flat top is solid; a stepped outer
top would leave the whole front section floating above the print bed. Every other
feature is vertical or sloped at 45 degrees in the print orientation: the wheel window's
finger chamfer, the snap ridges, the cable notch and the screw tabs.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from manifold3d import CrossSection, Manifold

from ...models import CradleDerived, CradleParams, PartVariant

SEGMENTS = 48  # circle segments per turn; a multiple of 4 keeps bounding boxes exact

WINDOW_RIM = 6.0  # deck kept between the window and the step, and around the fit sample
WINDOW_CORNER = 2.0  # corner radius of the wheel window
MIN_SIDE_DECK = 2.0  # deck that must remain on each side of the window
CHAMFER_MAX = 5.0  # finger chamfer around the top of the window, at 45 degrees
CHAMFER_LAND = 0.6  # vertical land kept below the chamfer so its edge is not knife-sharp
NOTCH_DECK_GAP = 2.0  # the cable notch stops at least this far below the front deck
RIDGE_FLAT = 0.6  # vertical flat at the tip of each snap ridge
RIDGE_EMBED = 0.4  # how far ridges and tabs reach into the wall so the union is solid
RIDGE_SPAN = (0.2, 0.8)  # ridges run along this share of the mouse length
TAB_REACH = 12.0  # tab extends this far out from the side wall
TAB_LIP = 1.5  # vertical outer edge of the tab before the 45 degree gusset starts
TAB_LENGTH = 20.0
HOLE_DIAMETER = 4.2  # M4 clearance
HOLE_FROM_EDGE = 4.6  # hole centre distance from the tab's outer edge
HEAD_DIAMETER = 8.5  # countersink for an M4 flat or pan head
SEAT_Z = 3.0  # where the 45 degree countersink starts, above the table

PLA_DENSITY = 1.24  # g/cm3
FILL_FACTOR = 0.8  # walls and infill: share of the solid volume that is printed
MINUTES_PER_GRAM = 5.5
SETUP_MINUTES = 8
CAD_PER_GRAM = 0.03  # CA$30 per kg spool


@dataclass(frozen=True, slots=True)
class CradleLayout:
    """Every dimension of the hood, derived from the params (mm, frame as above)."""

    inner_w: float
    inner_y0: float
    inner_y1: float
    outer_w: float
    outer_y0: float
    outer_y1: float
    top: float  # flat outer top = rear inner height + deck
    r_outer: float
    r_inner: float
    front_h: float  # inner ceiling height over the wheel section
    rear_h: float  # inner ceiling height over the palm section
    stepped: bool
    step_y: float
    window_len: float
    window_wid: float
    window_cy: float
    chamfer: float  # 0 when there is no room for one
    notch_cx: float
    notch_w: float
    notch_top: float
    ridge_depth: float  # 0 = no ridges
    ridge_z: float  # ridge centre height (may differ from snap_height, see warnings)
    ridge_y0: float
    ridge_y1: float
    fit_y0: float
    fit_y1: float
    warnings: tuple[str, ...]

    @property
    def inner_l(self) -> float:
        return self.inner_y1 - self.inner_y0

    @property
    def outer_l(self) -> float:
        return self.outer_y1 - self.outer_y0

    @property
    def window_y0(self) -> float:
        return self.window_cy - self.window_len / 2

    @property
    def window_y1(self) -> float:
        return self.window_cy + self.window_len / 2


@dataclass(frozen=True, slots=True)
class CradlePart:
    manifold: Manifold
    layout: CradleLayout
    derived: CradleDerived
    warnings: list[str]
    variant: PartVariant


def _mm(value: float) -> str:
    return f"{value:.1f} mm"


def compute_layout(p: CradleParams) -> CradleLayout:
    """Derive the hood's dimensions. Raises ValueError when the geometry is impossible."""
    warnings: list[str] = []

    inner_w = p.cradle_width
    inner_y0 = -p.end_clearance
    inner_y1 = p.mouse_length + p.end_clearance
    outer_w = inner_w + 2 * p.wall
    r_inner = max(0.5, min(8.0, outer_w / 4) - p.wall)
    r_outer = r_inner + p.wall

    gap = p.cradle_width - p.mouse_width
    if gap < 0:
        warnings.append(
            f"The cradle width ({_mm(p.cradle_width)}) is less than the mouse width "
            f"({_mm(p.mouse_width)}), so it won't fit. Try {_mm(p.mouse_width + 1)}."
        )
    elif gap > 3:
        warnings.append(
            f"The cradle is {_mm(gap)} wider than the mouse, so it may rattle and the snap "
            f"ridges may not reach the shell. Try {_mm(p.mouse_width + 1)}."
        )
    elif p.snap_depth > 0 and gap / 2 >= p.snap_depth:
        warnings.append(
            f"The snap ridges ({_mm(p.snap_depth)}) won't touch the mouse: the gap on each "
            f"side is {_mm(gap / 2)}. Narrow the cradle or deepen the ridges."
        )

    front_h = p.front_height + p.top_gap
    rear_h = p.mouse_height + p.top_gap
    stepped = front_h < rear_h - 0.5
    if not stepped:
        if p.front_height >= p.mouse_height:
            warnings.append(
                f"The front height ({_mm(p.front_height)}) is not lower than the mouse height "
                f"({_mm(p.mouse_height)}); the hump is usually the tallest point, so check both. "
                "For now the hood has one flat ceiling with no step."
            )
        else:
            warnings.append(
                "The front height is within 0.5 mm of the mouse height, so the hood has one "
                "flat ceiling with no step."
            )
        front_h = rear_h = max(front_h, rear_h)
    top = rear_h + p.deck

    window_len = p.wheel_slot_length + 2 * p.wheel_clearance
    window_wid = p.wheel_slot_width + 2 * p.wheel_clearance
    window_cy = p.wheel_offset
    window_y0 = window_cy - window_len / 2
    window_y1 = window_cy + window_len / 2
    if window_y0 < inner_y0 or window_y1 > inner_y1:
        raise ValueError(
            f"The wheel window would run from {window_y0:.1f} to {window_y1:.1f} mm, past the "
            f"inside of the hood ({inner_y0:.1f} to {inner_y1:.1f} mm from the front edge). "
            "Check the wheel position, the wheel opening length and the wheel clearance."
        )
    if window_wid > inner_w - 2 * MIN_SIDE_DECK:
        raise ValueError(
            f"The wheel window ({_mm(window_wid)} wide) leaves less than {_mm(MIN_SIDE_DECK)} "
            f"of deck on each side of a {_mm(inner_w)} wide hood. Reduce the wheel opening "
            "width or the wheel clearance, or widen the cradle."
        )
    if window_y0 - inner_y0 < 3:
        warnings.append(
            f"The wheel window is only {_mm(window_y0 - inner_y0)} from the inside of the front "
            "wall, which leaves a thin, weak strip. Check the wheel position."
        )

    step_y = min(window_y1 + WINDOW_RIM, 0.65 * p.mouse_length)
    if stepped and window_y1 > step_y:
        warnings.append(
            f"The wheel window runs past the step up to the palm deck ({_mm(step_y)} from the "
            "front edge). Check the wheel position and the mouse length."
        )

    # Finger chamfer: deep enough to reach the wheel, never breaking through a thin deck.
    if stepped and window_y1 <= step_y:
        depth_room = min(top - front_h, p.deck + (step_y - window_y1)) - CHAMFER_LAND
        if top - front_h > 8:
            warnings.append(
                f"The wheel sits in a {_mm(top - front_h)} deep well because the front of the "
                "mouse is much lower than its hump. Print the fit sample to check that your "
                "finger reaches the wheel."
            )
    else:
        depth_room = p.deck - CHAMFER_LAND
    chamfer = min(
        CHAMFER_MAX,
        depth_room,
        (inner_w - window_wid) / 2 - 1,
        window_y0 - inner_y0 - 1,
        inner_y1 - window_y1 - 1,
    )
    if chamfer < 0.3:
        chamfer = 0.0

    notch_w = p.cable_exit_width
    notch_cx = p.cable_exit_offset
    notch_edge = abs(notch_cx) + notch_w / 2
    if notch_edge > inner_w / 2:
        raise ValueError(
            f"The cable notch ({_mm(notch_w)} wide, centred {_mm(abs(notch_cx))} "
            f"{'right' if notch_cx > 0 else 'left'} of centre) reaches past the side of the "
            f"hood, which is {_mm(inner_w / 2)} from the centre inside. Move it toward the "
            "centre or make it narrower."
        )
    if notch_edge > inner_w / 2 - r_inner:
        warnings.append(
            "The cable notch runs into the rounded front corner. Move it at least "
            f"{_mm(notch_edge - (inner_w / 2 - r_inner))} toward the centre for a clean cut."
        )
    if notch_w < p.cable_diameter:
        warnings.append(
            f"The cable notch ({_mm(notch_w)}) is narrower than the cable "
            f"({_mm(p.cable_diameter)}). Make it at least {_mm(p.cable_diameter + 1)} wide."
        )
    notch_top = p.cable_exit_height + p.cable_diameter / 2 + 1
    notch_cap = front_h - NOTCH_DECK_GAP
    if notch_top > notch_cap:
        warnings.append(
            f"The cable notch is capped at {_mm(notch_cap)} high so it stays "
            f"{_mm(NOTCH_DECK_GAP)} below the front deck. Check the cable height."
        )
        notch_top = notch_cap

    ridge_y0 = RIDGE_SPAN[0] * p.mouse_length
    ridge_y1 = RIDGE_SPAN[1] * p.mouse_length
    ridge_depth = p.snap_depth
    ridge_z = p.snap_height
    if ridge_depth > 0:
        half = ridge_depth + RIDGE_FLAT / 2  # 45 degree slopes: rise equals depth
        ceiling = front_h if stepped and ridge_y0 < step_y else rear_h
        low = half + RIDGE_EMBED
        high = ceiling - 1 - half
        ridge_z = min(max(p.snap_height, low), high)
        if abs(ridge_z - p.snap_height) > 1e-6:
            warnings.append(
                f"The snap ridges were moved to {_mm(ridge_z)} high so their slopes fit "
                "between the table and the deck."
            )

    outer_y0 = inner_y0 - p.wall
    outer_y1 = inner_y1 + p.wall
    fit_y0 = max(outer_y0, window_y0 - WINDOW_RIM)
    fit_y1 = min(outer_y1, window_y1 + WINDOW_RIM)

    return CradleLayout(
        inner_w=inner_w,
        inner_y0=inner_y0,
        inner_y1=inner_y1,
        outer_w=outer_w,
        outer_y0=outer_y0,
        outer_y1=outer_y1,
        top=top,
        r_outer=r_outer,
        r_inner=r_inner,
        front_h=front_h,
        rear_h=rear_h,
        stepped=stepped,
        step_y=step_y,
        window_len=window_len,
        window_wid=window_wid,
        window_cy=window_cy,
        chamfer=chamfer,
        notch_cx=notch_cx,
        notch_w=notch_w,
        notch_top=notch_top,
        ridge_depth=ridge_depth,
        ridge_z=ridge_z,
        ridge_y0=ridge_y0,
        ridge_y1=ridge_y1,
        fit_y0=fit_y0,
        fit_y1=fit_y1,
        warnings=tuple(warnings),
    )


# ------------------------------------------------------------------ solid helpers


def _rounded_rect(cx: float, cy: float, w: float, h: float, r: float) -> CrossSection:
    r = max(0.0, min(r, w / 2, h / 2))
    if r < 1e-3:
        return CrossSection.square((w, h), center=True).translate((cx, cy))
    dx, dy = w / 2 - r, h / 2 - r
    circle = CrossSection.circle(r, SEGMENTS)
    return CrossSection.batch_hull(
        [circle.translate((cx + sx * dx, cy + sy * dy)) for sx in (-1, 1) for sy in (-1, 1)]
    )


def _prism(section: CrossSection, z0: float, z1: float) -> Manifold:
    return section.extrude(z1 - z0).translate((0.0, 0.0, z0))


def _box(x0: float, x1: float, y0: float, y1: float, z0: float, z1: float) -> Manifold:
    return Manifold.cube((x1 - x0, y1 - y0, z1 - z0)).translate((x0, y0, z0))


def _frustum(bottom: CrossSection, z0: float, top: CrossSection, z1: float) -> Manifold:
    pts = [np.column_stack([poly, np.full(len(poly), z0)]) for poly in bottom.to_polygons()]
    pts += [np.column_stack([poly, np.full(len(poly), z1)]) for poly in top.to_polygons()]
    return Manifold.hull_points(np.vstack(pts))


def _hull_prism(profile_xz: list[tuple[float, float]], y0: float, y1: float) -> Manifold:
    """Convex prism of an XZ profile swept along Y."""
    return Manifold.hull_points([(x, y, z) for x, z in profile_xz for y in (y0, y1)])


# ------------------------------------------------------------------------ build


def _hood(L: CradleLayout, with_tabs: bool) -> Manifold:
    outer = _rounded_rect(0.0, (L.outer_y0 + L.outer_y1) / 2, L.outer_w, L.outer_l, L.r_outer)
    inner = _rounded_rect(0.0, (L.inner_y0 + L.inner_y1) / 2, L.inner_w, L.inner_l, L.r_inner)
    cavity = _prism(inner, -1.0, L.rear_h)
    if L.stepped:
        cavity -= _box(-L.outer_w, L.outer_w, L.outer_y0 - 1, L.step_y, L.front_h, L.top + 1)
    hood = _prism(outer, 0.0, L.top) - cavity

    corner = min(WINDOW_CORNER, L.window_wid / 2, L.window_len / 2)
    window = _rounded_rect(0.0, L.window_cy, L.window_wid, L.window_len, corner)
    cut = _prism(window, min(L.front_h, L.rear_h) - 1, L.top + 1)
    if L.chamfer > 0:
        grow = L.chamfer + 1
        flare = _rounded_rect(
            0.0, L.window_cy, L.window_wid + 2 * grow, L.window_len + 2 * grow, corner + grow
        )
        cut += _frustum(window, L.top - L.chamfer, flare, L.top + 1)
    hood -= cut

    # Cable notch: drawn in XZ (round top), swept along Y through the front wall only.
    radius = min(L.notch_w / 2, L.notch_top)
    bottom = -(radius + 1)
    profile = _rounded_rect(
        L.notch_cx, (L.notch_top + bottom) / 2, L.notch_w, L.notch_top - bottom, radius
    )
    depth = (L.inner_y0 - L.outer_y0) + 2
    hood -= profile.extrude(depth).rotate((90.0, 0.0, 0.0)).translate((0.0, L.inner_y0 + 1, 0.0))

    if L.ridge_depth > 0:
        d, e, f = L.ridge_depth, RIDGE_EMBED, RIDGE_FLAT / 2
        face = L.inner_w / 2
        for side in (1.0, -1.0):
            profile_xz = [
                (side * (face + e), L.ridge_z - f - d - e),
                (side * (face - d), L.ridge_z - f),
                (side * (face - d), L.ridge_z + f),
                (side * (face + e), L.ridge_z + f + d + e),
            ]
            hood += _hull_prism(profile_xz, L.ridge_y0, L.ridge_y1)

    if with_tabs:
        mid = (L.inner_y0 + L.inner_y1) / 2
        y0, y1 = mid - TAB_LENGTH / 2, mid + TAB_LENGTH / 2
        face = L.outer_w / 2
        hole_r, head_r = HOLE_DIAMETER / 2, HEAD_DIAMETER / 2
        sink = (
            Manifold.cylinder(L.top + 2, hole_r, hole_r, SEGMENTS).translate((0.0, 0.0, -1.0))
            + Manifold.cylinder(head_r - hole_r, hole_r, head_r, SEGMENTS).translate(
                (0.0, 0.0, SEAT_Z)
            )
            + Manifold.cylinder(L.top, head_r, head_r, SEGMENTS).translate(
                (0.0, 0.0, SEAT_Z + head_r - hole_r)
            )
        )
        for side in (1.0, -1.0):
            # 45 degree gusset: when printed upside down every overhang is at 45 degrees.
            profile_xz = [
                (side * (face - RIDGE_EMBED), 0.0),
                (side * (face + TAB_REACH), 0.0),
                (side * (face + TAB_REACH), TAB_LIP),
                (side * (face - RIDGE_EMBED), TAB_LIP + TAB_REACH + RIDGE_EMBED),
            ]
            hood += _hull_prism(profile_xz, y0, y1)
            hood -= sink.translate((side * (face + TAB_REACH - HOLE_FROM_EDGE), mid, 0.0))

    return hood


def build_cradle(params: CradleParams, variant: PartVariant = "full") -> CradlePart:
    """Build the hood (or its fit sample) as a watertight manifold, in the frame above."""
    L = compute_layout(params)
    full = variant == "full"
    part = _hood(L, with_tabs=full and params.mount_tabs)
    if not full:
        # Extend open ends past the hood so the cut never lands on a coplanar face.
        y0 = L.fit_y0 if L.fit_y0 > L.outer_y0 else L.outer_y0 - 1
        y1 = L.fit_y1 if L.fit_y1 < L.outer_y1 else L.outer_y1 + 1
        part ^= _box(-L.outer_w, L.outer_w, y0, y1, -1.0, L.top + 1)

    grams = part.volume() / 1000 * PLA_DENSITY * FILL_FACTOR
    derived = CradleDerived(
        outer_width=round(L.outer_w, 2),
        outer_length=round(L.outer_l, 2),
        outer_height=round(L.top, 2),
        inner_width=round(L.inner_w, 2),
        inner_length=round(L.inner_l, 2),
        front_inner_height=round(L.front_h, 2),
        rear_inner_height=round(L.rear_h, 2),
        step_y=round(L.step_y, 2),
        window_length=round(L.window_len, 2),
        window_width=round(L.window_wid, 2),
        window_center_y=round(L.window_cy, 2),
        cable_notch_width=round(L.notch_w, 2),
        cable_notch_height=round(L.notch_top, 2),
        fit_sample_y0=round(L.fit_y0, 2),
        fit_sample_y1=round(L.fit_y1, 2),
        est_print_minutes=round(grams * MINUTES_PER_GRAM + SETUP_MINUTES),
        filament_grams=round(grams, 1),
        filament_cost_cad=round(grams * CAD_PER_GRAM, 2),
    )
    return CradlePart(
        manifold=part, layout=L, derived=derived, warnings=list(L.warnings), variant=variant
    )
