"""Regenerate Sotto's public demo geometry and artwork (requires Pillow)."""

import io
import json
import math
import struct
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter


ASSETS = Path(__file__).resolve().parent
SEGMENTS = 48


def layers(center, rings, profile=1):
    """Return a mesh of successive rounded rings on the XY plane."""
    vertices, indices = [], []
    x, y, z = center
    for width, height, depth in rings:
        for index in range(SEGMENTS):
            angle = math.tau * index / SEGMENTS
            u, v = math.cos(angle), math.sin(angle)
            vertices.append((
                x + width * math.copysign(abs(u) ** profile, u),
                y + height * math.copysign(abs(v) ** profile, v),
                z + depth,
            ))
    for row in range(len(rings) - 1):
        for index in range(SEGMENTS):
            current = row * SEGMENTS + index
            after = row * SEGMENTS + (index + 1) % SEGMENTS
            indices.extend((current, current + SEGMENTS, after, after, current + SEGMENTS, after + SEGMENTS))
    return vertices, indices


def cap(center, width, height, depth):
    rings = [(width * radius, height * radius, depth * z) for radius, z in [
        (0.001, 1), (0.55, 0.86), (0.86, 0.59), (0.99, 0.24), (1, 0.02),
        (0.96, -0.18), (0.82, -0.28), (0.001, -0.28),
    ]]
    return layers(center, rings, 0.78)


def ring(center, width, height, thickness):
    return layers(center, [
        (width + thickness * math.cos(turn * math.tau / 12),
         height + thickness * math.cos(turn * math.tau / 12),
         thickness * math.sin(turn * math.tau / 12)) for turn in range(13)
    ], 0.89)


def combined(*meshes):
    vertices, indices = [], []
    for points, faces in meshes:
        indices.extend(index + len(vertices) for index in faces)
        vertices.extend(points)
    return vertices, indices


PARTS = [
    ("demo-loops", "#526481", combined(
        ring((-0.075, 0.002, -0.014), .039, .024, .004),
        ring((0.075, 0.002, -0.014), .039, .024, .004))),
    ("demo-base", "#485776", cap((0, 0, 0), .074, .045, .023)),
    ("demo-liner", "#87A5D9", ring((0, 0, .027), .066, .039, .005)),
    ("demo-insert", "#6DB6B7", cap((0, 0, .022), .050, .030, .006)),
    ("demo-cover", "#53658C", cap((0, 0, .030), .063, .036, .019)),
    ("demo-indicator", "#C5D6F9", cap((.029, -.012, .043), .010, .004, .005)),
]


def write_model():
    data = bytearray()
    model = {
        "asset": {"version": "2.0", "generator": "Sotto demo asset generator"},
        "scene": 0, "scenes": [{"nodes": list(range(len(PARTS)))}],
        "nodes": [], "meshes": [], "materials": [], "accessors": [], "bufferViews": [],
    }

    def accessor(values, fmt, typ, component, bounds):
        start = len(data)
        data.extend(struct.pack("<" + fmt * len(values), *values))
        view = len(model["bufferViews"])
        model["bufferViews"].append({"buffer": 0, "byteOffset": start, "byteLength": len(data) - start})
        data.extend(b"\0" * (-len(data) % 4))
        model["accessors"].append({
            "bufferView": view, "componentType": component, "count": len(values) // (3 if typ == "VEC3" else 1),
            "type": typ, **bounds,
        })
        return len(model["accessors"]) - 1

    for index, (name, color, (vertices, faces)) in enumerate(PARTS):
        positions = [value for point in vertices for value in point]
        position = accessor(positions, "f", "VEC3", 5126, {
            "min": [min(axis) for axis in zip(*vertices)],
            "max": [max(axis) for axis in zip(*vertices)],
        })
        indices = accessor(faces, "H", "SCALAR", 5123, {})
        model["nodes"].append({"name": name, "mesh": index})
        model["meshes"].append({
            "primitives": [{"attributes": {"POSITION": position}, "indices": indices, "material": index}],
        })
        channels = [(int(color[offset:offset + 2], 16) / 255) ** 2.2 for offset in (1, 3, 5)]
        model["materials"].append({
            "doubleSided": True,
            "pbrMetallicRoughness": {"baseColorFactor": channels + [1], "metallicFactor": .05, "roughnessFactor": .7},
        })

    model["buffers"] = [{"byteLength": len(data)}]
    markup = json.dumps(model, separators=(",", ":")).encode()
    markup += b" " * (-len(markup) % 4)
    header = struct.pack("<4sII", b"glTF", 2, 28 + len(markup) + len(data))
    (ASSETS / "mask-model").mkdir(exist_ok=True)
    (ASSETS / "mask-model" / "mask.glb").write_bytes(
        header + struct.pack("<I4s", len(markup), b"JSON") + markup +
        struct.pack("<I4s", len(data), b"BIN\0") + data,
    )


