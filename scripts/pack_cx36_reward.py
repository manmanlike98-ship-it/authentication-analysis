"""Pack the CX-36 Boss reward view model into the shared game bundles.

Optional art build dependencies: numpy, scipy, Pillow, fast_simplification.
The regular Web and mini-game builds use the checked-in packed geometry.
"""
import base64
from io import BytesIO
import json
from pathlib import Path
import struct

import fast_simplification
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "art/models/cx-36/CX-36-boss-reward.glb"
BUNDLES = (
    ROOT / "src/web/js/app.bundle.js",
    ROOT / "src/minigame/core/app.bundle.js",
)
DTYPES = {5123: "<u2", 5125: "<u4", 5126: "<f4"}
COMPONENTS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}
MAGAZINE_ANCHOR = np.array([0, -.02, -.0665])


def encoded(data, dtype):
    return base64.b64encode(np.asarray(data, dtype=dtype).tobytes()).decode("ascii")


def load_source():
    raw = SOURCE.read_bytes()
    json_length = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:20 + json_length])
    return doc, memoryview(raw)[28 + json_length:]


def extract(doc, binary):
    def buffer(index):
        view = doc["bufferViews"][index]
        offset = view.get("byteOffset", 0)
        return binary[offset:offset + view["byteLength"]]

    def attr(index):
        item = doc["accessors"][index]
        return np.frombuffer(
            buffer(item["bufferView"]),
            dtype=DTYPES[item["componentType"]],
            count=item["count"] * COMPONENTS[item["type"]],
            offset=item.get("byteOffset", 0),
        ).reshape(-1, COMPONENTS[item["type"]])

    def texture(index):
        source = doc["textures"][index]["source"]
        return Image.open(BytesIO(buffer(doc["images"][source]["bufferView"])))

    return attr, texture


def classify(material):
    pbr = material["pbrMetallicRoughness"]
    name = material["name"].lower()
    if name == "biometric reader":
        return "reader"
    if name == "frosted energy core":
        return "core"
    if name == "holo lens":
        return "optic-glass"
    if material.get("alphaMode") == "BLEND":
        return "glass"
    if name in {"cyan", "pink", "lens"}:
        return "light"
    if name.startswith(("white", "ivory", "front ceramic")):
        return "ceramic"
    if pbr.get("metallicFactor", 0) >= .47:
        return "metal"
    return "shell"


def convert(doc, binary):
    attr, texture = extract(doc, binary)
    groups = {}
    triangle_count = 0
    for mesh in doc["meshes"]:
        if mesh["name"] == "Spare magazine":
            continue
        part = "magazine" if mesh["name"] == "Energy magazine" else "body"
        for primitive in mesh["primitives"]:
            material = doc["materials"][primitive["material"]]
            style = classify(material)
            attrs = primitive["attributes"]
            positions = attr(attrs["POSITION"])
            normals = attr(attrs["NORMAL"])
            uv = attr(attrs["TEXCOORD_0"])
            triangles = attr(primitive["indices"]).reshape(-1, 3)
            if (mesh["name"] == "Integrated holographic optic"
                    or style in {"ceramic", "reader", "glass", "core"}
                    or (style == "light" and mesh["name"] == "Detail")
                    or len(triangles) <= 120):
                # Keep hard edges, texture seams and the shell of the transparent insert exact.
                nearby, faces = np.unique(triangles, return_inverse=True)
                faces = faces.reshape(-1, 3)
                points = positions[nearby]
            else:
                points, remap = np.unique(np.round(positions, 6), axis=0, return_inverse=True)
                faces = remap[triangles].astype(np.int32)
                faces = faces[(faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])]
                if not len(faces):
                    continue
                rate = .32 if style == "shell" and mesh["name"] in {"Body", "Stock", "Grip"} else .22
                target = min(len(faces), max(120, round(len(faces) * rate)))
                if target < len(faces):
                    points, faces = fast_simplification.simplify(points.astype(np.float64), faces, target_count=target)
                if not len(faces):
                    continue
                nearby = cKDTree(positions).query(points)[1]
            # The runtime uses +Y up and -Z toward the front of the display model.
            positions = points[:, [2, 1, 0]] * [.63, .63, -.63] + [0, -.085, -.03837]
            if part == "magazine":
                positions -= MAGAZINE_ANCHOR
            normals = normals[nearby][:, [2, 1, 0]] * [1, 1, -1]
            shade = np.array(material["pbrMetallicRoughness"]["baseColorFactor"][:3])
            if style == "light":
                shade = np.clip(shade * .34 + np.array(material["emissiveFactor"]) * 1.18, 0, 1)
            shade = np.broadcast_to(shade, (len(points), 3))
            groups.setdefault((part, style), []).append((positions, normals, shade, uv[nearby], faces))
            triangle_count += len(faces)

    entries = []
    for (part, style), records in groups.items():
        offsets = np.cumsum([0] + [len(row[0]) for row in records[:-1]])
        faces = np.concatenate([row[4] + offset for row, offset in zip(records, offsets)])
        positions, normals, colors, uv = (np.concatenate([r[i] for r in records]) for i in range(4))
        used_uv = style in {"ceramic", "core", "reader"}
        columns = [
            np.rint(positions * 16000),
            np.rint(np.clip(normals, -1, 1) * 127),
            np.rint(np.clip(colors, 0, 1) * 255),
        ]
        if used_uv:
            columns.append(np.rint(np.clip(uv * 4096, -32768, 32767)))
        # Merge only vertices with identical packed attributes, preserving normal and UV seams.
        vertices, remap = np.unique(np.column_stack(columns).astype(np.int16), axis=0, return_inverse=True)
        if len(vertices) >= 65536:
            raise ValueError("CX-36 batch exceeds the unsigned 16-bit index range")
        entries.append([
            part, style, encoded(vertices[:, :3], "<i2"),
            encoded(vertices[:, 3:6], "i1"), encoded(vertices[:, 6:9], "u1"),
            encoded(vertices[:, 9:11], "<i2") if used_uv else "", encoded(remap[faces], "<u2"),
        ])

    images = {}
    for style, image_name in (
        ("ceramic", "ceramic_color"),
        ("reader", "fingerprint_emissive"),
        ("core", "energy_core_emissive"),
    ):
        index = next(i for i, t in enumerate(doc["textures"]) if doc["images"][t["source"]]["name"] == image_name)
        pixels = texture(index).convert("L").resize((128, 128), Image.Resampling.LANCZOS)
        images[style] = encoded(np.asarray(pixels), "u1")

    return json.dumps({"parts": entries, "images": images}, separators=(",", ":")), triangle_count


def main():
    payload, triangle_count = convert(*load_source())
    if len(payload.encode()) > 650_000:
        raise ValueError("CX-36 asset exceeds the reserved mini-game budget")
    marker = "const cx36RewardAsset="
    paths = [p.read_bytes() for p in BUNDLES]
    if paths[0] != paths[1]:
        raise ValueError("Web and mini-game engine bundles differ")
    data = paths[0].decode("utf-8")
    start = data.index(marker) + len(marker)
    end = data.index(";\n", start)
    packed = (data[:start] + payload + data[end:]).encode("utf-8")
    for path in BUNDLES:
        path.write_bytes(packed)
    print(f"CX-36 reward: {triangle_count:,} triangles, {len(payload):,} packed characters")


if __name__ == "__main__":
    main()
