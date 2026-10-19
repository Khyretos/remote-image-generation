# STU-PE2 Blender check, step 2 (Blender 4.x, background): import the BVH and the .glb, compare every bone's head
# with expect.json at every frame, then render the .glb mannequin from the side as an 8-frame sprite strip.
# usage: blender -b --factory-startup -P test/blender/check_anim.py -- <dir with clip.bvh, clip.glb, expect.json>
import json
import math
import os
import sys

import bpy

d = sys.argv[sys.argv.index("--") + 1]
exp = json.load(open(os.path.join(d, "expect.json")))
fps = exp["fps"]
worst = {}


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = fps


def compare(kind, arm, frame_of):
    scene = bpy.context.scene
    bad = 0
    top = 0.0
    for f in exp["frames"]:
        scene.frame_set(frame_of(f))
        for name, want in f["joints"].items():
            pb = arm.pose.bones.get(name)
            if pb is None:
                raise SystemExit(f"{kind}: no bone {name}")
            got = arm.matrix_world @ pb.head
            err = math.dist(got, want)
            top = max(top, err)
            if err > 2e-3:
                bad += 1
    worst[kind] = top
    print(f"{kind}: {len(exp['frames'])} frames x {len(exp['frames'][0]['joints'])} bones, worst {top * 1000:.2f} mm, {bad} off by more than 2 mm")
    return bad


clear()
bpy.ops.import_anim.bvh(filepath=os.path.join(d, "clip.bvh"), global_scale=1.0, use_fps_scale=False, update_scene_fps=False, update_scene_duration=True)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
bad = compare("bvh", arm, lambda f: f["frame"] + 1)  # the BVH importer starts at frame 1

clear()
bpy.ops.import_scene.gltf(filepath=os.path.join(d, "clip.glb"))
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
bad += compare("glb", arm, lambda f: round(f["t"] * fps))

# side view, orthographic, workbench: 8 frames of one cycle side by side
scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
scene.render.resolution_x, scene.render.resolution_y = 192, 288
scene.render.film_transparent = False
scene.world = bpy.data.worlds.new("w")
scene.world.color = (0.05, 0.04, 0.08)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.type = "ORTHO"
cam.data.ortho_scale = 2.2
cam.location = (3.0, 0.0, 0.95)
cam.rotation_euler = (math.radians(90), 0, math.radians(90))
scene.collection.objects.link(cam)
scene.camera = cam
n = len(exp["frames"])
picks = [round(i * n / 8) for i in range(8)]
w, h = scene.render.resolution_x, scene.render.resolution_y
strip = [0.0] * (w * 8 * h * 4)
for k, fi in enumerate(picks):
    scene.frame_set(round(exp["frames"][fi]["t"] * fps))
    scene.render.filepath = os.path.join(d, f"frame-{k}.png")
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(scene.render.filepath)
    px = list(img.pixels)
    for y in range(h):
        row = px[y * w * 4 : (y + 1) * w * 4]
        start = (y * w * 8 + k * w) * 4
        strip[start : start + w * 4] = row
out = bpy.data.images.new("strip", w * 8, h)
out.pixels = strip
out.filepath_raw = os.path.join(d, "blender-strip.png")
out.file_format = "PNG"
out.save()
print(f"strip: {out.filepath_raw} ({w * 8}x{h})")
print("BLENDER CHECK", "ok" if bad == 0 else "FAILED", json.dumps(worst))
sys.exit(0 if bad == 0 else 1)
