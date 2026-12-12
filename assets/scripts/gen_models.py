#!/usr/bin/env python3
"""Generate the low-poly .forma sources for 皇室战争 3D.

Every character is built from named parts so the runtime can rebuild a simple
procedural rig (torso / head / arms / legs / wings).  All coordinates are metres,
Z-up in Sculta; the glTF exporter converts to Y-up for three.js.

Run:  python assets/scripts/gen_models.py
Then: python assets/scripts/build_models.py
"""

from __future__ import annotations

import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "assets" / "models" / "src"
SRC.mkdir(parents=True, exist_ok=True)


# --------------------------------------------------------------------------
# colours (sRGB)
# --------------------------------------------------------------------------
C = {
    "skin": (0.86, 0.64, 0.44),
    "skin_pale": (0.90, 0.76, 0.60),
    "skin_green": (0.42, 0.66, 0.30),
    "bone": (0.88, 0.86, 0.76),
    "steel": (0.55, 0.60, 0.68),
    "steel_dark": (0.30, 0.34, 0.40),
    "iron": (0.24, 0.27, 0.32),
    "blue": (0.16, 0.38, 0.72),
    "blue_dark": (0.10, 0.23, 0.46),
    "red": (0.72, 0.16, 0.16),
    "red_dark": (0.42, 0.08, 0.08),
    "gold": (0.88, 0.67, 0.24),
    "gold_dark": (0.58, 0.42, 0.12),
    "leather": (0.42, 0.28, 0.16),
    "leather_dark": (0.25, 0.16, 0.09),
    "wood": (0.44, 0.30, 0.16),
    "wood_dark": (0.27, 0.18, 0.10),
    "green": (0.22, 0.48, 0.20),
    "green_dark": (0.12, 0.30, 0.14),
    "purple": (0.38, 0.20, 0.56),
    "purple_dark": (0.22, 0.10, 0.34),
    "orange": (0.90, 0.42, 0.12),
    "orange_dark": (0.62, 0.24, 0.06),
    "white": (0.92, 0.92, 0.88),
    "black": (0.06, 0.06, 0.08),
    "stone": (0.48, 0.50, 0.52),
    "stone_dark": (0.30, 0.32, 0.35),
    "stone_light": (0.62, 0.64, 0.66),
    "sandstone": (0.60, 0.54, 0.43),
    "sandstone_light": (0.73, 0.66, 0.53),
    "sandstone_dark": (0.41, 0.37, 0.30),
    "teal": (0.16, 0.52, 0.58),
    "pink": (0.86, 0.38, 0.56),
}


def mat(name: str, color, roughness=0.8, metallic=0.0, emissive=None, emissive_strength=0.0) -> str:
    r, g, b = color
    extra = ""
    if emissive is not None:
        er, eg, eb = emissive
        extra = f", emissive=({er:.3f}, {eg:.3f}, {eb:.3f}), emissive_strength={emissive_strength:.2f}"
    return f'mat("{name}", color=({r:.3f}, {g:.3f}, {b:.3f}), roughness={roughness:.2f}, metallic={metallic:.2f}{extra})'


def box(name: str, sx, sy, sz, x=0.0, y=0.0, z0=0.0, material="cloth", color=None, bevel=0.0, rot=None):
    color = color or C["steel"]
    s = f"{name} = box({sx:.3f}, {sy:.3f}, {sz:.3f})"
    if bevel > 0:
        s += f" | bevel(all, {bevel:.3f})"
    if rot:
        s += f" | rot({rot[0]:.1f}, {rot[1]:.1f}, {rot[2]:.1f})"
    s += f" | move({x:.3f}, {y:.3f}, {z0 + sz / 2:.3f})"
    s += " | " + mat(material, color)
    return s


def cyl(name: str, r, h, x=0.0, y=0.0, z0=0.0, material="wood", color=None, axis="z", segs=10, rot=None):
    color = color or C["wood"]
    s = f"{name} = cyl({r:.3f}, {h:.3f}, segs={segs}, axis={axis})"
    if rot:
        s += f" | rot({rot[0]:.1f}, {rot[1]:.1f}, {rot[2]:.1f})"
    s += f" | move({x:.3f}, {y:.3f}, {z0 + h / 2:.3f})"
    s += " | " + mat(material, color, roughness=0.75)
    return s


def cone(name: str, r0, r1, h, x=0.0, y=0.0, z0=0.0, material="cloth", color=None, segs=8, emissive=None):
    color = color or C["red"]
    s = f"{name} = cone({r0:.3f}, {r1:.3f}, {h:.3f}, segs={segs})"
    s += f" | move({x:.3f}, {y:.3f}, {z0 + h / 2:.3f})"
    if emissive is not None:
        s += " | " + mat(material, color, emissive=emissive, emissive_strength=2.2)
    else:
        s += " | " + mat(material, color)
    return s


def sphere(name: str, r, x=0.0, y=0.0, z=0.0, material="skin", color=None, emissive=None):
    color = color or C["skin"]
    s = f"{name} = sphere({r:.3f})"
    s += f" | move({x:.3f}, {y:.3f}, {z:.3f})"
    s += " | " + mat(material, color, roughness=0.7, emissive=emissive, emissive_strength=1.6 if emissive else 0.0)
    return s


def tube(name: str, points, r=0.02, material="wood", color=None):
    color = color or C["wood"]
    pts = ", ".join(f"({p[0]:.3f}, {p[1]:.3f}, {p[2]:.3f})" for p in points)
    s = f"{name} = tube([{pts}], r={r:.3f})"
    s += " | " + mat(material, color, roughness=0.6)
    return s


def eye(name: str, x, y, z, size=0.035, color=None):
    return [box(name, size, 0.02, size, x, y, z, "eye", color or C["black"], bevel=0.0)]


def write(name: str, lines: list[str]):
    text = "units(\"m\")\n" + "\n".join(lines) + "\n"
    (SRC / f"{name}.forma").write_text(text, encoding="utf-8")


# --------------------------------------------------------------------------
# shared shapes
# --------------------------------------------------------------------------
def humanoid(
    *,
    torso_w=0.36, torso_d=0.24, torso_h=0.36, torso_z=0.40,
    head_w=0.24, head_d=0.22, head_h=0.24, head_z=0.78,
    arm_w=0.09, arm_d=0.09, arm_h=0.32, arm_x=0.225, arm_z=0.72,
    leg_w=0.11, leg_d=0.12, leg_h=0.40, leg_x=0.09, leg_z=0.0,
    torso_mat="cloth", torso_color=None,
    head_mat="head", head_color=None,
    arm_mat="limb", arm_color=None,
    leg_mat="pants", leg_color=None,
    prefix="",
):
    """Standard blocky body. Returns (lines, attach points)."""
    p = lambda n: f"{prefix}{n}"
    lines = [
        box(p("torso"), torso_w, torso_d, torso_h, 0, 0, torso_z, torso_mat, torso_color, bevel=0.025),
        box(p("head"), head_w, head_d, head_h, 0, 0, head_z, head_mat, head_color, bevel=0.025),
        box(p("arm_l"), arm_w, arm_d, arm_h, -arm_x, 0, arm_z - arm_h, arm_mat, arm_color),
        box(p("arm_r"), arm_w, arm_d, arm_h, arm_x, 0, arm_z - arm_h, arm_mat, arm_color),
        box(p("leg_l"), leg_w, leg_d, leg_h, -leg_x, 0, leg_z, leg_mat, leg_color),
        box(p("leg_r"), leg_w, leg_d, leg_h, leg_x, 0, leg_z, leg_mat, leg_color),
    ]
    return lines


def sword(name="weapon", x=0.30, y=0.02, z=0.55, blade=0.52, color=None):
    """Sword held in the right hand, pointing up."""
    c = color or C["steel"]
    return [
        box(f"{name}_grip", 0.05, 0.05, 0.14, x, y, z - 0.06, "leather", C["leather_dark"]),
        box(f"{name}_guard", 0.20, 0.06, 0.05, x, y, z + 0.09, "metal", C["gold"], bevel=0.012),
        box(f"{name}_blade", 0.055, 0.035, blade, x, y, z + 0.14, "metal", c, bevel=0.008),
        cone(f"{name}_tip", 0.026, 0.0, 0.10, x, y, z + 0.14 + blade, "metal", c, segs=4),
    ]


