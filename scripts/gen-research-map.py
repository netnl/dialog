#!/usr/bin/env python3
"""Builds site/research/map-data.js — Indonesia's 38 provinces for the research map.

WHY NOT THE SHARED WORLD. public/shared/map/world.js is Natural Earth at
1:10m, simplified to a tenth of a degree, and for Indonesia it is two
kinds of wrong for a research map: Bali is 114 points, and it has 33
provinces — no Kalimantan Utara (2012) and Papua still in two, where
there have been six since 2022. Danny asked for the borders inside
Indonesia to be detailed (2026-11-16), so this map has its own source.

  source   geoBoundaries gbOpen IDN ADM2: the 519 regencies and cities as
           Statistics Indonesia (BPS) drew them in 2020, via OCHA ROAP and
           WFP, CC BY 3.0 IGO. 3.8 million points. Cached under
           scripts/.cache/geoboundaries/ (gitignored), with the ADM1 file
           beside it, which is only used to say which province a regency
           was in.
  here     every regency is put in the 2020 province it overlaps most,
           then the Papua regencies are moved into the four provinces the
           2022 laws made (PAPUA_2022 below), and each province is the
           union of its regencies. The three units that are water — Lake
           Toba, the West Sumatran lakes, the Cirata reservoir — become
           lakes. Provinces and lakes are simplified together as one
           coverage, so a border is moved once for both sides and no gap
           can open between neighbours.
  context  the land of the countries around Indonesia, from the Natural
           Earth 1:10m admin-0 file gen-world.py already caches, minus
           Indonesia, simplified harder: it is scenery.
  runtime  site/research/views/map.js sets a viewBox over these paths.

TWO LEVELS OF DETAIL, TWO FILES. Redrawing a few hundred thousand points
on every frame of a pinch is more than a phone wants, so the country is
drawn twice: COARSE (map-data.js, with the neighbours) for when Indonesia
fills the screen, FINE (map-fine.js, ~670 KB) once the view is zoomed in
past map.js's DETAIL_AT — and only fetched then. Fine is what Danny asked
for: a border is never more than FINE_TOLERANCE from BPS's line.

THE PROJECTION is plain equirectangular in thousandths of a degree:
x = (lng − WEST) × 1000, y = (NORTH − lat) × 1000. Indonesia spans 6°N to
11°S, where a degree of longitude is 98–100% of one of latitude, so the
shapes are within 2% of a Mercator map's and the pins need one line of
arithmetic, which site/research/views/map.js repeats (`place`). Change both or
neither.

    python3 scripts/gen-research-map.py
"""

import json
import sys
import urllib.request
from pathlib import Path

import shapely
from shapely.geometry import MultiPolygon, Polygon, box, shape
from shapely.geometry.polygon import orient

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(__file__).resolve().parent / ".cache"
GB = CACHE / "geoboundaries"
OUT = ROOT / "site" / "research" / "map-data.js"
FINE_OUT = ROOT / "site" / "research" / "map-fine.js"
REGIONS = ROOT / "data" / "research" / "regions.json"

GB_BASE = "https://github.com/wmgeolab/geoBoundaries/raw/9469f09/releaseData/gbOpen/IDN/"
ADM1 = "geoBoundaries-IDN-ADM1.geojson"
ADM2 = "geoBoundaries-IDN-ADM2.geojson"
NE_ADMIN0 = "ne_10m_admin_0_countries.geojson"
NE_BASE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"

# The frame, in degrees. Wider than Indonesia so the neighbours show at the
# edges and a pan never runs off the end of the land into nothing.
WEST, EAST, NORTH, SOUTH = 90.0, 146.0, 12.0, -16.0
UNIT = 1000  # units per degree

# Degrees. 0.002° is ~220 m: closer than a phone can show at the deepest
# zoom map.js allows. 0.02° is ~2 km, for the whole country on one screen.
FINE_TOLERANCE = 0.002
COARSE_TOLERANCE = 0.02
NEIGHBOUR_TOLERANCE = 0.02

# A ring smaller than this across, in degrees, is left out of that level.
# Fine keeps islets down to ~150 m; coarse drops what would be under a
# pixel with the whole country on screen.
FINE_MIN_SPAN = 0.0015
COARSE_MIN_SPAN = 0.03

# The units that are water, not land.
LAKES = {"Danau", "Danau Toba", "Waduk Cirata"}

