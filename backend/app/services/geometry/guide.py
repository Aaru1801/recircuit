"""Field guide for the cradle generator: labels, limits and where to measure each value."""

from __future__ import annotations

from typing import Literal

from annotated_types import Ge, Le

from ...models import CradleDefaults, CradleParams, FieldGuide

DONOR_LABEL = "Typical wired USB mouse (Logitech M100-class)"
DONOR_NOTE = (
    "These starting values are typical published sizes for this class of mouse, not "
    "measurements of your mouse. Measure yours and replace each value before you print."
)

Group = Literal["measured", "design", "advanced"]
View = Literal["top", "side", "front"]

# key: (label, group, step, view, help, how_to_measure)
_GUIDE: dict[str, tuple[str, Group, float, View, str, str | None]] = {
    "mouse_length": (
        "Mouse length",
        "measured",
        0.5,
        "top",
        "Sets how long the inside of the hood is, front to back.",
        "Lay the mouse flat and measure along its centre line, from the front edge where "
        "the cable comes out to the back edge of the shell.",
    ),
    "mouse_width": (
        "Mouse width",
        "measured",
        0.1,
        "top",
        "The widest point of the shell; the cradle width should be about 1 mm more.",
        "Measure straight across the widest part of the shell, holding the ruler or "
        "calipers level with the table.",
    ),
    "mouse_height": (
        "Mouse height",
        "measured",
        0.5,
        "side",
        "Sets how high the palm deck sits over the hump of the mouse.",
        "Lay a book flat on top of the mouse and measure from the table up to the "
        "underside of the book.",
    ),
    "front_height": (
        "Front height",
        "measured",
        0.5,
        "side",
        "Sets the low ceiling over the wheel end, which holds the front of the mouse down.",
        "Measure from the table up to the top of the shell just behind the scroll wheel, "
        "not to the top of the wheel itself.",
    ),
    "wheel_offset": (
        "Wheel position",
        "measured",
        0.5,
        "top",
        "Places the wheel window over the wheel.",
        "Measure along the centre line from the front edge of the mouse to the middle of "
        "the scroll wheel, where its axle would be.",
    ),
    "wheel_slot_length": (
        "Wheel opening length",
        "measured",
        0.5,
        "top",
        "Sets the window length, front to back, before clearance is added.",
        "Measure the slot the wheel sticks out of, front to back, where it meets the shell.",
    ),
    "wheel_slot_width": (
        "Wheel opening width",
        "measured",
        0.5,
        "top",
        "Sets the window width, side to side, before clearance is added.",
        "Measure the same slot side to side, at its widest point.",
    ),
    "cable_diameter": (
        "Cable thickness",
        "measured",
        0.1,
        "front",
        "Checks that the cable fits through the notch in the front wall.",
        "Measure across the cable about 2 cm from the mouse, with calipers or by laying "
        "it on a ruler.",
    ),
    "cable_exit_height": (
        "Cable height",
        "measured",
        0.5,
        "front",
        "Sets how tall the cable notch in the front wall is.",
        "Look at the front of the mouse and measure from the table up to the middle of "
        "the cable where it leaves the shell.",
    ),
    "cradle_width": (
        "Cradle width",
        "design",
        0.1,
        "front",
        "Inside width of the hood: 0.5 to 1.5 mm more than the mouse width gives a snug "
        "click fit.",
        None,
    ),
    "wheel_clearance": (
        "Wheel clearance",
        "design",
        0.1,
        "top",
        "Extra gap added on every side of the wheel opening so your finger can turn the "
        "wheel.",
        None,
    ),
    "cable_exit_offset": (
        "Cable exit position",
        "design",
        0.5,
        "front",
        "Moves the cable notch sideways; positive values move it right as you look at the "
        "front.",
        None,
    ),
    "cable_exit_width": (
        "Cable notch width",
        "design",
        0.5,
        "front",
        "Width of the notch the cable runs through; keep it at least 1 mm wider than the "
        "cable.",
        None,
    ),
    "wall": (
        "Wall thickness",
        "advanced",
        0.1,
        "top",
        "Thickness of the side, front and back walls.",
        None,
    ),
    "deck": (
        "Deck thickness",
        "advanced",
        0.1,
        "side",
        "Thickness of the top over the palm; the front stays solid up to the same flat "
        "top so the hood prints without supports.",
        None,
    ),
    "top_gap": (
        "Top gap",
        "advanced",
        0.1,
        "side",
        "Air between the top of the mouse and the underside of the deck.",
        None,
    ),
    "end_clearance": (
        "End clearance",
        "advanced",
        0.1,
        "top",
        "Play added at the front and back of the mouse.",
        None,
    ),
    "snap_depth": (
        "Snap ridge depth",
        "advanced",
        0.1,
        "front",
        "How far the snap ridges stick in from the side walls; 0 removes them.",
        None,
    ),
    "snap_height": (
        "Snap ridge height",
        "advanced",
        0.5,
        "front",
        "Height of the snap ridges above the table; set it just below the widest part of "
        "the shell so they click in under it.",
        None,
    ),
}


def _limits(key: str) -> tuple[float, float]:
    """Min and max straight from the CradleParams Field(ge=..., le=...) constraints."""
    low = high = None
    for rule in CradleParams.model_fields[key].metadata:
        if isinstance(rule, Ge):
            low = float(rule.ge)
        elif isinstance(rule, Le):
            high = float(rule.le)
    if low is None or high is None:
        raise RuntimeError(f"CradleParams.{key} needs ge= and le= limits for the field guide")
    return low, high


def _numeric_keys() -> list[str]:
    return [
        name
        for name, info in CradleParams.model_fields.items()
        if info.annotation in (float, int)
    ]


def build_field_guide() -> list[FieldGuide]:
    fields: list[FieldGuide] = []
    for key in _numeric_keys():
        label, group, step, view, help_text, how = _GUIDE[key]
        low, high = _limits(key)
        fields.append(
            FieldGuide(
                key=key,
                label=label,
                group=group,
                unit="mm",
                min=low,
                max=high,
                step=step,
                help=help_text,
                how_to_measure=how,
                view=view,
            )
        )
    return fields


FIELD_GUIDE: list[FieldGuide] = build_field_guide()


def cradle_defaults() -> CradleDefaults:
    return CradleDefaults(
        params=CradleParams(),
        donor_label=DONOR_LABEL,
        donor_note=DONOR_NOTE,
        fields=FIELD_GUIDE,
    )