def axe(name="weapon", x=0.30, y=0.02, z=0.48, color=None):
    c = color or C["steel"]
    return [
        cyl(f"{name}_haft", 0.028, 0.55, x, y, z - 0.1, "wood", C["wood"]),
        box(f"{name}_blade", 0.20, 0.05, 0.20, x + 0.10, y, z + 0.25, "metal", c, bevel=0.02),
        box(f"{name}_blade2", 0.05, 0.05, 0.16, x + 0.20, y, z + 0.27, "metal", c, bevel=0.015),
    ]


def shield(name="shield", x=-0.30, y=0.03, z=0.42, color=None):
    c = color or C["blue"]
    return [
        box(f"{name}", 0.30, 0.06, 0.36, x, y, z, "armor", c, bevel=0.03),
        box(f"{name}_boss", 0.10, 0.07, 0.10, x, y + 0.03, z + 0.13, "metal", C["gold"], bevel=0.02),
    ]


# --------------------------------------------------------------------------
# troops
# --------------------------------------------------------------------------
def knight():
    L = humanoid(
        torso_color=C["steel"], head_color=C["skin"], leg_color=C["steel_dark"], arm_color=C["steel"],
        head_z=0.78, head_h=0.23,
    )
    L += [
        box("helmet", 0.27, 0.25, 0.16, 0, 0, 0.88, "metal", C["steel"], bevel=0.025),
        box("visor", 0.24, 0.06, 0.10, 0, 0.13, 0.82, "metal", C["steel_dark"]),
        cone("plume", 0.07, 0.02, 0.20, 0, -0.02, 1.02, "cloth", C["blue"]),
        box("pauldron_l", 0.13, 0.20, 0.09, -0.23, 0, 0.66, "metal", C["steel"], bevel=0.02),
        box("pauldron_r", 0.13, 0.20, 0.09, 0.23, 0, 0.66, "metal", C["steel"], bevel=0.02),
        box("belt", 0.37, 0.25, 0.06, 0, 0, 0.38, "leather", C["leather_dark"]),
        box("team_tabard", 0.22, 0.02, 0.26, 0, 0.135, 0.42, "team", C["blue"]),
        box("cape", 0.34, 0.03, 0.40, 0, -0.145, 0.36, "team", C["blue"], bevel=0.02, rot=(6, 0, 0)),
        box("chest_plate", 0.32, 0.04, 0.20, 0, 0.125, 0.50, "metal", C["steel"], bevel=0.02),
        box("tabard_cross_v", 0.035, 0.025, 0.18, 0, 0.148, 0.46, "metal", C["gold"]),
        box("tabard_cross_h", 0.15, 0.025, 0.035, 0, 0.148, 0.52, "metal", C["gold"]),
        box("glove_l", 0.10, 0.10, 0.08, -0.225, 0, 0.42, "leather", C["leather_dark"]),
        box("glove_r", 0.10, 0.10, 0.08, 0.225, 0, 0.42, "leather", C["leather_dark"]),
    ]
    L += eye("eye_l", -0.055, 0.125, 0.87, 0.035) + eye("eye_r", 0.055, 0.125, 0.87, 0.035)
    L += sword(z=0.50)
    L += shield()
    L += [
        box("shield_cross_v", 0.035, 0.025, 0.26, -0.30, 0.07, 0.39, "metal", C["gold"]),
        box("shield_cross_h", 0.20, 0.025, 0.035, -0.30, 0.07, 0.54, "metal", C["gold"]),
    ]
    write("unit_knight", L)


def archer():
    L = humanoid(
        torso_w=0.30, torso_h=0.34, torso_color=C["green"], head_color=C["skin_pale"],
        arm_color=C["green_dark"], leg_color=C["leather"], leg_h=0.38,
    )
    L += [
        cone("hood", 0.20, 0.06, 0.26, 0, -0.01, 0.94, "cloth", C["green_dark"], segs=8),
        box("hood_brim", 0.28, 0.26, 0.06, 0, 0, 0.965, "cloth", C["green_dark"], bevel=0.02),
        box("hair", 0.18, 0.10, 0.16, 0, -0.08, 0.80, "hair", C["gold_dark"]),
        box("quiver", 0.08, 0.10, 0.30, 0.12, -0.17, 0.42, "leather", C["leather"], rot=(12, 0, 0)),
        box("team_sash", 0.32, 0.02, 0.06, 0, 0.135, 0.55, "team", C["blue"]),
        box("chest_strap", 0.05, 0.03, 0.28, 0.06, 0.13, 0.46, "leather", C["leather_dark"], rot=(0, 0, 18)),
        box("boot_l", 0.12, 0.14, 0.08, -0.09, 0.01, 0, "leather", C["leather_dark"]),
        box("boot_r", 0.12, 0.14, 0.08, 0.09, 0.01, 0, "leather", C["leather_dark"]),
        box("glove_l", 0.08, 0.08, 0.07, -0.20, 0, 0.44, "leather", C["leather_dark"]),
        box("glove_r", 0.08, 0.08, 0.07, 0.30, 0.06, 0.50, "leather", C["leather_dark"]),
    ]
    L += eye("eye_l", -0.05, 0.115, 0.86, 0.03) + eye("eye_r", 0.05, 0.115, 0.86, 0.03)
    # bow in the right hand (YZ plane)
    L += [
        tube("weapon_bow", [(0.31, 0.10, 0.32), (0.33, 0.20, 0.48), (0.31, 0.12, 0.68)], r=0.018, material="wood", color=C["wood"]),
        box("weapon_string", 0.012, 0.012, 0.34, 0.31, 0.07, 0.33, "cloth", C["white"]),
        box("weapon_arrow", 0.016, 0.35, 0.016, 0.31, 0.10, 0.48, "wood", C["wood"]),
        cone("weapon_arrowhead", 0.03, 0.0, 0.08, 0.31, 0.28, 0.46, "metal", C["steel"], segs=4),
    ]
    write("unit_archer", L)


def skeleton():
    L = humanoid(
        torso_w=0.28, torso_d=0.16, torso_h=0.32, torso_color=C["bone"],
        head_color=C["bone"], arm_color=C["bone"], leg_color=C["bone"], leg_w=0.08,
        arm_w=0.06, arm_h=0.30,
    )
    L += [
        box("rib_1", 0.30, 0.18, 0.035, 0, 0, 0.50, "bone", C["bone"]),
        box("rib_2", 0.32, 0.18, 0.035, 0, 0, 0.57, "bone", C["bone"]),
        box("rib_3", 0.30, 0.18, 0.035, 0, 0, 0.64, "bone", C["bone"]),
        box("jaw", 0.18, 0.16, 0.06, 0, 0.02, 0.78, "bone", C["bone"]),
        box("team_rag", 0.24, 0.02, 0.14, 0, 0.09, 0.44, "team", C["blue"]),
    ]
    L += eye("eye_l", -0.06, 0.09, 0.88, 0.055, C["black"]) + eye("eye_r", 0.06, 0.09, 0.88, 0.055, C["black"])
    L += sword(z=0.44, blade=0.42)
    write("unit_skeleton", L)


