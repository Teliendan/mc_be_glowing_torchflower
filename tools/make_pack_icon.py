"""Build pack_icon.png for both Glowing Torchflower packs in the workspace house style (tools/render/pack_icon.py;
spec: .claude/skills/bedrock-art/references/pack-icons.md).

The subject is the shipped block: geometry.tel_torchflower.torchflower (two crossed diagonal planes, one face each) with the shipped torchflower texture,
drawn through the shared orthographic camera, turned so both planes show. Its material has face_dimming false, so the
planes are not shaded by direction, as in game. The flame's warm halo stands for the block's light level 14.

Run:  python -B mods/glowing_torchflower/tools/make_pack_icon.py [--preview PATH] [--sheet PATH]
"""
import argparse
import json
import sys
from pathlib import Path

from PIL import Image

MOD = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(MOD.parents[1] / 'tools' / 'render'))
import pack_icon as pi  # noqa: E402

RP = MOD / 'torchlight_rp'
PACKS = ('torchlight_bp', 'torchlight_rp')
FLAME = (255, 160, 60)
YAW = -22     # owner-approved prototype view: flame broad, both planes in view (at -45, the Vending view, one is edge-on)
SCALE = 12.5  # pixels per texel: the plant fills about 70 % of the icon


def build():
    geo = json.loads((RP / 'models/blocks/torchflower.geo.json').read_text(encoding='utf-8'))['minecraft:geometry'][0]
    block = json.loads((MOD / 'torchlight_bp/blocks/torchflower.json').read_text(encoding='utf-8'))
    material = block['minecraft:block']['components']['minecraft:material_instances']['*']
    texture = Image.open(RP / 'textures/tel/torchflower/blocks/torchflower.png').convert('RGBA')
    quads = pi.geometry_faces(geo, {'*': {'asset': 'torchflower', 'renderMethod': material['render_method'],
                                          'faceDimming': material.get('face_dimming', True)}},
                              {'torchflower': texture})
    camera = pi.Camera(YAW, SCALE).placed(pi.all_points(quads))
    img = pi.background(pi.ACCENTS['glowing_torchflower'])
    flame = camera.project((0, 13.5, 0))
    pi.halo(img, flame[:2], FLAME, 90)
    base = camera.project((0, 0, 0))
    left, _, right, _ = camera.box(pi.all_points(quads))
    pi.shadow_ellipse(img, base[0], base[1], (right - left) * 0.3, SCALE * 1.6)
    pi.Canvas(img).draw(quads, camera)
    pi.check(img)
    return img


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--preview', metavar='PATH', help='write only this file, not the packs')
    ap.add_argument('--sheet', metavar='PATH', help='also write a review sheet (256/64/32 px)')
    args = ap.parse_args()
    img = build()
    targets = [Path(args.preview)] if args.preview else [MOD / p / 'pack_icon.png' for p in PACKS]
    for t in targets:
        t.parent.mkdir(parents=True, exist_ok=True)
        img.convert('RGB').save(t)
        print('wrote', t)
    if args.sheet:
        print('wrote', pi.review_sheet([('Glowing Torchflower', img)], args.sheet))


if __name__ == '__main__':
    main()