# Kepulauan Seribu has no overlap with OpenStreetMap's Jakarta in the ADM1
# file at all, so overlap cannot place it. It is Jakarta's one regency.
PLACED = {"Kepulauan Seribu": "Jakarta Special Capital Region"}

# The 2022 split, by law: UU 14/2022 (Papua Selatan), 15/2022 (Papua
# Tengah), 16/2022 (Papua Pegunungan), 29/2022 (Papua Barat Daya). What is
# left of Papua and Papua Barat stays where it was. The script stops if a
# regency named here is missing, or a Papuan one is in no list.
PAPUA_2022 = {
    "papua-selatan": ["Merauke", "Boven Digoel", "Mappi", "Asmat"],
    "papua-tengah": ["Nabire", "Puncak Jaya", "Paniai", "Mimika", "Puncak", "Dogiyai",
                     "Intan Jaya", "Deiyai"],
    "papua-pegunungan": ["Jayawijaya", "Pegunungan Bintang", "Yahukimo", "Tolikara",
                         "Mamberamo Tengah", "Yalimo", "Lanny Jaya", "Nduga"],
    "papua": ["Jayapura", "Kota Jayapura", "Keerom", "Sarmi", "Mamberamo Raya",
              "Biak Numfor", "Supiori", "Kepulauan Yapen", "Waropen"],
    "papua-barat-daya": ["Sorong", "Kota Sorong", "Raja Ampat", "Sorong Selatan", "Maybrat",
                         "Tambrauw"],
    "papua-barat": ["Manokwari", "Manokwari Selatan", "Pegunungan Arfak", "Teluk Bintuni",
                    "Teluk Wondama", "Fakfak", "Kaimana"],
}

# geoBoundaries' English province names that differ from regions.json's `en`.
ALIASES = {
    "Bangka-Belitung Islands": "Bangka Belitung Islands",
    "Jakarta Special Capital Region": "Jakarta",
    "Special Region of Yogyakarta": "Yogyakarta",
}

CREDIT = ("Provinces: BPS (Statistics Indonesia) 2020 via OCHA ROAP and geoBoundaries, "
          "CC BY 3.0 IGO. Other land: Natural Earth.")


def load(path, url):
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print(f"fetching {path.name} …")
        urllib.request.urlretrieve(url, path)
    return json.loads(path.read_text())


def polygons(geometry):
    if geometry.is_empty:
        return []
    if isinstance(geometry, Polygon):
        return [geometry]
    if isinstance(geometry, MultiPolygon):
        return list(geometry.geoms)
    return [g for part in getattr(geometry, "geoms", []) for g in polygons(part)]


def area(parts):
    parts = [p for p in parts if not p.is_empty]
    return MultiPolygon(parts) if parts else Polygon()


def province_ids():
    """regions.json's English names → its ids."""
    data = json.loads(REGIONS.read_text())
    return {p["en"]: p["id"] for r in data["regions"] for p in r["provinces"]}


def provinces():
    """The 38 provinces and the lakes, unsimplified, as {id: geometry}."""
    by_en = province_ids()
    adm1 = [(f["properties"]["shapeName"], shapely.make_valid(shape(f["geometry"])))
            for f in load(GB / ADM1, GB_BASE + "ADM1/" + ADM1)["features"]]
    tree = shapely.STRtree([g for _, g in adm1])
    papua = {name: pid for pid, names in PAPUA_2022.items() for name in names}
    seen_papua = set()

    parts, lakes = {}, []
    for feature in load(GB / ADM2, GB_BASE + "ADM2/" + ADM2)["features"]:
        name = feature["properties"]["shapeName"]
        geometry = shapely.make_valid(shape(feature["geometry"]))
        if name in LAKES:
            lakes.append(geometry)
            continue
        old = PLACED.get(name)
        if not old:
            best = 0
            for i in tree.query(geometry):
                share = geometry.intersection(adm1[i][1]).area
                if share > best:
                    old, best = adm1[i][0], share
        if old in ("Papua", "West Papua"):
            if name not in papua:
                sys.exit(f"{name} is in {old} but in no list in PAPUA_2022")
            pid = papua[name]
            seen_papua.add(name)
        else:
            en = ALIASES.get(old, old)
            if en not in by_en:
                sys.exit(f"No province in regions.json is called {en!r} ({name})")
            pid = by_en[en]
        parts.setdefault(pid, []).append(geometry)

    missing = set(papua) - seen_papua
    if missing:
        sys.exit(f"PAPUA_2022 names regencies the source does not have: {sorted(missing)}")
    if set(parts) != set(by_en.values()):
        sys.exit(f"Provinces without land: {sorted(set(by_en.values()) - set(parts))}")

    out = {pid: shapely.make_valid(shapely.union_all(gs)) for pid, gs in parts.items()}
    return out, shapely.make_valid(shapely.union_all(lakes))


