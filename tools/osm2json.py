"""Convert an OpenStreetMap .osm extract into a compact local-metre JSON for the 3D map.
Usage: python tools/osm2json.py area.osm src/data/fergana.json"""
import sys, json, math
import xml.etree.ElementTree as ET

LAT0, LON0 = 40.39052, 71.75048  # Istiqlol stadium (OSM relation 6233447)
OFF_X, OFF_Z = -65.2, -0.2        # football pitch centre relative to LAT0/LON0 -> becomes the origin
R = 6378137.0
def xy(lat, lon):
    x = math.radians(lon - LON0) * R * math.cos(math.radians(LAT0)) - OFF_X
    z = -math.radians(lat - LAT0) * R - OFF_Z  # north = -z
    return [round(x, 1), round(z, 1)]

root = ET.parse(sys.argv[1]).getroot()
nodes = {n.get('id'): (float(n.get('lat')), float(n.get('lon'))) for n in root.iter('node')}
ways = {}
for w in root.iter('way'):
    refs = [nd.get('ref') for nd in w.iter('nd')]
    tags = {t.get('k'): t.get('v') for t in w.iter('tag')}
    ways[w.get('id')] = (refs, tags)

out = {"buildings": [], "roads": [], "areas": [], "trees": [], "info": []}
ROADW = {"motorway": 16, "trunk": 16, "primary": 14, "secondary": 12, "tertiary": 10,
         "residential": 7, "unclassified": 7, "living_street": 5, "service": 4,
         "pedestrian": 5, "footway": 2.2, "path": 2, "cycleway": 2.2, "track": 3}
AREA = {("leisure", "park"): "park", ("landuse", "grass"): "grass", ("leisure", "garden"): "park",
        ("landuse", "forest"): "park", ("natural", "wood"): "park", ("landuse", "recreation_ground"): "park",
        ("natural", "water"): "water", ("waterway", "riverbank"): "water", ("leisure", "pitch"): "pitch",
        ("amenity", "parking"): "parking", ("landuse", "residential"): "res", ("leisure", "track"): "track",
        ("natural", "scrub"): "park", ("landuse", "meadow"): "grass", ("place", "square"): "plaza",
        ("highway", "pedestrian"): "plaza"}

def pts(refs):
    return [xy(*nodes[r]) for r in refs if r in nodes]

for wid, (refs, tags) in ways.items():
    p = pts(refs)
    if len(p) < 2: continue
    closed = refs[0] == refs[-1]
    if "building" in tags and closed:
        h = None
        if "height" in tags:
            try: h = float(tags["height"].split()[0])
            except ValueError: pass
        if h is None and "building:levels" in tags:
            try: h = float(tags["building:levels"]) * 3.2
            except ValueError: pass
        out["buildings"].append({"p": p[:-1], "h": h})
        continue
    hw = tags.get("highway")
    if hw in ROADW and not (closed and tags.get("area") == "yes"):
        out["roads"].append({"p": p, "w": ROADW[hw], "k": hw})
        continue
    if tags.get("waterway") in ("canal", "river", "stream", "ditch"):
        out["roads"].append({"p": p, "w": 6 if tags["waterway"] in ("canal", "river") else 2.5, "k": "water"})
        continue
    if closed:
        for (k, v), kind in AREA.items():
            if tags.get(k) == v:
                out["areas"].append({"p": p[:-1], "k": kind})
                break
    if tags.get("leisure") in ("stadium", "pitch", "track") or "Istiqlol" in tags.get("name", ""):
        xs = [q[0] for q in p]; zs = [q[1] for q in p]
        out["info"].append({"id": wid, "tags": tags, "bbox": [min(xs), min(zs), max(xs), max(zs)], "n": len(p)})

for n in root.iter('node'):
    tags = {t.get('k'): t.get('v') for t in n.iter('tag')}
    if tags.get("natural") == "tree":
        out["trees"].append(xy(float(n.get('lat')), float(n.get('lon'))))

json.dump({k: v for k, v in out.items() if k != "info"}, open(sys.argv[2], "w"), separators=(",", ":"))
for i in out["info"]: print(i)
print({k: len(v) for k, v in out.items()})