def goblin():
    L = humanoid(
        torso_w=0.30, torso_d=0.22, torso_h=0.28, torso_z=0.32,
        head_w=0.28, head_d=0.26, head_h=0.26, head_z=0.60,
        arm_w=0.075, arm_h=0.26, arm_x=0.19, arm_z=0.58,
        leg_w=0.10, leg_h=0.32, leg_x=0.08,
        torso_color=C["green"], head_color=C["skin_green"], arm_color=C["skin_green"], leg_color=C["leather"],
    )
    L += [
        box("ear_l", 0.24, 0.06, 0.11, -0.27, 0, 0.80, "skin", C["skin_green"], rot=(0, 0, 20)),
        box("ear_r", 0.24, 0.06, 0.11, 0.27, 0, 0.80, "skin", C["skin_green"], rot=(0, 0, -20)),
        box("loincloth", 0.32, 0.24, 0.12, 0, 0, 0.28, "leather", C["leather_dark"]),
        box("team_wrap", 0.31, 0.02, 0.05, 0, 0.12, 0.44, "team", C["blue"]),
        box("nose", 0.05, 0.06, 0.05, 0, 0.14, 0.70, "skin", C["skin_green"]),
    ]
    L += eye("eye_l", -0.055, 0.135, 0.72, 0.045, C["white"]) + eye("eye_r", 0.055, 0.135, 0.72, 0.045, C["white"])
    L += sword("weapon", x=0.24, z=0.40, blade=0.30)
    write("unit_goblin", L)


def barbarian():
    L = humanoid(
        torso_w=0.40, torso_h=0.38, torso_color=C["skin"], head_color=C["skin"],
        arm_w=0.12, arm_h=0.34, arm_x=0.26, leg_color=C["leather"],
    )
    L += [
        box("kilt", 0.38, 0.26, 0.16, 0, 0, 0.30, "leather", C["leather"]),
        box("belt", 0.41, 0.27, 0.06, 0, 0, 0.42, "leather", C["leather_dark"]),
        box("beard", 0.20, 0.10, 0.18, 0, 0.10, 0.72, "hair", C["gold_dark"]),
        box("hair", 0.24, 0.22, 0.08, 0, 0, 0.99, "hair", C["gold"]),
        box("team_stripe", 0.34, 0.02, 0.05, 0, 0.14, 0.49, "team", C["blue"]),
    ]
    L += eye("eye_l", -0.055, 0.115, 0.88, 0.03) + eye("eye_r", 0.055, 0.115, 0.88, 0.03)
    L += axe(z=0.46, color=C["steel"])
    write("unit_barbarian", L)


def giant():
    L = humanoid(
        torso_w=0.62, torso_d=0.40, torso_h=0.58, torso_z=0.62,
        head_w=0.34, head_d=0.32, head_h=0.32, head_z=1.22,
        arm_w=0.18, arm_d=0.18, arm_h=0.56, arm_x=0.40, arm_z=1.12,
        leg_w=0.19, leg_d=0.20, leg_h=0.62, leg_x=0.16,
        torso_color=C["skin"], head_color=C["skin"], arm_color=C["skin"], leg_color=C["leather"],
    )
    L += [
        box("belt", 0.64, 0.42, 0.12, 0, 0, 0.58, "leather", C["leather_dark"]),
        box("team_band", 0.63, 0.02, 0.10, 0, 0.20, 0.74, "team", C["blue"]),
        box("brow", 0.28, 0.04, 0.05, 0, 0.165, 1.40, "hair", C["leather_dark"]),
        box("chest_strap", 0.12, 0.04, 0.50, -0.18, 0.19, 0.74, "leather", C["leather_dark"], rot=(0, 0, -18)),
        box("chest_hair", 0.22, 0.025, 0.16, 0, 0.205, 0.96, "hair", C["leather_dark"]),
        box("hand_l", 0.20, 0.18, 0.18, -0.40, 0.02, 0.50, "skin", C["skin"], bevel=0.02),
        box("hand_r", 0.20, 0.18, 0.18, 0.40, 0.02, 0.50, "skin", C["skin"], bevel=0.02),
        box("wrist_l", 0.22, 0.20, 0.08, -0.40, 0.02, 0.62, "leather", C["leather"], bevel=0.02),
        box("wrist_r", 0.22, 0.20, 0.08, 0.40, 0.02, 0.62, "leather", C["leather"], bevel=0.02),
        box("foot_l", 0.24, 0.28, 0.12, -0.16, 0.03, 0, "leather", C["leather_dark"], bevel=0.02),
        box("foot_r", 0.24, 0.28, 0.12, 0.16, 0.03, 0, "leather", C["leather_dark"], bevel=0.02),
    ]
    L += eye("eye_l", -0.075, 0.16, 1.35, 0.045) + eye("eye_r", 0.075, 0.16, 1.35, 0.045)
    write("unit_giant", L)


def musketeer():
    L = humanoid(
        torso_w=0.32, torso_h=0.36, torso_color=C["blue"], head_color=C["skin_pale"],
        arm_color=C["blue_dark"], leg_color=C["steel_dark"], leg_h=0.42,
    )
    L += [
        box("coat_tail", 0.34, 0.20, 0.24, 0, -0.02, 0.20, "cloth", C["blue_dark"]),
        box("belt", 0.34, 0.25, 0.05, 0, 0, 0.42, "leather", C["leather"]),
        box("hat_brim", 0.34, 0.30, 0.05, 0, 0, 1.00, "cloth", C["blue_dark"], bevel=0.02),
        cone("hat_top", 0.17, 0.08, 0.16, 0, 0, 1.03, "cloth", C["blue_dark"], segs=6),
        box("feather", 0.04, 0.18, 0.05, 0.12, -0.08, 1.06, "cloth", C["gold"]),
        box("team_sash", 0.33, 0.02, 0.06, 0, 0.165, 0.50, "team", C["blue"]),
    ]
    L += eye("eye_l", -0.05, 0.115, 0.88, 0.03) + eye("eye_r", 0.05, 0.115, 0.88, 0.03)
    # musket
    L += [
        cyl("weapon_barrel", 0.026, 0.68, 0.34, 0.10, 0.42, "metal", C["iron"], axis="x", segs=8),
        box("weapon_stock", 0.26, 0.06, 0.10, 0.16, 0.10, 0.36, "wood", C["wood"]),
        box("weapon_lock", 0.06, 0.06, 0.06, 0.38, 0.10, 0.44, "metal", C["gold"]),
    ]
    write("unit_musketeer", L)


def hog():
    # A compact boar mount with a rider.  The runtime bobs the whole model.
    L = []
    L += [
        box("mount_body", 0.52, 0.86, 0.44, 0, 0.02, 0.18, "fur", C["leather"], bevel=0.10),
        box("mount_head", 0.36, 0.32, 0.32, 0, 0.54, 0.36, "fur", C["leather_dark"], bevel=0.08),
        cone("tusk_l", 0.035, 0.005, 0.14, -0.11, 0.68, 0.34, "bone", C["bone"], segs=4),
        cone("tusk_r", 0.035, 0.005, 0.14, 0.11, 0.68, 0.34, "bone", C["bone"], segs=4),
        box("snout", 0.20, 0.10, 0.12, 0, 0.72, 0.34, "fur", C["pink"], bevel=0.02),
        box("ear_l", 0.10, 0.06, 0.12, -0.17, 0.50, 0.60, "fur", C["leather_dark"], rot=(0, 0, -25)),
        box("ear_r", 0.10, 0.06, 0.12, 0.17, 0.50, 0.60, "fur", C["leather_dark"], rot=(0, 0, 25)),
        box("mount_leg_fl", 0.11, 0.12, 0.26, -0.20, 0.28, 0.0, "fur", C["leather_dark"]),
        box("mount_leg_fr", 0.11, 0.12, 0.26, 0.20, 0.28, 0.0, "fur", C["leather_dark"]),
        box("mount_leg_bl", 0.11, 0.12, 0.26, -0.20, -0.28, 0.0, "fur", C["leather_dark"]),
        box("mount_leg_br", 0.11, 0.12, 0.26, 0.20, -0.28, 0.0, "fur", C["leather_dark"]),
        box("saddle", 0.36, 0.38, 0.08, 0, 0.0, 0.60, "leather", C["red_dark"]),
    ]
    # rider
    L += [
        box("torso", 0.34, 0.24, 0.34, 0, -0.02, 0.66, "cloth", C["skin"]),
        box("head", 0.24, 0.22, 0.24, 0, -0.02, 1.00, "head", C["skin"]),
        box("arm_l", 0.09, 0.09, 0.28, -0.22, -0.02, 0.70, "limb", C["skin"]),
        box("arm_r", 0.09, 0.09, 0.28, 0.22, -0.02, 0.70, "limb", C["skin"]),
        box("leg_l", 0.11, 0.12, 0.32, -0.16, 0.04, 0.34, "pants", C["leather"]),
        box("leg_r", 0.11, 0.12, 0.32, 0.16, 0.04, 0.34, "pants", C["leather"]),
        box("mohawk", 0.10, 0.22, 0.12, 0, -0.02, 1.20, "hair", C["red"]),
        box("team_band", 0.35, 0.02, 0.06, 0, 0.11, 0.74, "team", C["blue"]),
    ]
    L += eye("eye_l", -0.055, 0.095, 1.10, 0.03) + eye("eye_r", 0.055, 0.095, 1.10, 0.03)
    L += [
        box("weapon_haft", 0.045, 0.045, 0.52, 0.38, 0.02, 0.52, "wood", C["wood"]),
        box("weapon_head", 0.16, 0.10, 0.16, 0.38, 0.02, 1.02, "metal", C["steel"], bevel=0.02),
    ]
    write("unit_hog", L)


