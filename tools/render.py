"""Renders the top-down game images from the 3D models.

blender -b --factory-startup -P tools/render.py -- "<models folder>" "<output folder>"
"""
import math
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

MODELS, OUT = sys.argv[-2:]


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples = 96
    s.cycles.use_denoising = True
    s.render.film_transparent = True
    s.view_settings.view_transform = "Standard"
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    return s


def load(name):
    bpy.ops.import_scene.gltf(filepath=f"{MODELS}/{name}.glb")


def ambient(s, strength):
    bg = s.world.node_tree.nodes.get("Background") or s.world.node_tree.nodes.new("ShaderNodeBackground")
    bg.inputs[0].default_value = (1, 1, 1, 1)
    bg.inputs[1].default_value = strength


def area(loc, size, power):
    d = bpy.data.lights.new("a", "AREA")
    d.size, d.energy = size, power
    o = bpy.data.objects.new("a", d)
    o.location = loc
    o.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(o)


def camera(s, width, res, roll=0.0, z=60):
    d = bpy.data.cameras.new("c")
    d.type, d.ortho_scale, d.clip_end = "ORTHO", width, 200
    o = bpy.data.objects.new("c", d)
    o.location, o.rotation_euler = (0, 0, z), (0, 0, roll)
    bpy.context.collection.objects.link(o)
    s.camera = o
    s.render.resolution_x, s.render.resolution_y = res


def render(s, name, fmt="WEBP", quality=86):
    i = s.render.image_settings
    i.file_format, i.color_mode, i.quality = fmt, "RGBA", quality
    s.render.filepath = f"{OUT}/{name}"
    bpy.ops.render.render(write_still=True)


def table():
    s = reset()
    load("Table")
    for m in bpy.data.materials:
        bsdf = m.node_tree and m.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Specular IOR Level"].default_value = 0.0 if m.name in ("Cloth", "TableBed") else 0.12
    ambient(s, 0.4)
    area((-12, 8, 60), 30, 24000)
    camera(s, 50, (2000, 1120), math.radians(90))
    render(s, "table.webp")


def cue():
    s = reset()
    load("CueStick")
    ambient(s, 0.7)
    area((-8, 0, 30), 10, 3500)
    camera(s, 26, (1300, 30), math.radians(90))
    render(s, "cue.webp", quality=92)


def icon():
    s = reset()
    load("Ball8")
    for o in bpy.data.objects:
        if o.type == "MESH":
            o.rotation_mode = "XYZ"
            o.rotation_euler = (math.radians(-90), 0, 0)
    ambient(s, 0.5)
    area((-4, 5, 8), 4, 900)
    camera(s, 1.06, (512, 512), z=20)
    render(s, "icon.png", "PNG")


def ball_atlas(size=128, ss=4):
    """Octahedral map per ball, so the game can sample it without trigonometry."""
    atlas = np.zeros((size * 4, size * 4, 4), np.float32)
    for n in range(16):
        reset()
        load("CueBall" if n == 0 else f"Ball{n}")
        me = next(o for o in bpy.data.objects if o.type == "MESH").data
        me.calc_loop_triangles()
        uv = me.uv_layers.active.data
        tris = [t.vertices[:] for t in me.loop_triangles]
        tuv = [[uv[l].uv.copy() for l in t.loops] for t in me.loop_triangles]
        verts = [v.co.copy() for v in me.vertices]
        tree = BVHTree.FromPolygons(verts, tris)
        img = next(i for i in bpy.data.images if i.size[0] > 1)
        w, h = img.size
        px = np.empty(w * h * 4, np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(h, w, 4)
        hi = size * ss
        tile = np.ones((hi, hi, 4), np.float32)
        for j in range(hi):
            for i in range(hi):
                x, y = (i + .5) / hi * 2 - 1, (j + .5) / hi * 2 - 1
                z = 1 - abs(x) - abs(y)
                if z < 0:
                    x, y = math.copysign(1 - abs(y), x), math.copysign(1 - abs(x), y)
                # (x, y, z) is in glTF axes; Blender imports them as (x, -z, y)
                d = Vector((x, -z, y)).normalized()
                hit, _, t, _ = tree.ray_cast(d * 2, -d)
                if hit is None:
                    hit, _, t, _ = tree.find_nearest(d * .5)
                a, b, c = (verts[k] for k in tris[t])
                v0, v1, v2 = b - a, c - a, hit - a
                d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
                den = d00 * d11 - d01 * d01
                p = (d11 * d20 - d01 * d21) / den
                q = (d00 * d21 - d01 * d20) / den
                st = tuv[t][0] * (1 - p - q) + tuv[t][1] * p + tuv[t][2] * q
                tile[j, i] = px[min(h - 1, max(0, int(st.y * h))), min(w - 1, max(0, int(st.x * w)))]
        tile = tile.reshape(size, ss, size, ss, 4).mean((1, 3))
        r, c = divmod(n, 4)
        atlas[r * size:(r + 1) * size, c * size:(c + 1) * size] = tile
        print("ball", n, flush=True)
    s = reset()
    out = bpy.data.images.new("balls", size * 4, size * 4, alpha=True)
    atlas[..., 3] = 1
    out.pixels.foreach_set(atlas[::-1].ravel())
    out.filepath_raw, out.file_format = f"{OUT}/balls.png", "PNG"
    out.save()


for job in (table, cue, icon, ball_atlas):
    job()