def neighbours(indonesia):
    """The land around Indonesia, Natural Earth's, with Indonesia cut out."""
    frame = box(WEST - 1, SOUTH - 1, EAST + 1, NORTH + 1)
    land = []
    for feature in load(CACHE / NE_ADMIN0, NE_BASE + NE_ADMIN0)["features"]:
        if feature["properties"]["ADM0_A3"] == "IDN":
            continue
        geometry = shapely.make_valid(shape(feature["geometry"]))
        if geometry.intersects(frame):
            land.append(geometry.intersection(frame))
    # A hair of buffer, so Natural Earth's land border and BPS's never
    # leave a sliver of the other country showing along Indonesia's edge.
    cut = indonesia.buffer(0.01)
    return shapely.make_valid(shapely.union_all(land).difference(cut)).simplify(NEIGHBOUR_TOLERANCE)


def path(geometry, min_span):
    """SVG path data: relative integer steps in thousandths of a degree.
    Holes wind the other way (orient), and map.css fills evenodd anyway."""
    out = []
    for poly in polygons(geometry):
        poly = orient(poly, 1.0)
        for ring in [poly.exterior, *poly.interiors]:
            x0, y0, x1, y1 = ring.bounds
            if max(x1 - x0, y1 - y0) < min_span:
                continue
            points = []
            for lng, lat in ring.coords[:-1]:
                p = (round((lng - WEST) * UNIT), round((NORTH - lat) * UNIT))
                if not points or p != points[-1]:
                    points.append(p)
            if len(points) < 3:
                continue
            steps = [f"M{points[0][0]} {points[0][1]}"]
            for (ax, ay), (bx, by) in zip(points, points[1:]):
                steps.append(f"{bx - ax} {by - ay}".replace(" -", "-"))
            out.append(steps[0] + "l" + " ".join(steps[1:]) + "z")
    return "".join(out)


def level(units, lake, tolerance, min_span):
    ids = list(units)
    shapes = shapely.coverage_simplify([units[i] for i in ids] + [lake], tolerance)
    shapes = [shapely.make_valid(s) for s in shapes]
    return (
        {pid: path(s, min_span) for pid, s in zip(ids, shapes[:-1])},
        path(shapes[-1], min_span),
    )


def main():
    units, lake = provinces()
    order = list(province_ids().values())
    units = {pid: units[pid] for pid in order}
    fine, fine_lakes = level(units, lake, FINE_TOLERANCE, FINE_MIN_SPAN)
    coarse, coarse_lakes = level(units, lake, COARSE_TOLERANCE, COARSE_MIN_SPAN)
    around = path(neighbours(shapely.union_all(list(units.values()))), COARSE_MIN_SPAN)

    data = {
        "west": WEST,
        "north": NORTH,
        "unit": UNIT,
        "width": round((EAST - WEST) * UNIT),
        "height": round((NORTH - SOUTH) * UNIT),
        "credit": CREDIT,
        "around": around,
        "provinces": coarse,
        "lakes": coarse_lakes,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        "/* GENERATED by scripts/gen-research-map.py — do not edit by hand.\n"
        "   Indonesia's 38 provinces, simplified for the whole country on one\n"
        "   screen, and the land around it. map-fine.js is the same provinces\n"
        "   in detail. The why is in the generator. */\n"
        f"export const MAP = {json.dumps(data, separators=(',', ':'))};\n"
    )
    FINE_OUT.write_text(
        "/* GENERATED by scripts/gen-research-map.py — do not edit by hand.\n"
        "   Indonesia's 38 provinces within ~220 m of BPS's borders, fetched\n"
        "   by map.js once the view is zoomed in. */\n"
        f"export const FINE = {json.dumps({'provinces': fine, 'lakes': fine_lakes}, separators=(',', ':'))};\n"
    )
    for f in (OUT, FINE_OUT):
        print(f"wrote {f.relative_to(ROOT)}: {f.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
