"""Render ReCircuit's offline sample scan: a generic wired optical mouse on a wooden desk.

Everything is built in code, with no external assets: a smooth shell cut by real seams
into a palm shell and two separate buttons, a ridged scroll wheel in its slot, a 3.5 mm
USB cable looping across the desk to a USB-A plug, a procedural wood desk, soft daylight
and a 3/4 top camera with mild depth of field. Nothing is branded.

Outputs, written next to this file unless --out is given:
  mouse.jpg         1600 x 1200 JPEG, quality 88
  annotations.json  item identification plus one box per visible component, in the
                    format the scan service serves for GET /api/scan/sample

Run with Blender 5.1 (any 4.2+ build should work):
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
      --python backend/data/sample_scan/render_mouse.py
Options, after "--":
  --out DIR       write the outputs to DIR instead
  --samples N     Cycles samples (default 128)
  --percent P     resolution percentage, for quick previews (default 100)
  --no-render     write annotations.json only (the boxes do not depend on the render)
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
MM = 0.001  # parts are modelled in millimetres under a root object scaled to metres

# ---------------------------------------------------------------- mouse (mm)
# Mouse frame: X = the user's right, Y = forward (the front edge, where the cable leaves,
# is at y = +L/2), Z = up from the desk. Sizes match the cradle defaults in app/models.py.
L, W, H = 113.0, 62.0, 38.0
Z_EQ = 12.0  # widest point of the shell; the sides are near-vertical below it
SIDE_SEAM_Z = 17.0  # the buttons wrap down the sides to this height
PALM_SEAM = 60.0  # front edge -> button/palm seam, on the centre line
PALM_SEAM_BOW = 0.005  # toward the sides the seam sits this * x^2 further forward
SEAM = 0.6  # width of every seam gap
WHEEL_FROM_FRONT = 28.0
WHEEL_R, WHEEL_W = 10.0, 7.0
WHEEL_PROTRUDE = 3.6  # tread height above the button surface
SLOT_L, SLOT_W = 22.0, 9.0
SHELL_THICKNESS = 1.2
CABLE_R = 1.75  # 3.5 mm cable
CABLE_EXIT_Z = 10.0
RELIEF_LEN = 9.6  # strain relief length outside the shell
PLUG_AXIS_Z = 4.0  # the plug body is 8 mm thick and lies flat on the desk

# ---------------------------------------------------------------- composition
# Desk coordinates in mm; the camera looks along +Y, so +X is image right.
MOUSE_AT = (38.0, 42.0)
MOUSE_HEADING = 220.0  # direction the mouse's front points, degrees from +X
CABLE_VIA = [(-42.0, -27.0), (-70.0, -36.0), (-92.0, -55.0), (-95.0, -82.0)]
PLUG_AT = (-80.0, -98.0)  # where the cable enters the plug
PLUG_HEADING = -58.0  # direction the plug's metal end points, degrees from +X
CAM_TARGET = (-10.0, -20.0, 8.0)
CAM_ELEVATION = 46.0
CAM_AZIMUTH = -90.0  # the camera sits in this direction from the target
CAM_DISTANCE = 410.0
LENS = 50.0
FSTOP = 11.0
BOX_PAD = 0.004  # keeps box outlines just outside the part's edge

ANNOTATION_ITEM = {
    "category": "wired_mouse",
    "label": "Wired USB optical mouse",
    "specific_model": None,
    "confidence": "high",
    "evidence": "Two buttons with a scroll wheel between them and a cable ending in a USB-A plug.",
    "usb_powered_intact": True,
}
NOTES = "Rendered sample image (not a photo) for demos without a camera or AI service."


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(prog="render_mouse.py")
    ap.add_argument("--out", type=Path, default=HERE)
    ap.add_argument("--samples", type=int, default=128)
    ap.add_argument("--percent", type=int, default=100)
    ap.add_argument("--no-render", action="store_true")
    return ap.parse_args(argv)


# ======================================================================= geometry


def smoothstep(a: float, b: float, t: np.ndarray) -> np.ndarray:
    t = np.clip((t - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def mouse_field(p: np.ndarray) -> np.ndarray:
    """Implicit mouse body in the mouse frame: < 1 inside, 1 on the surface."""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    from_front = L / 2 - y
    half_w = 31.4 * (0.885 + 0.115 * smoothstep(5.0, 80.0, from_front))  # narrower nose
    plan_exp = np.where(y > 0, 3.2, 2.6)  # broad front, rounder rear
    plan = (np.abs(x / half_w) ** plan_exp + np.abs(y / (L / 2)) ** plan_exp) ** (1 / plan_exp)
    crown = np.where(  # centre-line height profile: low nose, hump ~60 % back
        from_front < 66.0,
        38.15 - 7.0 * ((66.0 - from_front) / 66.0) ** 2,
        38.15 - 4.0 * ((from_front - 66.0) / 47.0) ** 2,
    )
    upper = np.abs(z - Z_EQ) / (crown - Z_EQ)
    lower = np.abs(Z_EQ - z) / (Z_EQ + 4.0)
    vertical = np.where(z >= Z_EQ, upper**2.4, lower**8)  # steep exponent = near-vertical sides
    return plan**2.4 + vertical


def plug_body_field(p: np.ndarray) -> np.ndarray:
    """Overmoulded USB plug body in the plug frame (x along the plug): rounded, tapering to the boot."""
    x, y, z = p[:, 0] - 21.0, p[:, 1], p[:, 2]
    taper = 0.86 + 0.14 * smoothstep(-12.0, -2.0, x)
    plan = (np.abs(x / 12.0) ** 6 + np.abs(y / (8.0 * taper)) ** 6) ** (1 / 6)
    return plan**4 + np.abs(z / (4.0 * taper)) ** 4


def radial_solid(field, centre, reach_pos, reach_neg, cuts: int, floor_z: float | None = None) -> bmesh.types.BMesh:
    """Mesh a star-shaped implicit solid by shooting rays from `centre` through a cube-sphere.

    The per-axis reach scales the ray directions so vertices spread evenly over an elongated
    body. Rays that leave through the floor plane first end on the floor (a flat base).
    """
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts - 1, use_grid_fill=True)
    cube = np.array([v.co[:] for v in bm.verts])
    x, y, z = cube.T
    x2, y2, z2 = x * x, y * y, z * z
    sphere = np.stack(
        [
            x * np.sqrt(1 - y2 / 2 - z2 / 2 + y2 * z2 / 3),
            y * np.sqrt(1 - z2 / 2 - x2 / 2 + z2 * x2 / 3),
            z * np.sqrt(1 - x2 / 2 - y2 / 2 + x2 * y2 / 3),
        ],
        axis=1,
    )
    d = sphere * np.where(sphere > 0, reach_pos, reach_neg)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    c = np.asarray(centre, dtype=float)
    far = np.full(len(d), 1000.0)
    if floor_z is not None:
        down = d[:, 2] < -1e-9
        far[down] = np.minimum(far[down], (c[2] - floor_z) / -d[down, 2])
    on_floor = field(c + d * far[:, None]) < 1.0
    lo, hi = np.zeros(len(d)), far.copy()
    for _ in range(50):
        mid = 0.5 * (lo + hi)
        inside = field(c + d * mid[:, None]) < 1.0
        lo = np.where(inside, mid, lo)
        hi = np.where(inside, hi, mid)
    r = np.where(on_floor, far, 0.5 * (lo + hi))
    for v, co in zip(bm.verts, c + d * r[:, None]):
        v.co = co
    return bm


def surface_height(x: float, y: float) -> float:
    """Top of the mouse shell above (x, y), by bisection on the implicit field."""
    lo, hi = Z_EQ, 60.0
    for _ in range(60):
        mid = 0.5 * (lo + hi)
        inside = mouse_field(np.array([[x, y, mid]]))[0] < 1.0
        lo, hi = (mid, hi) if inside else (lo, mid)
    return lo


def palm_seam_from_front(x: float) -> float:
    return PALM_SEAM - PALM_SEAM_BOW * x * x


def classify_face(centre: Vector) -> str:
    """Which part a shell face belongs to: 'gap' (removed), 'left', 'right' or 'shell'."""
    x, y, z = centre
    from_front = L / 2 - y
    seam = palm_seam_from_front(x)
    if z <= SIDE_SEAM_Z:
        return "shell"
    if abs(from_front - seam) < SEAM / 2:  # button / palm seam
        return "gap"
    if from_front < seam and abs(x) < SEAM / 2:  # seam between the buttons
        return "gap"
    if abs(x) < SLOT_W / 2 and abs(from_front - WHEEL_FROM_FRONT) < SLOT_L / 2:  # wheel slot
        return "gap"
    if z < SIDE_SEAM_Z + SEAM and from_front < seam + SEAM / 2:  # side seam under the buttons
        return "gap"
    if from_front < seam:
        return "left" if x < 0 else "right"
    return "shell"


def bisect(bm: bmesh.types.BMesh, co, no) -> None:
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=co, plane_no=no)


def build_mouse_parts() -> dict[str, bmesh.types.BMesh]:
    """Shell, left button and right button as separate meshes split by real seam gaps."""
    bm = radial_solid(mouse_field, (0.0, 0.0, Z_EQ), (31.0, 56.5, 26.0), (31.0, 56.5, 12.0), cuts=128, floor_z=0.0)
    # Every seam edge is an exact plane cut, so the gaps have clean, straight-sided edges.
    for x in (-SEAM / 2, SEAM / 2, -SLOT_W / 2, SLOT_W / 2):
        bisect(bm, (x, 0, 0), (1, 0, 0))
    wheel_y = L / 2 - WHEEL_FROM_FRONT
    for y in (wheel_y - SLOT_L / 2, wheel_y + SLOT_L / 2):
        bisect(bm, (0, y, 0), (0, 1, 0))
    for z in (SIDE_SEAM_Z, SIDE_SEAM_Z + SEAM):
        bisect(bm, (0, 0, z), (0, 0, 1))
    # The palm seam bows: straighten it (y -> y - k x^2), cut with planes, then bend it back.
    for v in bm.verts:
        v.co.y -= PALM_SEAM_BOW * v.co.x**2
    for y in (L / 2 - PALM_SEAM - SEAM / 2, L / 2 - PALM_SEAM + SEAM / 2):
        bisect(bm, (0, y, 0), (0, 1, 0))
    for v in bm.verts:
        v.co.y += PALM_SEAM_BOW * v.co.x**2

    parts = {}
    for name in ("shell", "left", "right"):
        piece = bm.copy()
        drop = [f for f in piece.faces if classify_face(f.calc_center_median()) != name]
        bmesh.ops.delete(piece, geom=drop, context="FACES")
        for f in piece.faces:
            f.smooth = True
        parts[name] = piece
    bm.free()
    return parts


def lathe(bm: bmesh.types.BMesh, profile, origin, axis, segments: int = 40) -> None:
    """Closed surface of revolution: profile is [(distance along axis, radius), ...]."""
    axis = Vector(axis).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    o = Vector(origin)
    rings = []
    for a, r in profile:
        ring = []
        for i in range(segments):
            t = 2 * math.pi * i / segments
            ring.append(bm.verts.new(o + axis * a + (u * math.cos(t) + v * math.sin(t)) * r))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((r0[i], r0[j], r1[j], r1[i])).smooth = True
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])


def build_wheel() -> bmesh.types.BMesh:
    """Scroll wheel in its own frame (axle along X): ribbed rubber tread on a dark hub."""
    ribs, per_rib, rows = 30, 10, 16
    k = ribs * per_rib
    theta = np.linspace(0.0, 2 * np.pi, k, endpoint=False)
    ridge = 0.5 + 0.5 * np.tanh(2.2 * np.sin(ribs * theta))  # 1 on a rib, 0 in a groove
    bm = bmesh.new()
    rings = []
    for u in np.linspace(-1.0, 1.0, rows + 1):
        r = WHEEL_R - 0.9 * abs(u) ** 5 - 0.45 * (1 - ridge) * (1 - abs(u) ** 8)
        x = u * WHEEL_W / 2
        rings.append([bm.verts.new((x, ri * math.cos(t), ri * math.sin(t))) for ri, t in zip(r, theta)])
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(k):
            j = (i + 1) % k
            bm.faces.new((r0[i], r0[j], r1[j], r1[i])).smooth = True
    for edge, sign in ((rings[0], -1.0), (rings[-1], 1.0)):  # shoulder down to a flat hub
        x_in = sign * (WHEEL_W / 2 - 0.25)
        inner = [bm.verts.new((x_in, 7.6 * math.cos(t), 7.6 * math.sin(t))) for t in theta]
        for i in range(k):
            j = (i + 1) % k
            f = bm.faces.new((edge[i], edge[j], inner[j], inner[i]))
            f.material_index = 1
        hub = bm.faces.new(inner)
        hub.material_index = 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def rounded_rect(a: float, b: float, r: float, n: int = 8) -> list[tuple[float, float]]:
    """Counter-clockwise rounded rectangle with half-sizes a x b and corner radius r."""
    pts = []
    corners = ((a - r, b - r, 0), (-(a - r), b - r, 90), (-(a - r), -(b - r), 180), (a - r, -(b - r), 270))
    for cx, cy, start in corners:
        for i in range(n + 1):
            t = math.radians(start + 90 * i / n)
            pts.append((cx + r * math.cos(t), cy + r * math.sin(t)))
    return pts


def build_usb_shell(x0: float, x1: float, wall: float = 0.32) -> bmesh.types.BMesh:
    """USB-A metal shell (plug frame): a thin rounded-rectangle tube open at the tip."""
    outer = rounded_rect(6.0, 2.25, 0.65)
    inner = rounded_rect(6.0 - wall, 2.25 - wall, 0.35)
    bm = bmesh.new()
    rings = [
        [bm.verts.new((x0, u, v)) for u, v in outer],
        [bm.verts.new((x1, u, v)) for u, v in outer],
        [bm.verts.new((x1, u, v)) for u, v in inner],
        [bm.verts.new((x0, u, v)) for u, v in inner],
    ]
    n = len(outer)
    for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((rings[a][i], rings[a][j], rings[b][j], rings[b][i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def box_bmesh(bm: bmesh.types.BMesh, lo, hi, material_index: int = 0) -> None:
    lo, hi = Vector(lo), Vector(hi)
    res = bmesh.ops.create_cube(bm, size=1.0)
    for v in res["verts"]:
        v.co = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2)) + Vector(
            (v.co.x * (hi.x - lo.x), v.co.y * (hi.y - lo.y), v.co.z * (hi.z - lo.z))
        )
    for f in {f for v in res["verts"] for f in v.link_faces}:
        f.material_index = material_index


def catmull_rom(points, step: float = 1.0) -> np.ndarray:
    """Centripetal Catmull-Rom through points[1:-1]; points[0] and [-1] only steer the ends."""
    pts = np.asarray(points, dtype=float)
    out = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1 : i + 3]
        t0 = 0.0
        t1 = t0 + np.linalg.norm(p1 - p0) ** 0.5
        t2 = t1 + np.linalg.norm(p2 - p1) ** 0.5
        t3 = t2 + np.linalg.norm(p3 - p2) ** 0.5
        for t in np.linspace(t1, t2, max(2, int(np.linalg.norm(p2 - p1) / step)), endpoint=False):
            a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
            a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
            b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
            out.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    out.append(pts[-2])
    return np.array(out)


def cosine_ease(t: np.ndarray) -> np.ndarray:
    """1 -> 0 smoothly as t goes 0 -> 1."""
    t = np.clip(t, 0.0, 1.0)
    return 0.5 * (1.0 + np.cos(np.pi * t))


# ======================================================================= materials


def new_material(name: str):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    return mat, mat.node_tree, nodes["Principled BSDF"]


def plastic(name: str, rgb, roughness: float, spread: float = 0.05, bump: float = 0.04, grain: float = 2.5, **extra):
    """Moulded plastic: base colour plus a fine noise that varies roughness and bumps the surface."""
    mat, tree, bsdf = new_material(name)
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    for key, value in extra.items():
        bsdf.inputs[key].default_value = value
    coords = tree.nodes.new("ShaderNodeTexCoord")
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = grain  # object space is mm: ~0.4 mm speckle
    noise.inputs["Detail"].default_value = 4.0
    tree.links.new(coords.outputs["Object"], noise.inputs["Vector"])
    rough = tree.nodes.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value = roughness - spread
    rough.inputs["To Max"].default_value = roughness + spread
    tree.links.new(noise.outputs["Fac"], rough.inputs["Value"])
    tree.links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    bump_node = tree.nodes.new("ShaderNodeBump")
    bump_node.inputs["Strength"].default_value = bump
    tree.links.new(noise.outputs["Fac"], bump_node.inputs["Height"])
    tree.links.new(bump_node.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def metal(name: str, rgb, roughness: float):
    mat, _, bsdf = new_material(name)
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = 1.0
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def wood(name: str):
    """Light oak veneer: wandering growth bands, fine fibres, a satin lacquer."""
    mat, tree, bsdf = new_material(name)
    n, link = tree.nodes, tree.links
    coords = n.new("ShaderNodeTexCoord")
    # Squash X so every feature runs long along the grain (desk space is mm).
    along = n.new("ShaderNodeMapping")
    along.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(3.0))
    along.inputs["Scale"].default_value = (0.15, 1.0, 1.0)
    link.new(coords.outputs["Object"], along.inputs["Vector"])
    bands = n.new("ShaderNodeTexWave")
    bands.wave_type = "BANDS"
    bands.bands_direction = "Y"
    bands.inputs["Scale"].default_value = 0.045
    bands.inputs["Distortion"].default_value = 5.0
    bands.inputs["Detail"].default_value = 3.0
    bands.inputs["Detail Scale"].default_value = 0.6
    link.new(along.outputs["Vector"], bands.inputs["Vector"])
    fibre_map = n.new("ShaderNodeMapping")
    fibre_map.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(3.0))
    fibre_map.inputs["Scale"].default_value = (0.02, 1.0, 1.0)
    link.new(coords.outputs["Object"], fibre_map.inputs["Vector"])
    fibres = n.new("ShaderNodeTexNoise")
    fibres.inputs["Scale"].default_value = 1.3
    fibres.inputs["Detail"].default_value = 8.0
    fibres.inputs["Roughness"].default_value = 0.65
    link.new(fibre_map.outputs["Vector"], fibres.inputs["Vector"])
    mix = n.new("ShaderNodeMix")
    mix.data_type = "FLOAT"
    mix.inputs["Factor"].default_value = 0.35
    link.new(bands.outputs["Fac"], mix.inputs[2])
    link.new(fibres.outputs["Fac"], mix.inputs[3])
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "EASE"
    stops = ramp.color_ramp.elements
    stops[0].position, stops[0].color = 0.2, (0.33, 0.19, 0.085, 1.0)
    stops[1].position, stops[1].color = 0.85, (0.68, 0.47, 0.26, 1.0)
    mid = stops.new(0.55)
    mid.color = (0.55, 0.36, 0.18, 1.0)
    link.new(mix.outputs[0], ramp.inputs["Fac"])
    # Broad, gentle tone drift so the panel is not perfectly uniform.
    drift = n.new("ShaderNodeTexNoise")
    drift.inputs["Scale"].default_value = 0.006
    drift.inputs["Detail"].default_value = 2.0
    link.new(coords.outputs["Object"], drift.inputs["Vector"])
    tone = n.new("ShaderNodeMix")
    tone.data_type = "RGBA"
    tone.blend_type = "MULTIPLY"
    link.new(drift.outputs["Fac"], tone.inputs["Factor"])
    tone.inputs["Factor"].default_value = 0.25
    link.new(ramp.outputs["Color"], tone.inputs[6])
    tone.inputs[7].default_value = (0.82, 0.78, 0.74, 1.0)
    link.new(tone.outputs[2], bsdf.inputs["Base Color"])
    rough = n.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value = 0.52
    rough.inputs["To Max"].default_value = 0.36
    link.new(mix.outputs[0], rough.inputs["Value"])
    link.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    bump = n.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.08
    link.new(fibres.outputs["Fac"], bump.inputs["Height"])
    link.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Coat Weight"].default_value = 0.18
    bsdf.inputs["Coat Roughness"].default_value = 0.18
    return mat


# ======================================================================= scene


def mesh_object(name: str, bm: bmesh.types.BMesh, parent, materials, location=(0, 0, 0)):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for mat in materials:
        me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    obj.parent = parent
    obj.location = location
    bpy.context.scene.collection.objects.link(obj)
    return obj


def empty(name: str, parent=None, location=(0, 0, 0), rotation_z: float = 0.0, scale: float = 1.0):
    obj = bpy.data.objects.new(name, None)
    obj.parent = parent
    obj.location = location
    obj.rotation_euler = (0.0, 0.0, rotation_z)
    obj.scale = (scale, scale, scale)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def bake_modifiers(obj) -> None:
    """Replace the object's mesh with its evaluated result (applies modifiers without bpy.ops)."""
    bpy.context.view_layer.update()
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    baked = bpy.data.meshes.new_from_object(evaluated)
    obj.modifiers.clear()
    obj.data = baked


