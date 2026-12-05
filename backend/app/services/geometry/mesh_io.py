"""Mesh export: triangle arrays, a watertightness check and a binary STL writer."""

from __future__ import annotations

import struct

import numpy as np
from manifold3d import Error, Manifold

# One binary STL record: facet normal, three vertices, attribute byte count (50 bytes).
_STL_RECORD = np.dtype([("normal", "<f4", (3,)), ("vertices", "<f4", (3, 3)), ("attr", "<u2")])


def mesh_arrays(part: Manifold) -> tuple[np.ndarray, np.ndarray]:
    """Vertex positions (N, 3) float64 and triangle indices (M, 3) int64, CCW outward."""
    mesh = part.to_mesh()
    verts = np.asarray(mesh.vert_properties, dtype=np.float64)[:, :3]
    tris = np.asarray(mesh.tri_verts, dtype=np.int64).reshape(-1, 3)
    return verts, tris


def is_closed_mesh(tris: np.ndarray) -> bool:
    """True when every edge is shared by exactly two triangles with opposite winding."""
    if len(tris) == 0:
        return False
    n = int(tris.max()) + 1
    a = tris.reshape(-1)
    b = tris[:, [1, 2, 0]].reshape(-1)
    directed = a * n + b
    if len(np.unique(directed)) != len(directed):
        return False  # an edge used twice in the same direction: flipped or non-manifold
    _, counts = np.unique(np.minimum(a, b) * n + np.maximum(a, b), return_counts=True)
    return bool(np.all(counts == 2))


def is_watertight(part: Manifold) -> bool:
    if part.status() != Error.NoError or part.is_empty():
        return False
    return is_closed_mesh(mesh_arrays(part)[1])


def facet_normals(verts: np.ndarray, tris: np.ndarray) -> np.ndarray:
    """Unit normals per triangle; sliver triangles with no area get +Z."""
    tri = verts[tris]
    normals = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    length = np.linalg.norm(normals, axis=1)
    ok = length > 1e-12
    normals[ok] /= length[ok, None]
    normals[~ok] = (0.0, 0.0, 1.0)
    return normals


def binary_stl(verts: np.ndarray, tris: np.ndarray, header: str) -> bytes:
    """Binary STL: 80-byte header, uint32 triangle count, then 50-byte facet records."""
    records = np.zeros(len(tris), dtype=_STL_RECORD)
    records["normal"] = facet_normals(verts, tris)
    records["vertices"] = verts[tris]
    # A header starting with "solid" makes some readers treat the file as ASCII STL.
    head = header.encode("ascii", "replace")[:80].ljust(80, b" ")
    if head.startswith(b"solid"):
        head = b"_" + head[1:]
    return head + struct.pack("<I", len(tris)) + records.tobytes()
