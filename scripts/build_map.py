"""Build the game map data for 山河争色 / Ink & Borders.

Inputs come from the maintainer's own repo xian-emperor-simulator (MIT), whose land, river,
lake and terrain data are derived from Natural Earth (public domain):
  python3 scripts/build_map.py /path/to/xian-emperor-simulator

Outputs:
  src/data/geo.json      land mask, terrain roughness, rivers and lakes on the game grid
  public/terrain.webp    terrain background cropped to the game area
"""
import base64, json, re, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('../xian-emperor-simulator')
OUT = Path(__file__).resolve().parent.parent

LON0, LON1, LAT0, LAT1 = 100.0, 125.0, 22.5, 42.5
CPD = 12  # cells per degree
W, H = int((LON1 - LON0) * CPD), int((LAT1 - LAT0) * CPD)

js = (SRC / 'src/historical-geography-data.js').read_text(encoding='utf-8')

def grab(name):
    m = re.search(r'const ' + name + r' = Object\.freeze\((\[.*?\])\);\n', js, re.S)
    return json.loads(m.group(1))

def xian_to_lonlat(x, y):
    return 108 + (x - 600) / 30, 20 + (700 - y) / 30

def to_cell(lon, lat):
    return (lon - LON0) * CPD, (LAT1 - lat) * CPD

def parse_path(d):
    rings, cur = [], []
    for cmd, xs, ys in re.findall(r'([MLZ])\s*(?:([-\d.]+)\s+([-\d.]+))?', d):
        if cmd == 'M':
            if cur: rings.append(cur)
            cur = [xian_to_lonlat(float(xs), float(ys))]
        elif cmd == 'L':
            cur.append(xian_to_lonlat(float(xs), float(ys)))
        elif cmd == 'Z':
            if cur: rings.append(cur); cur = []
    if cur: rings.append(cur)
    return rings

SS = 4  # supersample for the mask
mask = Image.new('L', (W * SS, H * SS), 0)
dr = ImageDraw.Draw(mask)
for land in grab('landPaths'):
    for ring in parse_path(land['d']):
        pts = [tuple(c * SS for c in to_cell(lo, la)) for lo, la in ring]
        if len(pts) > 2: dr.polygon(pts, fill=255)
for lake in grab('lakes'):
    for ring in parse_path(lake['d']):
        pts = [tuple(c * SS for c in to_cell(lo, la)) for lo, la in ring]
        if len(pts) > 2: dr.polygon(pts, fill=0)
land = (np.asarray(mask.resize((W, H), Image.BOX)) >= 128).astype(np.uint8)

# Terrain background: source covers lon 88-128, lat 19.333-43.333 at 60 px/deg.
terr = Image.open(SRC / 'assets/images/map/terrain.webp').convert('RGB')
PX = 60
box = (int((LON0 - 88) * PX), int((43 + 1 / 3 - LAT1) * PX), int((LON1 - 88) * PX), int((43 + 1 / 3 - LAT0) * PX))
crop = terr.crop(box)
crop.save(OUT / 'public/terrain.webp', 'WEBP', quality=82, method=6)

# Roughness: local spread of the shaded relief, averaged per cell, scaled 0..255.
g = np.asarray(crop.convert('L'), dtype=np.float32)
def box_blur(a, r):
    p = np.pad(a, r, mode='edge')
    c = p.cumsum(0).cumsum(1)
    c = np.pad(c, ((1, 0), (1, 0)))
    k = 2 * r + 1
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)
mean = box_blur(g, 3)
var = np.maximum(box_blur(g * g, 3) - mean * mean, 0)
sd = np.sqrt(var)
# hypsometric tint: high ground is lighter/browner; use brightness of the tint as a weak elevation cue
rgb = np.asarray(crop, dtype=np.float32)
elev = np.clip((rgb[..., 0] - rgb[..., 2]) / 80.0, 0, 1)
score = sd / 22.0 + elev * 0.35
cell = Image.fromarray(np.clip(score * 200, 0, 255).astype(np.uint8)).resize((W, H), Image.BOX)
rough = np.asarray(cell).astype(np.uint8) * land

def poly(pts):
    out = []
    for lo, la in pts:
        if LON0 - 1 <= lo <= LON1 + 1 and LAT0 - 1 <= la <= LAT1 + 1:
            x, y = to_cell(lo, la)
            out.append([round(x, 2), round(y, 2)])
    return out

# Warring States lower Yellow River (pre-Han course to the sea near present-day Huanghua), approximate.
WS_HE = [(113.4, 34.9), (114.6, 35.45), (115.03, 35.76), (115.35, 36.45), (115.9, 37.05), (116.6, 37.85), (117.15, 38.3), (117.6, 38.45)]
rivers = []
for r in grab('rivers'):
    rings = parse_path(r['d'])
    for ring in rings:
        pts = ring
        if r['name'] == '黄河' and any(p[0] >= 113.4 for p in ring):
            pts = [p for p in ring if p[0] < 113.4]
            if not pts: continue
            pts = pts + WS_HE
        elif r['name'] in ('济水',):
            continue  # Han-era reconstruction; omit in the Warring States map
        p = poly(pts)
        if len(p) >= 2:
            rivers.append({'name': r['name'], 'rank': r['rank'], 'pts': p})
lakes = []
for lk in grab('lakes'):
    for ring in parse_path(lk['d']):
        p = poly(ring)
        if len(p) >= 3: lakes.append({'name': lk['name'], 'pts': p})

out = {
    'w': W, 'h': H, 'lon0': LON0, 'lat1': LAT1, 'cpd': CPD,
    'land': base64.b64encode(np.packbits(land.flatten()).tobytes()).decode(),
    'rough': base64.b64encode(rough.flatten().tobytes()).decode(),
    'rivers': rivers, 'lakes': lakes,
    'ranges': [{'name': r['name'], 'lon': r['point'][0], 'lat': r['point'][1]} for r in grab('ranges')],
}
(OUT / 'src/data/geo.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print('grid', W, H, 'land cells', int(land.sum()), 'rivers', len(rivers), 'terrain', crop.size)