def dragon():
    L = []
    L += [
        sphere("body", 0.36, 0, 0, 0.66, "skin", C["orange"]),
        sphere("head", 0.26, 0, 0.24, 0.92, "skin", C["orange"]),
        box("snout", 0.26, 0.20, 0.18, 0, 0.46, 0.84, "skin", C["orange_dark"], bevel=0.04),
        cone("horn_l", 0.06, 0.01, 0.18, -0.14, 0.20, 1.08, "horn", C["bone"], segs=4),
        cone("horn_r", 0.06, 0.01, 0.18, 0.14, 0.20, 1.08, "horn", C["bone"], segs=4),
        cone("tail", 0.10, 0.01, 0.46, 0, -0.48, 0.52, "skin", C["orange"], segs=6),
        box("leg_l", 0.10, 0.14, 0.18, -0.20, 0.06, 0.30, "skin", C["orange_dark"]),
        box("leg_r", 0.10, 0.14, 0.18, 0.20, 0.06, 0.30, "skin", C["orange_dark"]),
        box("team_band", 0.30, 0.02, 0.07, 0, 0.31, 0.70, "team", C["blue"]),
    ]
    # wings: large flat wedges, pivoted at inner root
    L += [
        box("wing_l", 0.46, 0.05, 0.30, -0.48, -0.08, 0.66, "wing", C["orange_dark"], rot=(0, 18, -18)),
        box("wing_r", 0.46, 0.05, 0.30, 0.48, -0.08, 0.66, "wing", C["orange_dark"], rot=(0, -18, 18)),
        box("wing_l_tip", 0.28, 0.04, 0.18, -0.72, -0.16, 0.78, "wing", C["orange"], rot=(0, 10, -28)),
        box("wing_r_tip", 0.28, 0.04, 0.18, 0.72, -0.16, 0.78, "wing", C["orange"], rot=(0, -10, 28)),
    ]
    L += eye("eye_l", -0.10, 0.47, 0.98, 0.045, C["white"]) + eye("eye_r", 0.10, 0.47, 0.98, 0.045, C["white"])
    write("unit_dragon", L)


def wizard():
    L = humanoid(
        torso_w=0.32, torso_h=0.38, torso_color=C["purple"], head_color=C["skin_pale"],
        arm_color=C["purple"], leg_color=C["purple_dark"], leg_h=0.0,
    )
    # replace missing legs with robe
    L = [x for x in L if not x.startswith("leg_")]
    L += [
        cone("robe", 0.36, 0.20, 0.66, 0, 0, 0.0, "cloth", C["purple"], segs=8),
        box("beard", 0.18, 0.08, 0.22, 0, 0.10, 0.66, "hair", C["white"]),
        cone("hat", 0.24, 0.01, 0.40, 0, 0, 0.98, "cloth", C["purple_dark"], segs=8),
        box("hat_brim", 0.34, 0.30, 0.05, 0, 0, 0.96, "cloth", C["purple_dark"], bevel=0.02),
        box("team_trim", 0.34, 0.02, 0.06, 0, 0.19, 0.52, "team", C["blue"]),
    ]
    L += eye("eye_l", -0.05, 0.115, 0.84, 0.03) + eye("eye_r", 0.05, 0.115, 0.84, 0.03)
    L += [
        cyl("weapon_staff", 0.025, 0.90, 0.34, 0.08, 0.10, "wood", C["wood"]),
        sphere("weapon_orb", 0.09, 0.34, 0.08, 1.02, "orb", C["teal"], emissive=C["teal"]),
    ]
    write("unit_wizard", L)


def minion():
    L = []
    L += [
        sphere("body", 0.22, 0, 0, 0.72, "skin", C["purple"]),
        sphere("head", 0.18, 0, 0.05, 0.96, "skin", C["purple"]),
        cone("horn_l", 0.045, 0.005, 0.13, -0.10, 0.02, 1.10, "horn", C["bone"], segs=4),
        cone("horn_r", 0.045, 0.005, 0.13, 0.10, 0.02, 1.10, "horn", C["bone"], segs=4),
        box("wing_l", 0.34, 0.04, 0.24, -0.34, -0.04, 0.74, "wing", C["purple_dark"], rot=(0, 20, -20)),
        box("wing_r", 0.34, 0.04, 0.24, 0.34, -0.04, 0.74, "wing", C["purple_dark"], rot=(0, -20, 20)),
        box("leg_l", 0.06, 0.08, 0.16, -0.08, 0.02, 0.48, "skin", C["purple_dark"]),
        box("leg_r", 0.06, 0.08, 0.16, 0.08, 0.02, 0.48, "skin", C["purple_dark"]),
        box("team_band", 0.24, 0.02, 0.05, 0, 0.20, 0.74, "team", C["blue"]),
    ]
    L += eye("eye_l", -0.06, 0.22, 0.99, 0.035, C["white"]) + eye("eye_r", 0.06, 0.22, 0.99, 0.035, C["white"])
    write("unit_minion", L)


def valkyrie():
    L = humanoid(
        torso_w=0.34, torso_h=0.36, torso_color=C["steel"], head_color=C["skin_pale"],
        arm_color=C["steel"], leg_color=C["leather"], arm_x=0.21,
    )
    L += [
        box("skirt", 0.36, 0.26, 0.18, 0, 0, 0.30, "cloth", C["blue_dark"], bevel=0.02),
        box("hair", 0.26, 0.24, 0.20, 0, -0.03, 0.86, "hair", C["orange"]),
        box("braid_l", 0.06, 0.06, 0.28, -0.15, -0.08, 0.60, "hair", C["orange"]),
        box("braid_r", 0.06, 0.06, 0.28, 0.15, -0.08, 0.60, "hair", C["orange"]),
        box("team_sash", 0.35, 0.02, 0.06, 0, 0.135, 0.48, "team", C["blue"]),
    ]
    L += eye("eye_l", -0.05, 0.115, 0.88, 0.03) + eye("eye_r", 0.05, 0.115, 0.88, 0.03)
    L += axe(z=0.44, color=C["steel"])
    write("unit_valkyrie", L)


def prince():
    L = humanoid(
        torso_w=0.38, torso_h=0.38, torso_color=C["gold"], head_color=C["skin"],
        arm_color=C["gold"], leg_color=C["gold_dark"], leg_h=0.44,
    )
    L += [
        box("helmet", 0.28, 0.26, 0.18, 0, 0, 0.82, "metal", C["gold"], bevel=0.03),
        box("visor", 0.25, 0.05, 0.09, 0, 0.14, 0.82, "metal", C["gold_dark"]),
        cone("plume", 0.08, 0.02, 0.26, 0, -0.03, 1.00, "cloth", C["red"]),
        box("pauldron_l", 0.14, 0.22, 0.10, -0.24, 0, 0.66, "metal", C["gold"], bevel=0.02),
        box("pauldron_r", 0.14, 0.22, 0.10, 0.24, 0, 0.66, "metal", C["gold"], bevel=0.02),
        box("team_cape", 0.30, 0.02, 0.38, 0, -0.16, 0.40, "team", C["blue"]),
    ]
    L += eye("eye_l", -0.055, 0.125, 0.91, 0.03) + eye("eye_r", 0.055, 0.125, 0.91, 0.03)
    # lance
    L += [
        cyl("weapon_lance", 0.025, 1.30, 0.36, 0.15, 0.18, "wood", C["wood"]),
        cone("weapon_tip", 0.06, 0.0, 0.20, 0.36, 0.15, 1.42, "metal", C["gold"], segs=4),
        box("weapon_guard", 0.16, 0.08, 0.06, 0.36, 0.15, 0.64, "metal", C["gold"], bevel=0.02),
    ]
    write("unit_prince", L)