def aim(obj, target: Vector) -> None:
    obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()


def from_angles(azimuth_deg: float, elevation_deg: float) -> Vector:
    az, el = math.radians(azimuth_deg), math.radians(elevation_deg)
    return Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)))


def build_scene() -> dict[str, list]:
    scene = bpy.context.scene
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj)

    shell_plastic = plastic("shell_plastic", (0.028, 0.028, 0.030), 0.46)
    button_plastic = plastic("button_plastic", (0.028, 0.028, 0.030), 0.40)
    rubber = plastic("wheel_rubber", (0.085, 0.085, 0.09), 0.62, spread=0.08, bump=0.08, grain=4.0)
    hub_plastic = plastic("wheel_hub", (0.02, 0.02, 0.022), 0.35)
    cable_pvc = plastic("cable_pvc", (0.014, 0.014, 0.015), 0.42, bump=0.02)
    plug_plastic = plastic("plug_plastic", (0.016, 0.016, 0.017), 0.38)
    nickel = metal("nickel", (0.80, 0.80, 0.82), 0.22)
    tongue_plastic = plastic("tongue_plastic", (0.70, 0.70, 0.68), 0.40)
    gold = metal("gold", (1.0, 0.76, 0.34), 0.25)

    root = empty("root_mm", scale=MM)

    desk = bmesh.new()
    bmesh.ops.create_grid(desk, x_segments=1, y_segments=1, size=800.0)
    mesh_object("desk", desk, root, [wood("desk_wood")])

    heading = math.radians(MOUSE_HEADING)
    mouse = empty("mouse", root, (*MOUSE_AT, 0.0), heading - math.pi / 2)
    parts = build_mouse_parts()
    objs = {
        "shell": mesh_object("shell", parts["shell"], mouse, [shell_plastic]),
        "left": mesh_object("button_left", parts["left"], mouse, [button_plastic]),
        "right": mesh_object("button_right", parts["right"], mouse, [button_plastic]),
    }
    for obj in objs.values():
        mod = obj.modifiers.new("thickness", "SOLIDIFY")
        mod.thickness = SHELL_THICKNESS
        mod.offset = -1.0
        mod.use_even_offset = True
        mod.use_quality_normals = True

    wheel_y = L / 2 - WHEEL_FROM_FRONT
    wheel_z = surface_height(0.0, wheel_y) + WHEEL_PROTRUDE - WHEEL_R
    wheel = mesh_object("scroll_wheel", build_wheel(), mouse, [rubber, hub_plastic], (0.0, wheel_y, wheel_z))
    wheel.rotation_euler = (math.radians(4.0), 0.0, 0.0)  # ribs off the symmetric pose

    relief = bmesh.new()
    lathe(
        relief,
        [(-3.0, 3.1), (0.0, 3.1), (1.0, 3.0), (6.0, 2.45), (RELIEF_LEN - 0.6, 2.05), (RELIEF_LEN, 1.95)],
        (0.0, L / 2, CABLE_EXIT_Z),
        (0.0, 1.0, 0.0),
    )
    strain_relief = mesh_object("strain_relief", relief, mouse, [cable_pvc])

    # Cable route on the desk: leave the strain relief straight, drop to the desk, loop
    # through CABLE_VIA and arrive at the plug along its axis.
    to_desk = Matrix.Translation((*MOUSE_AT, 0.0)) @ Matrix.Rotation(heading - math.pi / 2, 4, "Z")
    start = (to_desk @ Vector((0.0, L / 2 + RELIEF_LEN, 0.0))).to_2d()
    out_dir = Vector((math.cos(heading), math.sin(heading)))
    plug_dir = Vector((math.cos(math.radians(PLUG_HEADING)), math.sin(math.radians(PLUG_HEADING))))
    end = Vector(PLUG_AT)
    ctrl = [start - out_dir * 10, start, start + out_dir * 12, *map(Vector, CABLE_VIA), end, end + plug_dir * 10]
    path = catmull_rom([tuple(p) for p in ctrl], step=1.0)
    seg = np.linalg.norm(np.diff(path, axis=0), axis=1)
    s = np.concatenate([[0.0], np.cumsum(seg)])
    z = (
        CABLE_R
        + (CABLE_EXIT_Z - CABLE_R) * cosine_ease((s - 2.0) / 28.0)
        + (PLUG_AXIS_Z - CABLE_R) * cosine_ease((s[-1] - s) / 14.0)
    )
    pts = [(*(start - out_dir * 3.0), CABLE_EXIT_Z)]  # begin hidden inside the relief
    pts += [(px, py, pz) for (px, py), pz in zip(path, z)]
    pts.append((*(end + plug_dir * 2.0), PLUG_AXIS_Z))  # end hidden inside the plug boot
    curve = bpy.data.curves.new("usb_cable", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = CABLE_R
    curve.bevel_resolution = 6
    curve.use_fill_caps = True
    spline = curve.splines.new("POLY")
    spline.points.add(len(pts) - 1)
    for point, co in zip(spline.points, pts):
        point.co = (*co, 1.0)
    spline.use_smooth = True
    curve_obj = bpy.data.objects.new("usb_cable_curve", curve)
    curve_obj.parent = root
    scene.collection.objects.link(curve_obj)
    bpy.context.view_layer.update()
    cable_mesh = bpy.data.meshes.new_from_object(curve_obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(curve_obj)
    cable_mesh.materials.clear()
    cable_mesh.materials.append(cable_pvc)
    cable = bpy.data.objects.new("usb_cable", cable_mesh)
    cable.parent = root
    scene.collection.objects.link(cable)

    # USB-A plug (plug frame: +X toward the metal tip, origin where the cable enters).
    plug = empty("usb_plug", root, (*PLUG_AT, PLUG_AXIS_Z), math.radians(PLUG_HEADING))
    boot = bmesh.new()
    lathe(boot, [(-1.0, 2.05), (0.0, 2.1), (2.0, 2.25), (5.0, 2.7), (8.0, 3.2), (10.5, 3.5)], (0, 0, 0), (1, 0, 0))
    plug_parts = [
        mesh_object("plug_boot", boot, plug, [plug_plastic]),
        mesh_object(
            "plug_body",
            radial_solid(plug_body_field, (21.0, 0.0, 0.0), (12.0, 8.0, 4.0), (12.0, 8.0, 4.0), cuts=40),
            plug,
            [plug_plastic],
        ),
    ]
    for f in plug_parts[-1].data.polygons:
        f.use_smooth = True
    metal_shell = mesh_object("plug_metal", build_usb_shell(31.5, 44.0), plug, [nickel])
    holes = bmesh.new()
    for y in (-3.3, 3.3):
        box_bmesh(holes, (38.3, y - 0.9, 1.6), (40.7, y + 0.9, 2.7))
    cutter = mesh_object("plug_hole_cutter", holes, plug, [])
    cut = metal_shell.modifiers.new("holes", "BOOLEAN")
    cut.operation = "DIFFERENCE"
    cut.solver = "EXACT"
    cut.object = cutter
    bake_modifiers(metal_shell)
    bpy.data.objects.remove(cutter)
    inner_floor = -2.25 + 0.32
    tongue = bmesh.new()
    box_bmesh(tongue, (33.0, -5.1, inner_floor), (43.2, 5.1, -0.1))
    for y in (-3.75, -1.25, 1.25, 3.75):
        box_bmesh(tongue, (37.0, y - 0.5, -0.1), (42.6, y + 0.5, -0.04), material_index=1)
    plug_parts += [metal_shell, mesh_object("plug_tongue", tongue, plug, [tongue_plastic, gold])]

    return {
        "scroll_wheel": [wheel],
        "left": [objs["left"]],
        "right": [objs["right"]],
        "usb_cable": [cable, strain_relief],
        "usb_plug": plug_parts,
        "shell": [objs["shell"]],
    }


def setup_camera_and_light(focus_on: Vector):
    scene = bpy.context.scene
    target = Vector(CAM_TARGET) * MM
    cam_data = bpy.data.cameras.new("camera")
    cam_data.lens = LENS
    cam_data.sensor_width = 36.0
    cam_data.clip_start = 0.01
    cam_data.dof.use_dof = True
    cam_data.dof.aperture_fstop = FSTOP
    focus = empty("focus", location=focus_on)
    cam_data.dof.focus_object = focus
    cam = bpy.data.objects.new("camera", cam_data)
    cam.location = target + from_angles(CAM_AZIMUTH, CAM_ELEVATION) * CAM_DISTANCE * MM
    aim(cam, target)
    scene.collection.objects.link(cam)
    scene.camera = cam

    # Soft daylight: a big window-like key from the left and behind, a weak fill, a pale sky.
    for name, az, el, dist, size, energy, colour in (
        ("key_window", 160.0, 55.0, 1.3, (1.4, 1.0), 30.0, (1.0, 0.96, 0.90)),
        ("fill", 300.0, 25.0, 1.5, (1.0, 1.0), 6.0, (0.92, 0.96, 1.0)),
    ):
        light = bpy.data.lights.new(name, "AREA")
        light.shape = "RECTANGLE"
        light.size, light.size_y = size
        light.energy = energy
        light.color = colour
        obj = bpy.data.objects.new(name, light)
        obj.location = target + from_angles(az, el) * dist
        aim(obj, target)
        scene.collection.objects.link(obj)

    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    background = world.node_tree.nodes["Background"]
    background.inputs["Color"].default_value = (0.62, 0.68, 0.78, 1.0)
    background.inputs["Strength"].default_value = 0.3
    scene.world = world
    return cam


def setup_render(samples: int, percent: int) -> None:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    gpu = False
    try:
        prefs.compute_device_type = "METAL"
        prefs.refresh_devices()
        for device in prefs.devices:
            device.use = device.type == "METAL"
            gpu = gpu or device.use
    except (TypeError, ValueError):
        gpu = False
    scene.cycles.device = "GPU" if gpu else "CPU"
    print(f"render device: {scene.cycles.device}")
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except TypeError:
        pass
    scene.cycles.seed = 7
    scene.cycles.blur_glossy = 1.0
    scene.render.resolution_x, scene.render.resolution_y = 1600, 1200
    scene.render.resolution_percentage = percent
    scene.view_settings.view_transform = "AgX"
    for look in ("AgX - Medium High Contrast", "Medium High Contrast"):
        try:
            scene.view_settings.look = look
            break
        except TypeError:
            continue
    settings = scene.render.image_settings
    settings.file_format = "JPEG"
    settings.color_mode = "RGB"
    settings.quality = 88


# ======================================================================= annotations


def visible_box(objs, cam) -> dict[str, float]:
    """Normalised (top-left origin) box around the parts of `objs` the camera actually sees.

    Every evaluated vertex is projected with world_to_camera_view; vertices outside the frame,
    or hidden behind a different object (checked with a ray from the camera), are skipped.
    """
    scene = bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    cam_pos = cam.matrix_world.translation
    names = {o.name for o in objs}
    xs, ys = [], []
    for obj in objs:
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        to_world = evaluated.matrix_world.copy()
        stride = 2 if len(mesh.vertices) > 60000 else 1
        for index in range(0, len(mesh.vertices), stride):
            world = to_world @ mesh.vertices[index].co
            p = world_to_camera_view(scene, cam, world)
            if p.z <= 0 or not (0.0 <= p.x <= 1.0 and 0.0 <= p.y <= 1.0):
                continue
            ray = world - cam_pos
            dist = ray.length
            hit, _, _, _, hit_obj, _ = scene.ray_cast(depsgraph, cam_pos, ray / dist, distance=dist - 2e-5)
            if hit and hit_obj.name not in names:
                continue
            xs.append(p.x)
            ys.append(1.0 - p.y)
        evaluated.to_mesh_clear()
    if not xs:
        raise RuntimeError(f"none of {sorted(names)} is visible to the camera")
    x0, x1 = max(0.0, min(xs) - BOX_PAD), min(1.0, max(xs) + BOX_PAD)
    y0, y1 = max(0.0, min(ys) - BOX_PAD), min(1.0, max(ys) + BOX_PAD)
    return {"x": round(x0, 4), "y": round(y0, 4), "w": round(x1 - x0, 4), "h": round(y1 - y0, 4)}


def write_annotations(groups, cam, out_dir: Path) -> dict:
    render = bpy.context.scene.render
    labels = [
        ("scroll_wheel", "scroll_wheel", "Scroll wheel"),
        ("mouse_button", "left", "Left button"),
        ("mouse_button", "right", "Right button"),
        ("usb_cable", "usb_cable", "USB cable"),
        ("usb_plug", "usb_plug", "USB-A plug"),
        ("shell", "shell", "Plastic shell"),
    ]
    data = {
        "image": "mouse.jpg",
        "width": render.resolution_x * render.resolution_percentage // 100,
        "height": render.resolution_y * render.resolution_percentage // 100,
        "item": ANNOTATION_ITEM,
        "visible_components": [
            {"component_type": ctype, "label": label, "box": visible_box(groups[key], cam), "confidence": "high"}
            for ctype, key, label in labels
        ],
        "notes": NOTES,
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "annotations.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    return data


def main() -> None:
    args = parse_args()
    t0 = time.perf_counter()
    groups = build_scene()
    wheel = groups["scroll_wheel"][0]
    bpy.context.view_layer.update()
    cam = setup_camera_and_light(focus_on=wheel.matrix_world.translation.copy())
    setup_render(args.samples, args.percent)
    bpy.context.view_layer.update()
    data = write_annotations(groups, cam, args.out)
    print(f"scene + annotations: {time.perf_counter() - t0:.1f} s")
    for comp in data["visible_components"]:
        print(f"  {comp['label']:<14} {comp['box']}")
    if args.no_render:
        return
    scene = bpy.context.scene
    scene.render.filepath = str(args.out / "mouse.jpg")
    t1 = time.perf_counter()
    bpy.ops.render.render(write_still=True)
    print(f"render: {time.perf_counter() - t1:.1f} s at {args.samples} samples, {args.percent} %")


if __name__ == "__main__":
    main()
