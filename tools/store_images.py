"""Renders the Android icon and the Google Play pictures from the 3D models.

blender -b --factory-startup -P tools/store_images.py -- "<models folder>" "<project folder>"
"""
import math
import sys

import bpy
from mathutils import Vector

MODELS, ROOT = sys.argv[-2:]
FELT = (0.004, 0.147, 0.045, 1)  # #0E6B3C


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples = 128
    s.cycles.use_denoising = True
    s.view_settings.view_transform = "Standard"
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    bg = s.world.node_tree.nodes.get("Background") or s.world.node_tree.nodes.new("ShaderNodeBackground")
    bg.inputs[0].default_value, bg.inputs[1].default_value = (1, 1, 1, 1), 0.5
    return s


def ball(name, at=(0, 0), turn=(-90, 0, 0), radius=0.5):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f"{MODELS}/{name}.glb")
    for o in set(bpy.data.objects) - before:
        if o.type == "MESH":
            o.rotation_mode = "XYZ"
            o.rotation_euler = [math.radians(a) for a in turn]
            o.location = (*at, radius)


def area(loc, size, power):
    d = bpy.data.lights.new("a", "AREA")
    d.size, d.energy = size, power
    o = bpy.data.objects.new("a", d)
    o.location = loc
    o.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(o)


def felt():
    bpy.ops.mesh.primitive_plane_add(size=200)
    m = bpy.data.materials.new("felt")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value, b.inputs["Roughness"].default_value = FELT, 1
    b.inputs["Specular IOR Level"].default_value = 0
    o = bpy.context.object
    o.data.materials.append(m)
    o.visible_glossy = o.visible_diffuse = False  # no green reflection on the balls


def shoot(s, name, size, width, mode):
    d = bpy.data.cameras.new("c")
    d.type, d.ortho_scale = "ORTHO", width
    o = bpy.data.objects.new("c", d)
    o.location = (0, 0, 20)
    bpy.context.collection.objects.link(o)
    s.camera = o
    s.render.resolution_x, s.render.resolution_y = size
    s.render.film_transparent = mode == "RGBA"
    i = s.render.image_settings
    i.file_format, i.color_mode = "PNG", mode
    s.render.filepath = f"{ROOT}/{name}"
    bpy.ops.render.render(write_still=True)


# The launcher icon: only the ball; Android adds the green background and cuts the shape.
s = reset()
ball("Ball8")
area((-4, 5, 8), 4, 900)
shoot(s, "android/src/main/res/drawable-nodpi/ball.png", (432, 432), 1 / 0.56, "RGBA")

# The Google Play icon.
s = reset()
felt()
ball("Ball8")
area((-4, 5, 8), 4, 900)
shoot(s, "android/store/icon-512.png", (512, 512), 1.35, "RGBA")

# The Google Play banner: a racked set and the cue ball.
s = reset()
felt()
order = [1, 9, 2, 10, 8, 3, 11, 7, 14, 4, 5, 13, 15, 6, 12]
n = 0
for row in range(5):
    for k in range(row + 1):
        ball(f"Ball{order[n]}", (0.9 + row * 0.87, k * 1.005 - row * 0.5025), (-90 + n * 37 % 30 - 15, n * 53 % 15, 0))
        n += 1
ball("CueBall", (-3.4, 0))
area((-6, 7, 12), 6, 2600)
shoot(s, "android/store/feature-1024x500.png", (1024, 500), 11.5, "RGB")