def witch():
    L = humanoid(
        torso_w=0.30, torso_h=0.38, torso_color=C["purple"], head_color=C["skin_pale"],
        arm_color=C["purple"], leg_color=C["purple_dark"], leg_h=0.0,
    )
    L = [x for x in L if not x.startswith("leg_")]
    L += [
        cone("robe", 0.34, 0.18, 0.70, 0, 0, 0.0, "cloth", C["purple_dark"], segs=8),
        box("hair", 0.26, 0.24, 0.26, 0, -0.04, 0.86, "hair", C["white"]),
        cone("hat", 0.22, 0.01, 0.36, 0, 0, 0.98, "cloth", C["purple"], segs=8),
        box("hat_brim", 0.32, 0.28, 0.05, 0, 0, 0.96, "cloth", C["purple_dark"], bevel=0.02),
        box("team_gem", 0.07, 0.03, 0.07, 0, 0.17, 0.54, "team", C["blue"], bevel=0.01),
    ]
    L += eye("eye_l", -0.05, 0.115, 0.88, 0.03, C["teal"]) + eye("eye_r", 0.05, 0.115, 0.88, 0.03, C["teal"])
    L += [
        cyl("weapon_staff", 0.022, 1.00, 0.34, 0.10, 0.06, "wood", C["wood_dark"]),
        sphere("weapon_orb", 0.10, 0.34, 0.10, 1.02, "orb", C["pink"], emissive=C["pink"]),
    ]
    write("unit_witch", L)


def mini_pekka():
    L = humanoid(
        torso_w=0.38, torso_d=0.26, torso_h=0.38, torso_z=0.42,
        head_w=0.24, head_d=0.24, head_h=0.24, head_z=0.80,
        arm_w=0.11, arm_d=0.12, arm_h=0.34, arm_x=0.24, arm_z=0.76,
        leg_w=0.13, leg_d=0.14, leg_h=0.42, leg_x=0.10,
        torso_color=C["steel_dark"], head_color=C["steel_dark"],
        arm_color=C["steel_dark"], leg_color=C["iron"],
    )
    L += [
        box("jaw", 0.20, 0.05, 0.08, 0, 0.13, 0.78, "metal", C["iron"]),
        cone("horn_l", 0.075, 0.01, 0.22, -0.13, 0, 1.04, "team", C["blue"], segs=5),
        cone("horn_r", 0.075, 0.01, 0.22, 0.13, 0, 1.04, "team", C["blue"], segs=5),
        box("visor", 0.20, 0.04, 0.08, 0, 0.135, 0.89, "metal", C["iron"]),
        box("pauldron_l", 0.14, 0.22, 0.10, -0.25, 0, 0.68, "metal", C["steel_dark"], bevel=0.02),
        box("pauldron_r", 0.14, 0.22, 0.10, 0.25, 0, 0.68, "metal", C["steel_dark"], bevel=0.02),
        box("chest_light", 0.16, 0.025, 0.10, 0, 0.13, 0.60, "team", C["blue"], bevel=0.01),
        box("belt", 0.40, 0.27, 0.06, 0, 0, 0.40, "leather", C["leather_dark"]),
        cone("shoulder_spike_l", 0.07, 0.01, 0.16, -0.30, 0, 0.80, "metal", C["steel"], segs=4),
        cone("shoulder_spike_r", 0.07, 0.01, 0.16, 0.30, 0, 0.80, "metal", C["steel"], segs=4),
        box("knee_l", 0.15, 0.14, 0.08, -0.10, 0.02, 0.18, "metal", C["steel"], bevel=0.01),
        box("knee_r", 0.15, 0.14, 0.08, 0.10, 0.02, 0.18, "metal", C["steel"], bevel=0.01),
        box("chest_core", 0.08, 0.03, 0.08, 0, 0.15, 0.62, "core", C["teal"], bevel=0.01),
    ]
    L += [
        sphere("core_glow", 0.055, 0, 0.16, 0.66, "core", C["teal"], emissive=C["teal"]),
    ]
    L += eye("eye_l", -0.055, 0.13, 0.91, 0.045, C["teal"]) + eye("eye_r", 0.055, 0.13, 0.91, 0.045, C["teal"])
    # A heavier version of the knight's sword.
    L += [
        box("weapon_grip", 0.05, 0.05, 0.16, 0.30, 0.02, 0.50, "leather", C["leather_dark"]),
        box("weapon_guard", 0.22, 0.07, 0.05, 0.30, 0.02, 0.65, "metal", C["steel"], bevel=0.012),
        box("weapon_blade", 0.08, 0.04, 0.58, 0.30, 0.02, 0.70, "metal", C["steel"], bevel=0.01),
        cone("weapon_tip", 0.04, 0.0, 0.12, 0.30, 0.02, 1.28, "metal", C["steel"], segs=4),
    ]
    write("unit_minipekka", L)


def bomber():
    L = humanoid(
        torso_w=0.26, torso_d=0.16, torso_h=0.30, torso_color=C["bone"],
        head_color=C["bone"], arm_color=C["bone"], leg_color=C["bone"],
        arm_w=0.06, arm_h=0.28, leg_w=0.08, leg_h=0.34,
    )
    L += [
        box("cap", 0.26, 0.24, 0.10, 0, 0, 1.00, "leather", C["leather_dark"], bevel=0.02),
        box("cap_brim", 0.28, 0.26, 0.04, 0, 0.04, 0.97, "leather", C["leather_dark"], bevel=0.01),
        box("goggle_l", 0.07, 0.03, 0.07, -0.06, 0.115, 0.94, "metal", C["gold"], bevel=0.01),
        box("goggle_r", 0.07, 0.03, 0.07, 0.06, 0.115, 0.94, "metal", C["gold"], bevel=0.01),
        box("goggle_bridge", 0.06, 0.02, 0.03, 0, 0.12, 0.94, "metal", C["gold"]),
        box("team_scarf", 0.27, 0.02, 0.06, 0, 0.10, 0.56, "team", C["blue"]),
        box("ribs", 0.26, 0.16, 0.04, 0, 0, 0.52, "bone", C["bone"]),
        box("ribs2", 0.24, 0.16, 0.04, 0, 0, 0.60, "bone", C["bone"]),
        box("backpack", 0.22, 0.12, 0.22, 0, -0.13, 0.48, "leather", C["leather"], bevel=0.02),
        sphere("back_bomb", 0.10, 0.12, -0.18, 0.53, "metal", C["black"]),
        cyl("back_fuse", 0.012, 0.10, 0.12, -0.18, 0.63, "rope", C["gold"], segs=5),
        box("boot_l", 0.11, 0.13, 0.075, -0.09, 0.01, 0, "leather", C["leather_dark"]),
        box("boot_r", 0.11, 0.13, 0.075, 0.09, 0.01, 0, "leather", C["leather_dark"]),
    ]
    L += eye("eye_l", -0.05, 0.09, 0.88, 0.035, C["black"]) + eye("eye_r", 0.05, 0.09, 0.88, 0.035, C["black"])
    L += [
        sphere("weapon_bomb", 0.15, 0.32, 0.10, 0.42, "metal", C["black"]),
        cyl("weapon_fuse", 0.016, 0.16, 0.32, 0.10, 0.55, "rope", C["gold"], segs=5),
        sphere("weapon_spark", 0.045, 0.32, 0.10, 0.72, "orb", C["orange"], emissive=C["orange"]),
    ]
    write("unit_bomber", L)