def mask_art():
    width, height = 840, 530
    image = Image.new("RGBA", (width, height))
    shadow = Image.new("RGBA", image.size)
    ImageDraw.Draw(shadow).ellipse((185, 338, 667, 411), fill=(40, 58, 92, 46))
    image.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(25)))
    draw = ImageDraw.Draw(image)
    polys = []

    for _, color, (vertices, indices) in PARTS:
        rgb = [int(color[index:index + 2], 16) for index in (1, 3, 5)]
        points = [(x * .88 - z * .48, x * .13 + y * .95 + z * .20, x * .48 - y * .20 + z * .88) for x, y, z in vertices]
        for start in range(0, len(indices), 3):
            a, b, c = (points[index] for index in indices[start:start + 3])
            ux, uy, uz = (right - left for left, right in zip(a, b))
            vx, vy, vz = (right - left for left, right in zip(a, c))
            nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
            norm = math.hypot(nx, ny, nz) or 1
            illumination = .64 + .51 * abs((-.28 * nx + .42 * ny + .62 * nz) / norm)
            ink = tuple(min(255, round(channel * illumination + 12)) for channel in rgb)
            coords = [(width * .51 + x * 2750, height * .48 - y * 2750) for x, y, z in (a, b, c)]
            polys.append(((a[2] + b[2] + c[2]) / 3, coords, ink))
    for _, coords, ink in sorted(polys):
        draw.polygon(coords, fill=ink)
    image.save(ASSETS / "mask-cad-preview.webp", quality=94)
    image.save(ASSETS / "mask-model" / "mask-poster.webp", quality=91)


def team_art():
    palette = [
        ("#bec6ee", "#4c5896"), ("#aed6d4", "#347875"), ("#efc5b1", "#a95443"),
    ]
    for index, (background, foreground) in enumerate(palette, start=1):
        image = Image.new("RGB", (192, 192), background)
        draw = ImageDraw.Draw(image)
        draw.ellipse((24, 24, 168, 168), outline=foreground, width=2)
        draw.ellipse((69, 56, 123, 110), fill=foreground)
        draw.rounded_rectangle((44, 118, 148, 176), radius=29, fill=foreground)
        image.save(ASSETS / f"avatar-{index}.webp", quality=92)

    colors = ([220, 228, 248], [237, 207, 218])
    image = Image.new("RGB", (720, 420))
    draw = ImageDraw.Draw(image)
    for y in range(image.height):
        amount = y / image.height
        color = tuple(round(first + (last - first) * amount) for first, last in zip(*colors))
        draw.line((0, y, image.width, y), fill=color)
    for x in range(22, 720, 24):
        for y in range(18, 420, 24):
            draw.ellipse((x, y, x + 2, y + 2), fill="#faf3f8")
    for index, (background, foreground) in enumerate(palette):
        center = 210 + index * 150
        middle = 183 if index == 1 else 216
        draw.rounded_rectangle((center - 61, middle - 90, center + 61, middle + 90), radius=39, fill=background)
        draw.ellipse((center - 24, middle - 49, center + 24, middle - 1), fill=foreground)
        draw.rounded_rectangle((center - 39, middle + 9, center + 39, middle + 57), radius=24, fill=foreground)
    image.save(ASSETS / "studio.webp", quality=91)


if __name__ == "__main__":
    write_model()
    mask_art()
    team_art()
