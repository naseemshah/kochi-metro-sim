# SPDX-License-Identifier: GPL-3.0-or-later
"""Render Blender-built suitcase travelers without touching the runtime people assets.

    Blender -b -t 4 --python render_luggage_preview.py -- <figure_dir> <preview_dir>
"""
import os
import sys

import bpy
import numpy as np
from mathutils import Vector


def material(name, colour, roughness=0.8, metallic=0.0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*colour, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*colour, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return mat


def box(name, location, size, mat, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        modifier = obj.modifiers.new("Soft edges", "BEVEL")
        modifier.width = bevel
        modifier.segments = 3
        obj.modifiers.new("Weighted corner normals", "WEIGHTED_NORMAL")
    obj.data.materials.append(mat)
    return obj


def image_from_array(name, pixels):
    h, w, _ = pixels.shape
    image = bpy.data.images.new(name, width=w, height=h, alpha=False, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    rgba = np.concatenate([pixels.astype(np.float32), np.ones((h, w, 1), dtype=np.float32)], axis=2)
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    return image


def person_material(name, data):
    diffuse = data["diff"].astype(np.float32)
    ao = np.clip(data["ao"].astype(np.float32), 0, 1)
    diffuse *= 0.30 + 0.70 * ao[..., None] ** 1.15
    colour_image = image_from_array(f"{name} baked colour", diffuse)
    normal_image = image_from_array(f"{name} baked normal", data["norm"].astype(np.float32))

    mat = bpy.data.materials.new(f"{name} baked material")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = 0.82

    colour = nodes.new("ShaderNodeTexImage")
    colour.image = colour_image
    colour.interpolation = "Linear"
    links.new(colour.outputs["Color"], shader.inputs["Base Color"])

    normal = nodes.new("ShaderNodeTexImage")
    normal.image = normal_image
    normal.interpolation = "Linear"
    normal_map = nodes.new("ShaderNodeNormalMap")
    normal_map.inputs["Strength"].default_value = 0.55
    links.new(normal.outputs["Color"], normal_map.inputs["Color"])
    links.new(normal_map.outputs["Normal"], shader.inputs["Normal"])
    return mat


def add_person(directory, name, x, yaw):
    data = np.load(os.path.join(directory, f"{name}.npz"))
    vertices = data["v0"]
    positions = np.stack([vertices[:, 0], -vertices[:, 2], vertices[:, 1]], axis=1)
    faces = data["t0"].reshape(-1, 3).tolist()
    mesh = bpy.data.meshes.new(f"{name} mesh")
    mesh.from_pydata(positions.tolist(), [], faces)
    mesh.update()
    for polygon in mesh.polygons:
        polygon.use_smooth = True

    uv = mesh.uv_layers.new(name="UVMap")
    uv_values = vertices[:, 6:8]
    for loop in mesh.loops:
        uv.data[loop.index].uv = uv_values[loop.vertex_index]

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location.x = x
    obj.rotation_euler.z = yaw
    obj.data.materials.append(person_material(name, data))
    data.close()
    return obj


def make_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1500
    scene.render.resolution_y = 1000
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "AgX"
    camera_data = bpy.data.cameras.new("People preview camera")
    camera = bpy.data.objects.new("People preview camera", camera_data)
    bpy.context.collection.objects.link(camera)
    scene.camera = camera
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 4.7
    camera.location = (0, -7.0, 1.72)
    target = Vector((0, 0.35, 0.95))
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = 50
    camera.data.dof.use_dof = False

    world = bpy.data.worlds.new("Soft airport daylight")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.42, 0.52, 0.58, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.45
    scene.world = world

    concrete = material("Platform concrete", (0.39, 0.43, 0.42))
    glass = material("Smoky blue station glass", (0.10, 0.23, 0.29), 0.28, 0.18)
    frame = material("Station frame", (0.75, 0.79, 0.76), 0.38, 0.45)
    canopy = material("Canopy", (0.84, 0.86, 0.82), 0.42, 0.2)
    yellow = material("Tactile warning strip", (0.88, 0.61, 0.10), 0.72)
    sign = material("Station sign", (0.035, 0.13, 0.18), 0.48)
    lettering = material("Sign lettering", (0.86, 0.94, 0.90), 0.5)

    box("Platform", (0, 0, -0.07), (12, 9, 0.14), concrete)
    box("Tactile edge", (0, -1.42, 0.012), (12, 0.22, 0.025), yellow)
    box("Glass wall", (0, 2.75, 1.52), (11, 0.10, 3.04), glass)
    box("Canopy", (0, 1.28, 3.18), (11.4, 3.4, 0.18), canopy, 0.035)
    for x in [-5.2, -3.2, -1.2, 0.8, 2.8, 4.8]:
        box("Glass mullion", (x, 2.65, 1.55), (0.075, 0.18, 3.05), frame)
    for x in [-5.0, 5.0]:
        box("Canopy column", (x, 1.9, 1.52), (0.12, 0.12, 3.04), frame)
    box("Station sign back", (0, 2.57, 2.55), (3.15, 0.12, 0.48), sign, 0.035)

    text = bpy.data.curves.new("Airport station sign text", "FONT")
    text.body = "AIRPORT STATION"
    text.align_x = "CENTER"
    text.align_y = "CENTER"
    text.size = 0.27
    text.extrude = 0.001
    label = bpy.data.objects.new("Airport station sign", text)
    bpy.context.collection.objects.link(label)
    label.location = (0, 2.49, 2.55)
    label.rotation_euler.x = np.pi / 2
    label.data.materials.append(lettering)

    for location, power, size in [
        ((-3.5, -3.0, 5.5), 750, 4.0),
        ((3.8, -1.4, 4.1), 520, 3.0),
        ((0.0, 3.0, 4.8), 900, 3.0),
    ]:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.data.energy = power
        light.data.shape = "DISK"
        light.data.size = size
        light.rotation_euler = (Vector((0, 0, 0.9)) - light.location).to_track_quat("-Z", "Y").to_euler()

    return scene


def main():
    args = sys.argv[sys.argv.index("--") + 1 :]
    figure_dir, preview_dir = args
    os.makedirs(preview_dir, exist_ok=True)
    scene = make_scene()
    add_person(figure_dir, "man_suitcase", -0.72, 0.035)
    add_person(figure_dir, "woman_suitcase", 0.72, -0.035)
    scene.camera.data.ortho_scale = 4.7
    scene.render.filepath = os.path.join(preview_dir, "airport-luggage-blender-wide.png")
    bpy.ops.render.render(write_still=True)
    scene.camera.data.ortho_scale = 3.35
    scene.render.filepath = os.path.join(preview_dir, "airport-luggage-blender-close.png")
    bpy.ops.render.render(write_still=True)


main()