def balloon():
    L = [
        # Envelope and rigging. Team material makes the whole balloon red/blue.
        "envelope = revolve([(0.0, 1.00), (0.32, 1.08), (0.56, 1.30), (0.64, 1.58), (0.56, 1.88), (0.34, 2.08), (0.0, 2.16)], segs=12) | mat(\"team\", color=(0.16,0.38,0.72), roughness=0.8)",
        "band_low = torus(0.59, 0.023) | move(0, 0, 1.31) | mat(\"trim\", color=(0.88,0.67,0.24), roughness=0.45, metallic=0.35)",
        "band_high = torus(0.49, 0.019) | move(0, 0, 1.82) | mat(\"trim\", color=(0.88,0.67,0.24), roughness=0.45, metallic=0.35)",
        cyl("basket", 0.24, 0.40, 0, 0, 0.24, "wood", C["wood"], segs=8),
        box("basket_rim", 0.52, 0.52, 0.06, 0, 0, 0.62, "wood", C["wood_dark"], bevel=0.02),
        box("pilot_body", 0.22, 0.18, 0.24, 0, 0, 0.66, "bone", C["bone"], bevel=0.02),
        box("pilot_head", 0.18, 0.17, 0.18, 0, 0, 0.88, "bone", C["bone"], bevel=0.02),
        box("pilot_arm_l", 0.06, 0.07, 0.20, -0.14, 0.02, 0.68, "bone", C["bone"]),
        box("pilot_arm_r", 0.06, 0.07, 0.20, 0.14, 0.02, 0.68, "bone", C["bone"]),
        box("pilot_scarf", 0.22, 0.02, 0.06, 0, 0.10, 0.72, "team", C["blue"]),
        box("sack_1", 0.13, 0.12, 0.12, -0.18, 0.05, 0.25, "leather", C["leather"]),
        box("sack_2", 0.12, 0.11, 0.11, 0.17, -0.04, 0.26, "leather", C["leather_dark"]),
        sphere("bomb", 0.12, 0, 0, 0.12, "metal", C["black"]),
        cyl("fuse", 0.013, 0.12, 0, 0, 0.23, "rope", C["gold"], segs=5),
        sphere("fuse_spark", 0.035, 0, 0, 0.37, "orb", C["orange"], emissive=C["orange"]),
        box("team_flag", 0.20, 0.02, 0.14, 0.18, 0, 2.05, "team", C["blue"], bevel=0.01),
    ]
    L += [
        tube("rope_1", [(-0.22, -0.02, 0.58), (-0.34, -0.02, 1.05)], 0.012, "rope", C["leather_dark"]),
        tube("rope_2", [(0.22, -0.02, 0.58), (0.34, -0.02, 1.05)], 0.012, "rope", C["leather_dark"]),
        tube("rope_3", [(-0.02, 0.20, 0.58), (-0.02, 0.28, 1.05)], 0.012, "rope", C["leather_dark"]),
        tube("rope_4", [(-0.02, -0.22, 0.58), (-0.02, -0.30, 1.05)], 0.012, "rope", C["leather_dark"]),
    ]
    L += eye("eye_l", -0.045, 0.095, 0.90, 0.025, C["black"]) + eye("eye_r", 0.045, 0.095, 0.90, 0.025, C["black"])
    write("unit_balloon", L)



# --------------------------------------------------------------------------
# buildings
# --------------------------------------------------------------------------
def cannon():
    L = [
        box("base", 0.86, 0.86, 0.20, 0, 0, 0.0, "wood", C["wood_dark"], bevel=0.04),
        cyl("wheel_l", 0.30, 0.12, -0.40, 0, 0.18, "wood", C["leather"], axis="x", segs=12),
        cyl("wheel_r", 0.30, 0.12, 0.40, 0, 0.18, "wood", C["leather"], axis="x", segs=12),
        box("carriage", 0.52, 0.70, 0.24, 0, 0, 0.20, "wood", C["wood"], bevel=0.03),
        cyl("barrel", 0.15, 0.90, 0, 0.18, 0.50, "metal", C["iron"], axis="y", segs=12, rot=(0, 0, 0)),
        cyl("muzzle", 0.19, 0.12, 0, 0.66, 0.50, "metal", C["steel_dark"], axis="y", segs=12),
        box("team_stripe", 0.54, 0.02, 0.10, 0, 0.36, 0.30, "team", C["blue"]),
    ]
    write("building_cannon", L)


def princess_tower():
    L = []
    L += [
        box("foundation_0", 3.06, 3.06, 0.20, 0, 0, 0.0, "stone", C["sandstone_dark"], bevel=0.05),
        box("foundation_1", 2.76, 2.76, 0.16, 0, 0, 0.20, "stone", C["sandstone"], bevel=0.04),
        box("body", 2.14, 2.14, 1.10, 0, 0, 0.36, "stone", C["sandstone"], bevel=0.05),
        box("band", 2.26, 2.26, 0.12, 0, 0, 1.34, "stone", C["sandstone_dark"], bevel=0.02),
        box("body_upper", 1.84, 1.84, 0.80, 0, 0, 1.46, "stone", C["sandstone_light"], bevel=0.04),
        box("platform", 2.60, 2.60, 0.20, 0, 0, 2.26, "stone", C["sandstone_light"], bevel=0.03),
        box("room", 1.26, 1.26, 0.76, 0, 0, 2.46, "stone", C["sandstone"], bevel=0.04),
        cone("roof", 1.12, 0.02, 0.90, 0, 0, 3.22, "team", C["blue"], segs=4),
        cyl("finial", 0.09, 0.16, 0, 0, 4.08, "metal", C["gold"], segs=6),
        cyl("flag_pole", 0.025, 0.62, 0, 0, 4.16, "wood", C["wood_dark"], segs=5),
        box("flag", 0.44, 0.03, 0.24, 0.24, 0, 4.55, "team", C["blue"]),
        box("door", 0.50, 0.06, 0.72, 0, 1.075, 0.40, "wood", C["wood_dark"], bevel=0.02),
        box("door_arch", 0.62, 0.05, 0.10, 0, 1.08, 1.12, "metal", C["gold"], bevel=0.01),
        box("banner", 0.86, 0.035, 0.56, 0, 1.08, 0.86, "team", C["blue"]),
        box("banner_rod_top", 0.98, 0.05, 0.05, 0, 1.09, 1.42, "metal", C["gold"], bevel=0.01),
        box("banner_rod_bot", 0.98, 0.05, 0.05, 0, 1.09, 0.82, "metal", C["gold"], bevel=0.01),
        box("banner_crest", 0.18, 0.03, 0.18, 0, 1.10, 1.10, "metal", C["gold"], bevel=0.01),
    ]
    # corner buttresses
    for i, (x, y) in enumerate([(-1.03, -1.03), (1.03, -1.03), (-1.03, 1.03), (1.03, 1.03)]):
        L.append(box(f"buttress_{i}", 0.30, 0.30, 1.44, x, y, 0.36, "stone", C["sandstone_light"], bevel=0.025))
    # arrow slits / windows
    for i, (x, y, sx, sy) in enumerate([(0, 1.075, 0.22, 0.04), (0, -1.075, 0.22, 0.04), (-1.075, 0, 0.04, 0.22), (1.075, 0, 0.04, 0.22)]):
        L.append(box(f"window_{i}", sx, sy, 0.34, x, y, 1.62, "eye", C["black"], bevel=0.01))
        L.append(box(f"window_trim_{i}", sx + 0.10, sy + 0.02, 0.07, x, y * 1.002, 1.92, "metal", C["gold"], bevel=0.005))
    # crenellations around platform
    for i, (x, y) in enumerate([(-1.10, -1.10), (0, -1.10), (1.10, -1.10), (-1.10, 0), (1.10, 0), (-1.10, 1.10), (0, 1.10), (1.10, 1.10)]):
        L.append(box(f"crenel_{i}", 0.34, 0.34, 0.28, x, y, 2.46, "stone", C["sandstone_light"], bevel=0.02))
    write("tower_princess", L)


def king_tower():
    L = []
    L += [
        box("foundation_0", 4.06, 4.06, 0.22, 0, 0, 0.0, "stone", C["sandstone_dark"], bevel=0.06),
        box("foundation_1", 3.72, 3.72, 0.18, 0, 0, 0.22, "stone", C["sandstone"], bevel=0.05),
        box("body", 3.00, 3.00, 1.35, 0, 0, 0.40, "stone", C["sandstone"], bevel=0.06),
        box("band", 3.14, 3.14, 0.14, 0, 0, 1.60, "stone", C["sandstone_dark"], bevel=0.02),
        box("body_upper", 2.55, 2.55, 0.95, 0, 0, 1.75, "stone", C["sandstone_light"], bevel=0.05),
        box("platform", 3.52, 3.52, 0.22, 0, 0, 2.70, "stone", C["sandstone_light"], bevel=0.03),
        box("keep", 1.90, 1.90, 1.10, 0, 0, 2.92, "stone", C["sandstone"], bevel=0.05),
        box("keep_band", 2.02, 2.02, 0.10, 0, 0, 3.94, "stone", C["sandstone_dark"], bevel=0.02),
        box("door", 0.70, 0.07, 1.02, 0, 1.515, 0.44, "wood", C["wood_dark"], bevel=0.03),
        box("door_arch", 0.86, 0.05, 0.12, 0, 1.52, 1.50, "metal", C["gold"], bevel=0.01),
        box("banner", 1.10, 0.04, 0.92, 0, 1.515, 1.64, "team", C["blue"]),
        box("banner_top", 1.24, 0.06, 0.06, 0, 1.53, 2.54, "metal", C["gold"], bevel=0.01),
        box("banner_bot", 1.24, 0.06, 0.06, 0, 1.53, 1.60, "metal", C["gold"], bevel=0.01),
        box("banner_crest", 0.26, 0.03, 0.26, 0, 1.54, 1.98, "metal", C["gold"], bevel=0.01),
    ]
    # corner turrets
    for i, (x, y) in enumerate([(-1.35, -1.35), (1.35, -1.35), (-1.35, 1.35), (1.35, 1.35)]):
        L += [
            cyl(f"turret_{i}", 0.41, 2.75, x, y, 0.40, "stone", C["sandstone"], segs=8),
            box(f"turret_ring_{i}", 0.70, 0.70, 0.10, x, y, 3.10, "stone", C["sandstone_light"], bevel=0.015),
            cone(f"turret_roof_{i}", 0.55, 0.02, 0.68, x, y, 3.18, "team", C["blue"], segs=8),
            sphere(f"turret_finial_{i}", 0.075, x, y, 3.90, "metal", C["gold"]),
        ]
    # windows around the body and keep
    for i, (x, y, sx, sy) in enumerate([(0, 1.51, 0.30, 0.05), (0, -1.51, 0.30, 0.05), (-1.51, 0, 0.05, 0.30), (1.51, 0, 0.05, 0.30)]):
        L.append(box(f"window_low_{i}", sx, sy, 0.38, x, y, 0.88, "eye", C["black"], bevel=0.01))
    for i, (x, y, sx, sy) in enumerate([(0, 1.285, 0.24, 0.04), (0, -1.285, 0.24, 0.04), (-1.285, 0, 0.04, 0.24), (1.285, 0, 0.04, 0.24)]):
        L.append(box(f"window_high_{i}", sx, sy, 0.30, x, y, 2.12, "eye", C["black"], bevel=0.01))
    # crenellations around the platform
    for i, (x, y) in enumerate([(-1.55, -1.55), (0, -1.55), (1.55, -1.55), (-1.55, 0), (1.55, 0), (-1.55, 1.55), (0, 1.55), (1.55, 1.55)]):
        L.append(box(f"crenel_{i}", 0.40, 0.40, 0.32, x, y, 2.92, "stone", C["sandstone_light"], bevel=0.02))
    # crown
    L += [
        cyl("crown_base", 0.52, 0.14, 0, 0, 4.02, "metal", C["gold"], segs=8),
        cone("crown_1", 0.11, 0.01, 0.30, 0, 0.34, 4.14, "metal", C["gold"], segs=4),
        cone("crown_2", 0.11, 0.01, 0.30, -0.30, -0.18, 4.14, "metal", C["gold"], segs=4),
        cone("crown_3", 0.11, 0.01, 0.30, 0.30, -0.18, 4.14, "metal", C["gold"], segs=4),
        sphere("crown_jewel", 0.07, 0, 0, 4.10, "metal", C["gold"]),
    ]
    write("tower_king", L)


# --------------------------------------------------------------------------
# props & spells
# --------------------------------------------------------------------------
def tree():
    L = [
        cyl("trunk", 0.18, 1.20, 0, 0, 0, "wood", C["wood_dark"], segs=7),
        cone("leaf_1", 1.05, 0.10, 1.20, 0, 0, 1.00, "leaf", C["green_dark"], segs=7),
        cone("leaf_2", 0.82, 0.06, 1.00, 0, 0, 1.70, "leaf", C["green"], segs=7),
        cone("leaf_3", 0.55, 0.02, 0.80, 0, 0, 2.32, "leaf", C["green_dark"], segs=7),
    ]
    write("prop_tree", L)


def bush():
    L = [
        sphere("bush_a", 0.42, 0, 0, 0.32, "leaf", C["green_dark"]),
        sphere("bush_b", 0.32, -0.32, 0.10, 0.25, "leaf", C["green"]),
        sphere("bush_c", 0.30, 0.32, -0.06, 0.24, "leaf", C["green_dark"]),
        box("flower_1", 0.07, 0.07, 0.07, -0.12, 0.24, 0.52, "flower", C["gold"], bevel=0.01),
        box("flower_2", 0.06, 0.06, 0.06, 0.20, 0.12, 0.43, "flower", C["pink"], bevel=0.01),
        box("flower_3", 0.05, 0.05, 0.05, 0.02, -0.22, 0.48, "flower", C["white"], bevel=0.01),
    ]
    write("prop_bush", L)


def rock():
    L = [
        box("rock_a", 1.10, 0.90, 0.66, 0, 0, 0, "stone", C["stone_dark"], bevel=0.14),
        box("rock_b", 0.62, 0.54, 0.44, 0.50, 0.16, 0.06, "stone", C["stone"], bevel=0.10, rot=(0, 18, 0)),
        box("rock_c", 0.38, 0.34, 0.28, -0.46, -0.10, 0.0, "stone", C["stone_light"], bevel=0.08),
    ]
    write("prop_rock", L)


def bridge():
    L = [
        box("pier_l", 0.42, 4.90, 0.34, -1.55, 0, 0.0, "stone", C["stone_dark"], bevel=0.03),
        box("pier_r", 0.42, 4.90, 0.34, 1.55, 0, 0.0, "stone", C["stone_dark"], bevel=0.03),
        box("deck_base", 2.96, 4.86, 0.12, 0, 0, 0.24, "stone", C["stone"], bevel=0.02),
        box("rail_l", 0.16, 4.80, 0.16, -1.56, 0, 0.86, "stone", C["stone_light"], bevel=0.02),
        box("rail_r", 0.16, 4.80, 0.16, 1.56, 0, 0.86, "stone", C["stone_light"], bevel=0.02),
        box("post_l1", 0.26, 0.26, 1.02, -1.56, -2.24, 0.16, "stone", C["stone_light"], bevel=0.02),
        box("post_l2", 0.26, 0.26, 1.02, -1.56, 2.24, 0.16, "stone", C["stone_light"], bevel=0.02),
        box("post_r1", 0.26, 0.26, 1.02, 1.56, -2.24, 0.16, "stone", C["stone_light"], bevel=0.02),
        box("post_r2", 0.26, 0.26, 1.02, 1.56, 2.24, 0.16, "stone", C["stone_light"], bevel=0.02),
        box("cap_l1", 0.34, 0.34, 0.10, -1.56, -2.24, 1.18, "metal", C["gold"], bevel=0.015),
        box("cap_l2", 0.34, 0.34, 0.10, -1.56, 2.24, 1.18, "metal", C["gold"], bevel=0.015),
        box("cap_r1", 0.34, 0.34, 0.10, 1.56, -2.24, 1.18, "metal", C["gold"], bevel=0.015),
        box("cap_r2", 0.34, 0.34, 0.10, 1.56, 2.24, 1.18, "metal", C["gold"], bevel=0.015),
        sphere("lamp_l1", 0.065, -1.56, -2.24, 1.34, "flame", C["gold"], emissive=C["gold"]),
        sphere("lamp_l2", 0.065, -1.56, 2.24, 1.34, "flame", C["gold"], emissive=C["gold"]),
        sphere("lamp_r1", 0.065, 1.56, -2.24, 1.34, "flame", C["gold"], emissive=C["gold"]),
        sphere("lamp_r2", 0.065, 1.56, 2.24, 1.34, "flame", C["gold"], emissive=C["gold"]),
    ]
    # wooden planks across the whole span
    for i in range(9):
        y = -2.0 + i * 0.5
        color = C["wood"] if i % 2 == 0 else C["wood_dark"]
        L.append(box(f"plank_{i}", 2.88, 0.44, 0.08, 0, y, 0.32, "wood", color, bevel=0.008))
    # small gold trim on the side beams
    for i, s in enumerate((-1, 1)):
        L.append(box(f"beam_trim_{i}", 0.20, 4.80, 0.06, s * 1.56, 0, 0.74, "metal", C["gold"], bevel=0.005))
    write("prop_bridge", L)


def arena_tower():
    L = [
        box("foundation_0", 1.98, 1.98, 0.20, 0, 0, 0.0, "stone", C["sandstone_dark"], bevel=0.04),
        box("foundation_1", 1.74, 1.74, 0.16, 0, 0, 0.20, "stone", C["sandstone"], bevel=0.03),
        box("body", 1.38, 1.38, 2.45, 0, 0, 0.36, "stone", C["sandstone"], bevel=0.05),
        box("band", 1.50, 1.50, 0.10, 0, 0, 1.55, "stone", C["sandstone_dark"], bevel=0.02),
        box("band_2", 1.50, 1.50, 0.10, 0, 0, 2.35, "stone", C["sandstone_dark"], bevel=0.02),
        box("platform", 1.82, 1.82, 0.18, 0, 0, 2.81, "stone", C["sandstone_light"], bevel=0.03),
        box("room", 0.96, 0.96, 0.62, 0, 0, 2.99, "stone", C["sandstone"], bevel=0.03),
        cone("roof", 0.94, 0.02, 0.82, 0, 0, 3.61, "roof", C["teal"], segs=4),
        cyl("finial", 0.075, 0.14, 0, 0, 4.37, "metal", C["gold"], segs=6),
        cyl("flag_pole", 0.022, 0.58, 0, 0, 4.44, "wood", C["wood_dark"], segs=5),
        box("flag", 0.40, 0.03, 0.22, 0.22, 0, 4.80, "cloth", C["gold"]),
        box("door", 0.38, 0.055, 0.68, 0, 0.695, 0.38, "wood", C["wood_dark"], bevel=0.02),
        box("door_arch", 0.48, 0.04, 0.08, 0, 0.70, 1.04, "metal", C["gold"], bevel=0.01),
        box("banner", 0.60, 0.03, 0.72, 0, 0.695, 1.20, "cloth", C["gold"]),
        box("banner_mark", 0.20, 0.02, 0.20, 0, 0.70, 1.44, "metal", C["teal"], bevel=0.01),
    ]
    for i, (x, y, sx, sy) in enumerate([(0, 0.695, 0.18, 0.04), (0, -0.695, 0.18, 0.04), (-0.695, 0, 0.04, 0.18), (0.695, 0, 0.04, 0.18)]):
        L.append(box(f"window_{i}", sx, sy, 0.28, x, y, 1.92, "eye", C["black"], bevel=0.01))
    for i, (x, y) in enumerate([(-0.76, -0.76), (0, -0.76), (0.76, -0.76), (-0.76, 0), (0.76, 0), (-0.76, 0.76), (0, 0.76), (0.76, 0.76)]):
        L.append(box(f"crenel_{i}", 0.26, 0.26, 0.24, x, y, 2.99, "stone", C["sandstone_light"], bevel=0.015))
    write("prop_arena_tower", L)


def torch():
    L = [
        box("base", 0.46, 0.46, 0.12, 0, 0, 0.0, "stone", C["stone_dark"], bevel=0.03),
        cyl("pole", 0.065, 1.28, 0, 0, 0.10, "wood", C["wood_dark"], segs=7),
        cyl("grip", 0.09, 0.10, 0, 0, 0.72, "metal", C["iron"], segs=8),
        cyl("cup", 0.19, 0.24, 0, 0, 1.34, "metal", C["steel_dark"], segs=8),
        cyl("rim", 0.22, 0.06, 0, 0, 1.55, "metal", C["gold"], segs=8),
        cone("flame", 0.18, 0.01, 0.48, 0, 0, 1.54, "flame", C["orange"], segs=6, emissive=C["orange"]),
        cone("flame_core", 0.10, 0.01, 0.34, 0, 0, 1.61, "flame", C["gold"], segs=6, emissive=C["gold"]),
        sphere("ember", 0.05, 0.12, 0.02, 1.92, "flame", C["gold"], emissive=C["gold"]),
    ]
    write("prop_torch", L)


def fireball():
    L = [
        sphere("core", 0.34, 0, 0, 0.36, "fire", C["orange"], emissive=C["orange"]),
        cone("flame_1", 0.16, 0.01, 0.34, 0, 0, 0.62, "fire", C["red"], segs=5),
        cone("flame_2", 0.10, 0.01, 0.26, -0.18, 0.10, 0.55, "fire", C["gold"], segs=5),
        cone("flame_3", 0.10, 0.01, 0.24, 0.18, -0.08, 0.54, "fire", C["gold"], segs=5),
        cone("flame_4", 0.08, 0.01, 0.20, 0.06, 0.16, 0.52, "fire", C["red"], segs=5),
    ]
    write("spell_fireball", L)


def arrows():
    L = []
    for i, dx in enumerate([-0.16, 0.0, 0.16]):
        L += [
            cyl(f"shaft_{i}", 0.014, 0.72, dx, 0, 0, "wood", C["wood"], segs=6),
            cone(f"head_{i}", 0.045, 0.0, 0.12, dx, 0, 0.70, "metal", C["steel"], segs=4),
            box(f"fletch_{i}", 0.10, 0.02, 0.12, dx, 0, 0.03, "cloth", C["white"]),
        ]
    write("spell_arrows", L)


def zap():
    bolt = [
        (0.00, 0.78), (0.26, 0.78), (0.12, 0.34), (0.34, 0.34),
        (-0.06, -0.58), (0.03, 0.00), (-0.22, 0.00),
    ]
    L = [
        f'bolt = extrude2d([{", ".join(f"({x:.3f}, {y:.3f})" for x, y in bolt)}], 0.0, 0.14) | mat("zap", color=(1.0,0.86,0.22), roughness=0.35, emissive=(1.0,0.76,0.12), emissive_strength=2.2)',
        sphere("spark_1", 0.055, -0.28, 0.38, 0.05, "zap", C["gold"], emissive=C["gold"]),
        sphere("spark_2", 0.04, 0.28, -0.28, 0.10, "zap", C["gold"], emissive=C["gold"]),
        sphere("spark_3", 0.03, 0.34, 0.42, 0.02, "zap", C["gold"], emissive=C["gold"]),
    ]
    write("spell_zap", L)


# --------------------------------------------------------------------------
def main():
    for fn in [
        knight, archer, skeleton, goblin, barbarian, giant, musketeer, hog,
        dragon, wizard, minion, valkyrie, prince, witch, mini_pekka, bomber, balloon,
        cannon, princess_tower, king_tower, arena_tower, tree, bush, rock, bridge, torch, fireball, arrows, zap,
    ]:
        fn()
    print(f"wrote {len(list(SRC.glob('*.forma')))} Sculta source files to {SRC}")


if __name__ == "__main__":
    main()











