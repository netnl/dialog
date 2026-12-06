#!/usr/bin/env python3
"""Dialog Research: the tools behind https://netnl.github.io/dialog/research/.

    python3 scripts/research.py check [--all]       every group, video, source, citation and event
    python3 scripts/research.py new <id> "<Name>"   a group folder from templates/group
    python3 scripts/research.py video <id> "<Title>" --group <group id>
                                                    a video plan from templates/video
    python3 scripts/research.py seal                check, then seal it all into site/research/enc/
    python3 scripts/research.py serve [--port N]    the sources server on this PC (127.0.0.1:8130)

WHAT LIVES WHERE (Danny, 2026-12-06: two repos, the site public, the text private):

  ~/1-Main/Danny Dialog/dialog-research/   netnl/dialog-research, PRIVATE. The research TEXT:
                        groups/<id>/{group,events,sources}.json, article.md, notes.md;
                        videos/<id>/{video.json,plan.md}; library/; press/; regions.json;
                        templates/. Its README.md has the formats. Override with $DIALOG_TEXT.
  ~/1-Main/Danny Dialog/dialog/            netnl/dialog, PUBLIC (GitHub Pages). The site
                        (site/: the public page at the root, the research app in
                        site/research/) and these tools. The research is on it ONLY as
                        ciphertext, in site/research/enc/.
  ~/1-Main/Danny Dialog/Sources/          the source FILES: Sources/<group id>/... and
                        Sources/library/.... Never in git, never uploaded.

THE SEAL. Everything the research site shows (articles, filming notes, video plans,
sources, events, the list of files and the checks) goes into ONE JSON payload sealed
with scripts/seal.py under the Dialog passcode, DIALOG_KEY ($DIALOG_KEY or .dev.vars,
which git ignores). Its own code, not the ZQuidZ one (Danny, 2026-12-06): the repo is
public, so the blob is a permanent offline guessing target, and it must not be one for
a key that can do anything else. The salt is in site/research/lock.js.

THE SOURCES SERVER. A footnote links to http://127.0.0.1:8130/..., so it opens the real
file on this PC (a PDF at its page, a saved web page at the quoted words) and does
nothing anywhere else. `serve` is that server. It runs as the systemd user service
dialog-research-sources.service, started at login. It serves only the Sources folder,
only to this machine, only under its own name (DNS rebinding), saved web pages with
their scripts switched off, and it opens files in their desktop app only after a click
on its own page: a GET from another website can show a file, never start a program.

PHOTOS (Danny, 2026-11-19). A group.json "photos" list puts pictures in a gallery in the
article, and a video.json "thumbnail" puts one on the video's card. The ORIGINALS stay
on this PC; `seal` turns each one into a WebP (long edge PHOTO_EDGE, metadata dropped)
and seals it as its own blob, named by HMAC like the payload, so the page fetches only
the pictures it shows and the directory still looks like nothing but alike blobs. A
blob's label carries a hash of the original, so a changed original gets a new name and
an unchanged one is not rewritten. Videos never go to the page.

Standard library only, except `seal`, which needs `cryptography` (scripts/seal.py)
and Pillow for the photos.
"""
import argparse
import json
import mimetypes
import os
import re
import subprocess
import sys
import urllib.parse
from datetime import date, datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
CHANNEL = Path(os.environ.get("DD_HOME", "~/1-Main/Danny Dialog")).expanduser()  # the channel's folder on this PC
DATA = Path(os.environ.get("DIALOG_TEXT", REPO.parent / "dialog-research")).expanduser()
GROUPS = DATA / "groups"
VIDEOS = DATA / "videos"  # one folder per video plan: video.json + plan.md (the Video Plans view)
LIBRARY = DATA / "library"
PRESS = DATA / "press"  # what has been written about the channel: press.md + sources.json (the Press view)
TEMPLATE = DATA / "templates" / "group"
VIDEO_TEMPLATE = DATA / "templates" / "video"
REGIONS_FILE = DATA / "regions.json"
PUBLIC = REPO / "site"  # everything GitHub Pages serves, to anyone
SITE = PUBLIC / "research"
ENC = SITE / "enc"
LOCK_FILE = SITE / "lock.js"
DEV_VARS = REPO / ".dev.vars"
SOURCES = Path(os.environ.get("DD_SOURCES", CHANNEL / "Sources")).expanduser()
SITE_URL = "https://netnl.github.io/dialog/research/"
DEFAULT_PORT = 8130
LABEL = "research"  # the one label the payload is sealed under; site/research/vault.js says the same
PHOTO_LABEL = "photo/v1:"  # + the original's SHA-256; bump v1 if the WebP settings below change
PHOTO_EDGE = 1600  # longest side of a published photo, in pixels
PHOTO_QUALITY = 80
PHOTO_SUFFIXES = {".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp"}

KINDS = ("group", "umbrella", "area")
STATUSES = ("idea", "researching", "ready", "filmed", "published")
VIDEO_STATUSES = ("idea", "planning", "ready", "filming", "editing", "published")  # published = a Past video
EVENT_STATUSES = ("confirmed", "expected", "unverified")
SCOUT_METRICS = ("distinctiveness", "remoteness", "accessibility")  # group.json "scout", shown by site/research/scout.js

CITE_RE = re.compile(r"\[(@[^\]\n]+)\]")
CITE_ITEM_RE = re.compile(r"^@([A-Za-z0-9][A-Za-z0-9_.:\-]*)\s*(?:,\s*(.*))?$", re.S)
CN_RE = re.compile(r"\[citation needed\]", re.I)
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
COMMENT_RE = re.compile(r"<!--.*?-->", re.S)

# Opening these with xdg-open could run something, so the server only shows them in the folder.
NEVER_OPEN = {".desktop", ".sh", ".bash", ".py", ".exe", ".appimage", ".run", ".bin", ".jar", ".msi"}

TYPES = {
    ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8", ".md": "text/plain; charset=utf-8",
    ".markdown": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".csv": "text/plain; charset=utf-8",
    ".srt": "text/plain; charset=utf-8", ".vtt": "text/vtt; charset=utf-8",
    ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif", ".heic": "image/heic",
    ".pdf": "application/pdf",
    ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".wav": "audio/wav", ".ogg": "audio/ogg",
    ".opus": "audio/ogg", ".flac": "audio/flac", ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime",
    ".webm": "video/webm", ".mkv": "video/x-matroska",
}
SANDBOXED = ("text/html", "image/svg+xml", "application/xhtml", "text/xml", "application/xml")


# ----------------------------------------------------------------------------- reading the research

def rel(path, root=DATA):
    return Path(os.path.relpath(os.path.normpath(path), root)).as_posix()


def file_kind(path):
    ext = Path(path).suffix.lower()
    ctype = TYPES.get(ext) or mimetypes.guess_type(str(path))[0] or ""
    if ext == ".pdf":
        return "pdf"
    if ctype.startswith(("text/html", "application/xhtml")):
        return "html"
    if ctype.startswith("text/"):
        return "text"
    for k in ("audio", "video", "image"):
        if ctype.startswith(k + "/"):
            return k
    return "other"


def problem(level, gid, message, file=None):
    return {"level": level, "group": gid, "message": message, "file": file}


def read_json(path, problems, gid, default):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (ValueError, UnicodeDecodeError) as e:
        problems.append(problem("error", gid, f"Not valid JSON: {e}", rel(path)))
        return default


def read_text(path):
    try:
        return path.read_text(encoding="utf-8") if path.exists() else None
    except UnicodeDecodeError:
        return None


def cited_text(path):
    """The text whose citations count: HTML comments (notes to the writer) are left out."""
    text = read_text(path) or ""
    return COMMENT_RE.sub("", text) if path.suffix == ".md" else text


def parse_citation(inner):
    """'@a, p. 3; @b' -> [('a', 'p. 3'), ('b', '')], or None when it is not a citation."""
    items = []
    for part in re.split(r";\s*(?=@)", inner):
        m = CITE_ITEM_RE.match(part.strip())
        if not m:
            return None
        items.append((m.group(1), (m.group(2) or "").strip()))
    return items


def citations_in(text):
    keys = []
    for m in CITE_RE.finditer(text or ""):
        items = parse_citation(m.group(1))
        if items is None:
            keys.append((None, m.group(0)))
        else:
            keys.extend((k, m.group(0)) for k, _ in items)
    return keys


def load_regions(problems):
    data = read_json(REGIONS_FILE, problems, None, {"regions": []})
    provinces = {}
    for region in data.get("regions", []):
        for p in region.get("provinces", []):
            provinces[p["id"]] = {**p, "region": region["id"], "regionName": region["name"]}
    return data.get("regions", []), provinces


def discover():
    """Every folder under groups/ that has a group.json, keyed by id ('group/subgroup')."""
    found = {}
    for dirpath, dirnames, filenames in os.walk(GROUPS):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith((".", "_")))
        if "group.json" in filenames:
            found[Path(dirpath).relative_to(GROUPS).as_posix()] = Path(dirpath)
    return found


def source_folder(owner):
    """Where a group's (or the library's) files are on this PC."""
    return SOURCES / owner


def inside_sources(path):
    full = os.path.normpath(path)
    root = os.path.normpath(SOURCES)
    return full == root or full.startswith(root + os.sep)


def load_sources(folder, owner, problems):
    """sources.json of a group (or of the library), each file located in the Sources folder."""
    path = folder / "sources.json"
    raw = read_json(path, problems, None if owner == "library" else owner, {})
    if not isinstance(raw, dict):
        problems.append(problem("error", owner, "sources.json must be an object of key: source", rel(path)))
        return {}
    out = {}
    for key, src in raw.items():
        if key.startswith("_"):
            continue
        if not isinstance(src, dict):
            problems.append(problem("error", owner, f"Source '{key}' must be an object", rel(path)))
            continue
        entry = {**src, "key": key, "origin": owner}
        if src.get("file"):
            fp = Path(os.path.normpath(source_folder(owner) / src["file"]))
            if not inside_sources(fp):
                problems.append(problem("error", owner, f"Source '{key}': {src['file']} is outside the Sources folder",
                                        rel(path)))
                out[key] = entry
                continue
            entry["_path"] = fp
            entry["fileRel"] = rel(fp, SOURCES)
            entry["fileExists"] = fp.is_file()
            entry["fileKind"] = file_kind(fp)
        out[key] = entry
    return out


def load_all():
    problems = []
    regions, provinces = load_regions(problems)
    library = load_sources(LIBRARY, "library", problems) if LIBRARY.exists() else {}
    folders = discover()
    groups = {}
    for gid, folder in folders.items():
        meta = read_json(folder / "group.json", problems, gid, {})
        if not isinstance(meta, dict):
            problems.append(problem("error", gid, "group.json must be an object", rel(folder / "group.json")))
            meta = {}
        parent = None
        p = Path(gid).parent
        while p.as_posix() not in (".", ""):
            if p.as_posix() in folders:
                parent = p.as_posix()
                break
            p = p.parent
        events = read_json(folder / "events.json", problems, gid, [])
        if not isinstance(events, list):
            problems.append(problem("error", gid, "events.json must be a list", rel(folder / "events.json")))
            events = []
        groups[gid] = {
            **meta,
            "id": gid,
            "name": meta.get("name") or Path(gid).name,
            "kind": meta.get("kind") or "group",
            "status": meta.get("status") or "idea",
            "provinces": [x for x in meta.get("provinces", []) if isinstance(x, str)],
            "locations": meta.get("locations") or [],
            "parent": parent,
            "children": [],
            "sources": load_sources(folder, gid, problems),
            "events": [e for e in events if isinstance(e, dict)],
            "_dir": folder,
        }
    for gid, g in groups.items():
        if g["parent"]:
            groups[g["parent"]]["children"].append(gid)
    for g in groups.values():
        g["children"].sort(key=lambda c: groups[c]["name"].lower())
        chain, p = [], g["parent"]
        while p:
            chain.insert(0, p)
            p = groups[p]["parent"]
        g["ancestors"] = chain
        g["depth"] = len(chain)

    def all_provinces(gid):
        g = groups[gid]
        seen = list(g["provinces"])
        for c in g["children"]:
            for p in all_provinces(c):
                if p not in seen:
                    seen.append(p)
        return seen

    def pin(gid):
        """First own location, else the middle of the subgroups' pins."""
        g = groups[gid]
        for loc in g["locations"]:
            if isinstance(loc, dict) and isinstance(loc.get("lat"), (int, float)) and isinstance(loc.get("lng"), (int, float)):
                return {"lat": loc["lat"], "lng": loc["lng"], "name": loc.get("name", ""), "derived": False}
        pins = [p for p in (pin(c) for c in g["children"]) if p]
        if not pins:
            return None
        return {"lat": round(sum(p["lat"] for p in pins) / len(pins), 4),
                "lng": round(sum(p["lng"] for p in pins) / len(pins), 4),
                "name": "Middle of the subgroups", "derived": True}

    for gid, g in groups.items():
        g["allProvinces"] = all_provinces(gid)
        g["regions"] = sorted({provinces[p]["region"] for p in g["allProvinces"] if p in provinces})
        g["pin"] = pin(gid)
    press = load_sources(PRESS, "press", problems) if PRESS.exists() else {}
    return {"regions": regions, "provinces": provinces, "library": library, "groups": groups, "press": press,
            "videos": load_videos(problems), "problems": problems}


def load_videos(problems):
    """Every folder under videos/ that has a video.json, keyed by its folder name."""
    out = {}
    if not VIDEOS.is_dir():
        return out
    for folder in sorted(VIDEOS.iterdir()):
        if not folder.is_dir() or folder.name.startswith((".", "_")) or not (folder / "video.json").exists():
            continue
        vid = folder.name
        meta = read_json(folder / "video.json", problems, f"videos/{vid}", {})
        if not isinstance(meta, dict):
            problems.append(problem("error", f"videos/{vid}", "video.json must be an object", rel(folder / "video.json")))
            meta = {}
        out[vid] = {**meta, "id": vid, "title": meta.get("title") or vid, "status": meta.get("status") or "idea",
                    "group": meta.get("group") or None, "_dir": folder}
    return out


def video_sources(data, v):
    """A video plan cites what its group can cite, or the library's when it has no group."""
    return sources_for(data, v["group"]) if v["group"] in data["groups"] else dict(data["library"])


def channel_file(path):
    """A video.json path (a thumbnail) is relative to the channel's folder, and must stay inside it."""
    full = Path(os.path.normpath(CHANNEL / path))
    root = os.path.normpath(CHANNEL)
    return full if str(full).startswith(root + os.sep) else None


def sources_for(data, gid):
    """Sources a group may cite: the library, then each ancestor, then its own (nearest wins)."""
    merged = dict(data["library"])
    g = data["groups"][gid]
    for a in g["ancestors"] + [gid]:
        merged.update(data["groups"][a]["sources"])
    return merged


def own_files(data, gid):
    """Files in a group's Sources folder, leaving out its subgroups' folders."""
    folder = source_folder(gid)
    if not folder.is_dir():
        return []
    sub = {c.split("/")[-1] for c in data["groups"] if c.startswith(gid + "/") and c.count("/") == gid.count("/") + 1}
    out = []
    for dirpath, dirnames, filenames in os.walk(folder):
        here = Path(dirpath)
        if here == folder:
            dirnames[:] = [d for d in dirnames if d not in sub]
        dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
        for f in sorted(filenames):
            if not f.startswith("."):
                out.append(here / f)
    return out


def check(data=None):
    """All problems: broken JSON, unknown provinces, citations without a source, missing files, bad dates."""
    data = data or load_all()
    problems = list(data["problems"])
    provinces = data["provinces"]
    for gid, g in sorted(data["groups"].items()):
        d = g["_dir"]
        gj = rel(d / "group.json")
        if g["kind"] not in KINDS:
            problems.append(problem("warning", gid, f"kind '{g['kind']}' is not one of {', '.join(KINDS)}", gj))
        if g["status"] not in STATUSES:
            problems.append(problem("warning", gid, f"status '{g['status']}' is not one of {', '.join(STATUSES)}", gj))
        for p in g["provinces"]:
            if p not in provinces:
                problems.append(problem("error", gid, f"Unknown province '{p}' (see regions.json)", gj))
        if not g["allProvinces"]:
            problems.append(problem("warning", gid, "No provinces, so the group is missing from the List", gj))
        for loc in g["locations"]:
            lat, lng = (loc or {}).get("lat"), (loc or {}).get("lng")
            if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
                problems.append(problem("error", gid, f"Location {loc!r} needs numeric lat and lng", gj))
            elif not (-12 <= lat <= 7 and 94 <= lng <= 142):
                problems.append(problem("warning", gid, f"Location '{loc.get('name')}' is outside Indonesia", gj))
            elif loc.get("approx"):
                problems.append(problem("info", gid, f"Map pin '{loc.get('name')}' is approximate", gj))
        if not g["pin"]:
            problems.append(problem("info", gid, "No location, so no pin on the map", gj))
        if not (d / "article.md").exists():
            problems.append(problem("info", gid, "No article.md yet", None))
        scout = g.get("scout")
        if scout is not None:
            if not isinstance(scout, dict):
                problems.append(problem("error", gid, "scout must be an object", gj))
            else:
                for m in SCOUT_METRICS:
                    entry = scout.get(m) if isinstance(scout.get(m), dict) else {}
                    score = entry.get("score")
                    if not isinstance(score, int) or isinstance(score, bool) or not 1 <= score <= 5:
                        problems.append(problem("warning", gid, f"scout.{m}.score must be a whole number from 1 to 5", gj))
                    elif not entry.get("note"):
                        problems.append(problem("info", gid, f"scout.{m} has no note saying why", gj))
                if not scout.get("summary"):
                    problems.append(problem("warning", gid, "scout has no summary paragraph", gj))

        photos = g.get("photos")
        if photos is not None and not isinstance(photos, list):
            problems.append(problem("error", gid, "photos must be a list", gj))
        for p in photos if isinstance(photos, list) else []:
            if not isinstance(p, dict) or not isinstance(p.get("file"), str) or not p["file"]:
                problems.append(problem("error", gid, f"Every photo needs a file: {str(p)[:60]}", gj))
                continue
            src = source_folder(gid) / p["file"]
            if not inside_sources(os.path.normpath(src)):
                problems.append(problem("error", gid, f"Photo '{p['file']}' is outside the Sources folder", gj))
            elif not src.is_file():
                problems.append(problem("error", gid, f"Photo not found: Sources/{gid}/{p['file']}", gj))
            elif src.suffix.lower() not in PHOTO_SUFFIXES:
                problems.append(problem("error", gid, f"Photo '{p['file']}' is not a picture this can publish "
                                                      f"({', '.join(sorted(PHOTO_SUFFIXES))})", gj))
            if not p.get("caption"):
                problems.append(problem("warning", gid, f"Photo '{p['file']}' has no caption", gj))
            if not p.get("credit") or not p.get("license"):
                problems.append(problem("warning", gid, f"Photo '{p['file']}' needs its credit and licence "
                                                        "before it is shown", gj))

        cites = sources_for(data, gid)
        for name in ("article.md", "notes.md", "group.json", "events.json"):
            text = cited_text(d / name)
            for key, raw in citations_in(text):
                if key is None:
                    problems.append(problem("error", gid, f"Cannot read the citation {raw}", rel(d / name)))
                elif key not in cites:
                    problems.append(problem("error", gid, f"{raw} cites '{key}', which is in no sources.json "
                                                          "(own, parent groups or library)", rel(d / name)))
            n = len(CN_RE.findall(text))
            if n:
                problems.append(problem("info", gid, f"{n} × [citation needed]", rel(d / name)))

        registered = set()
        sj = rel(d / "sources.json")
        for key, s in g["sources"].items():
            if not s.get("title"):
                problems.append(problem("warning", gid, f"Source '{key}' has no title", sj))
            if s.get("file"):
                if "_path" in s:
                    registered.add(os.path.normpath(s["_path"]))
                    if not s["fileExists"]:
                        problems.append(problem("error", gid, f"Source '{key}': file not found: Sources/{s['fileRel']}", sj))
            elif s.get("url"):
                problems.append(problem("info", gid, f"Source '{key}' has only a URL, no copy on this PC", sj))
            else:
                problems.append(problem("warning", gid, f"Source '{key}' has neither a file nor a URL", sj))
            for a in g["ancestors"]:
                if key in data["groups"][a]["sources"]:
                    problems.append(problem("info", gid, f"Source '{key}' hides the one in {a}", sj))
        for f in own_files(data, gid):
            if os.path.normpath(f) not in registered:
                problems.append(problem("info", gid, f"Not yet in sources.json: Sources/{rel(f, SOURCES)}", None))

        ej = rel(d / "events.json")
        seen = set()
        for e in g["events"]:
            eid = e.get("id")
            if not eid or not e.get("name"):
                problems.append(problem("error", gid, f"Every event needs an id and a name: {str(e)[:60]}", ej))
                continue
            if eid in seen:
                problems.append(problem("error", gid, f"Event id '{eid}' is used twice", ej))
            seen.add(eid)
            for o in e.get("dates", []):
                s, en = o.get("start", ""), o.get("end") or o.get("start", "")
                if not DATE_RE.match(s) or not DATE_RE.match(en):
                    problems.append(problem("error", gid, f"Event '{eid}': dates must be YYYY-MM-DD", ej))
                    continue
                try:
                    if date.fromisoformat(en) < date.fromisoformat(s):
                        problems.append(problem("error", gid, f"Event '{eid}': end {en} is before start {s}", ej))
                except ValueError:
                    problems.append(problem("error", gid, f"Event '{eid}': {s}/{en} is not a real date", ej))
                if o.get("status", "unverified") not in EVENT_STATUSES:
                    problems.append(problem("warning", gid, f"Event '{eid}': status must be one of "
                                                            f"{', '.join(EVENT_STATUSES)}", ej))
            months = e.get("months", [])
            if any(not isinstance(m, int) or not 1 <= m <= 12 for m in months):
                problems.append(problem("error", gid, f"Event '{eid}': months must be numbers 1 to 12", ej))
            if not e.get("dates") and not months and not e.get("recurrence"):
                problems.append(problem("warning", gid, f"Event '{eid}' has no dates, months or recurrence", ej))
    problems.extend(check_press(data))
    problems.extend(check_videos(data))
    order = {"error": 0, "warning": 1, "info": 2}
    problems.sort(key=lambda p: (order[p["level"]], p["group"] or "", p["message"]))
    return problems


MONTH_RE = re.compile(r"^\d{4}-\d{2}$")


def check_date(value, where, field, out, vid, month_ok=False):
    """A YYYY-MM-DD date, or with month_ok a whole month, YYYY-MM (a shoot not yet fixed to a day)."""
    month = month_ok and isinstance(value, str) and MONTH_RE.match(value)
    if not isinstance(value, str) or not (DATE_RE.match(value) or month):
        out.append(problem("error", vid, f"{field} must be a date, YYYY-MM-DD" + (" (or a month, YYYY-MM)" if month_ok else ""), where))
        return False
    try:
        date.fromisoformat(value + "-01" if month else value)
    except ValueError:
        out.append(problem("error", vid, f"{field} {value} is not a real date", where))
        return False
    return True


def check_videos(data):
    """Video plans: a known group, a known status, real dates, citations its group can make."""
    out = []
    for vid, v in sorted(data["videos"].items()):
        key = f"videos/{vid}"
        d = v["_dir"]
        vj = rel(d / "video.json")
        if v["group"] and v["group"] not in data["groups"]:
            out.append(problem("error", key, f"group '{v['group']}' has no folder under groups/", vj))
        elif not v["group"]:
            out.append(problem("info", key, "No group, so the plan can cite only the library", vj))
        if v["status"] not in VIDEO_STATUSES:
            out.append(problem("warning", key, f"status '{v['status']}' is not one of {', '.join(VIDEO_STATUSES)}", vj))
        shoot = v.get("shoot")
        if shoot is not None and not isinstance(shoot, dict):
            out.append(problem("error", key, 'shoot must be {"start": "YYYY-MM-DD", "end": "YYYY-MM-DD"}', vj))
        elif shoot and shoot.get("start"):
            ok = check_date(shoot["start"], vj, "shoot.start", out, key, month_ok=True)
            if shoot.get("end"):
                if check_date(shoot["end"], vj, "shoot.end", out, key, month_ok=True) and ok \
                        and shoot["end"] < shoot["start"]:
                    out.append(problem("error", key, f"shoot.end {shoot['end']} is before shoot.start", vj))
        elif v["status"] != "published":
            out.append(problem("info", key, "No shoot dates, so it sorts last among the upcoming videos", vj))
        if v.get("published"):
            check_date(v["published"], vj, "published", out, key)
        elif v["status"] == "published":
            out.append(problem("warning", key, "Published, but no published date to sort the past videos by", vj))
        thumb = v.get("thumbnail")
        if thumb:
            f = channel_file(thumb) if isinstance(thumb, str) else None
            if not f:
                out.append(problem("error", key, f"thumbnail must be a path inside {CHANNEL}", vj))
            elif not f.is_file():
                out.append(problem("error", key, f"Thumbnail not found: {thumb}", vj))
            elif f.suffix.lower() not in PHOTO_SUFFIXES:
                out.append(problem("error", key, f"Thumbnail '{thumb}' is not a picture this can publish", vj))
        cites = video_sources(data, v)
        for name in ("plan.md", "video.json"):
            text = cited_text(d / name)
            for k, raw in citations_in(text):
                if k is None:
                    out.append(problem("error", key, f"Cannot read the citation {raw}", rel(d / name)))
                elif k not in cites:
                    out.append(problem("error", key, f"{raw} cites '{k}', which the group '{v['group']}' cannot "
                                                     "(own, parent groups or library)", rel(d / name)))
            n = len(CN_RE.findall(text))
            if n:
                out.append(problem("info", key, f"{n} × [citation needed]", rel(d / name)))
        if not (d / "plan.md").exists():
            out.append(problem("info", key, "No plan.md yet", None))
    return out


def check_press(data):
    """The Press page: press.md cites its own sources or the library's, and every file is registered."""
    if not PRESS.exists():
        return []
    out = []
    cites = {**data["library"], **data["press"]}
    md = PRESS / "press.md"
    for key, raw in citations_in(cited_text(md)):
        if key is None:
            out.append(problem("error", "press", f"Cannot read the citation {raw}", rel(md)))
        elif key not in cites:
            out.append(problem("error", "press", f"{raw} cites '{key}', which is in neither press/sources.json "
                                                 "nor the library", rel(md)))
    registered = set()
    sj = rel(PRESS / "sources.json")
    for key, s in data["press"].items():
        if not s.get("title"):
            out.append(problem("warning", "press", f"Source '{key}' has no title", sj))
        if "_path" in s:
            registered.add(os.path.normpath(s["_path"]))
            if not s["fileExists"]:
                out.append(problem("error", "press", f"Source '{key}': file not found: Sources/{s['fileRel']}", sj))
    folder = source_folder("press")
    if folder.is_dir():
        for f in sorted(folder.rglob("*")):
            if f.is_file() and os.path.normpath(f) not in registered:
                out.append(problem("info", "press", f"Not yet in sources.json: Sources/{rel(f, SOURCES)}", None))
    return out


# ----------------------------------------------------------------------------- the payload

def public_source(s):
    """A source as the page sees it: no path on this PC beyond the one under Sources/."""
    return {k: v for k, v in s.items() if not k.startswith("_")}


def payload(data, problems, photos=None):
    """Everything the research site shows, as one JSON-able dict.

    `photos` is what seal_photos() returns: per group, the sealed blobs with
    their captions. Without it a group shows no pictures."""
    photos = photos or {}
    groups = {}
    for gid, g in data["groups"].items():
        d = g["_dir"]
        keys_by_file = {}
        for k, s in g["sources"].items():
            if "_path" in s:
                keys_by_file.setdefault(os.path.normpath(s["_path"]), []).append(k)
        cited = set()
        for name in ("article.md", "notes.md", "group.json", "events.json"):
            cited.update(k for k, _ in citations_in(cited_text(d / name)) if k)
        files = []
        for f in own_files(data, gid):
            keys = keys_by_file.get(os.path.normpath(f), [])
            files.append({"name": rel(f, source_folder(gid)), "path": rel(f, SOURCES), "size": f.stat().st_size,
                          "kind": file_kind(f), "keys": keys, "cited": any(k in cited for k in keys)})
        groups[gid] = {
            **{k: v for k, v in g.items() if not k.startswith("_") and k != "sources"},
            "sources": {k: public_source(s) for k, s in g["sources"].items()},
            "article": read_text(d / "article.md") or "",
            "notes": read_text(d / "notes.md"),
            "files": files,
            "photos": photos.get(gid, []),
        }
    return {
        "format": 1,
        "sealed": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sourcesDir": "~/" + rel(SOURCES, Path.home()) if inside_home(SOURCES) else str(SOURCES),
        "regions": data["regions"],
        "provinces": data["provinces"],
        "library": {k: public_source(s) for k, s in data["library"].items()},
        "groups": groups,
        "press": {"article": read_text(PRESS / "press.md") or "",
                  "sources": {k: public_source(s) for k, s in data["press"].items()}},
        "videos": {vid: {**{k: x for k, x in v.items() if not k.startswith("_") and k != "thumbnail"},
                         "plan": read_text(v["_dir"] / "plan.md") or "",
                         "thumbnail": photos.get(f"videos/{vid}", [None])[0]}
                   for vid, v in data["videos"].items()},
        "problems": problems,
    }


def inside_home(path):
    home = os.path.normpath(Path.home())
    return os.path.normpath(path).startswith(home + os.sep)


# ----------------------------------------------------------------------------- sealing

def read_code():
    """DIALOG_KEY, from the environment or .dev.vars (gitignored).

    Never the ZQuidZ passcode: this blob is in a public repo for good, so it is
    a permanent offline guessing target, and the code it is sealed under must
    open nothing else. Lose .dev.vars and the research can be sealed under a
    new code (`seal --new-code`); every device then asks for it once."""
    code, source = os.environ.get("DIALOG_KEY"), "$DIALOG_KEY"
    if not code and DEV_VARS.exists():
        found = re.search(r"^\s*DIALOG_KEY\s*=\s*['\"]?([^'\"\r\n]+)", DEV_VARS.read_text(), re.MULTILINE)
        if found:
            code, source = found.group(1).strip(), ".dev.vars"
    if not code:
        from getpass import getpass
        code, source = getpass("Dialog passcode (DIALOG_KEY): "), "the keyboard"
    code = code.strip()
    if len(code) < 12:
        sys.exit(f"that passcode is {len(code)} characters, too short to be the real one. Nothing sealed.")
    print(f"  passcode from {source} ({len(code)} characters)")
    return code


def audit(data):
    """Nothing under site/ may carry the research in plain text.

    The whole public site, not only the research app: the landing page is
    served from the same repo. Group names of five letters or more, and video
    titles, looked for as whole words in every file that is not a sealed blob.
    Names are not secrets, but a name in a comment or a placeholder is how the
    rest follows it out, and every such leak is silent: the page still works."""
    watched = {g["name"] for g in data["groups"].values() if len(g["name"]) >= 5}
    watched |= {v["title"] for v in data["videos"].values() if len(v["title"]) >= 5}
    leaks = []
    for path in sorted(PUBLIC.rglob("*")):
        if not path.is_file() or path.suffix in (".bin", ".woff2", ".png", ".webp", ".jpg"):
            continue
        try:
            body = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        for name in watched:
            if re.search(rf"(?<![\w-]){re.escape(name)}(?![\w-])", body, re.I):
                leaks.append(f"{path.relative_to(REPO)} contains {name!r}")
    if leaks:
        sys.exit("SEALED, BUT site/ HAS PLAIN TEXT IN IT:\n  " + "\n  ".join(leaks)
                 + "\n\nRemove it. Everything under site/ is published to anyone who asks.")


def seal_photos(data, keys, blob_name, seal):
    """Every group's photos as sealed WebP blobs; returns ({gid: [photo]}, names, newly sealed).

    The label is the ORIGINAL's hash, so an unchanged picture keeps its name and
    its file (no new bytes to commit or deploy), and a replaced one gets a new
    name, which is also what keeps the service worker's held copy honest: it
    holds sealed things for good, by name. Pillow copies no metadata unless
    asked, so GPS and camera tags never reach the WebP; the orientation tag is
    applied to the pixels first or a portrait would come out on its side."""
    import hashlib
    import io

    from PIL import Image, ImageOps

    out, names, fresh = {}, set(), 0
    ENC.mkdir(parents=True, exist_ok=True)
    wanted = []  # (owner, original, the photo's words)
    for gid, g in sorted(data["groups"].items()):
        photos = g.get("photos")
        for p in photos if isinstance(photos, list) else []:
            if not isinstance(p, dict) or not isinstance(p.get("file"), str):
                continue
            src = source_folder(gid) / p["file"]
            if not inside_sources(os.path.normpath(src)) or not src.is_file() \
                    or src.suffix.lower() not in PHOTO_SUFFIXES:
                continue  # check() has already said why
            wanted.append((gid, src, p))
    for vid, v in sorted(data.get("videos", {}).items()):
        src = channel_file(v["thumbnail"]) if isinstance(v.get("thumbnail"), str) else None
        if src and src.is_file() and src.suffix.lower() in PHOTO_SUFFIXES:
            wanted.append((f"videos/{vid}", src, {"alt": f"Thumbnail for {v['title']}"}))
    for gid, src, p in wanted:
        digest = hashlib.sha256(src.read_bytes()).hexdigest()
        name = blob_name(keys["name"], PHOTO_LABEL + digest)
        image = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
        image.thumbnail((PHOTO_EDGE, PHOTO_EDGE), Image.LANCZOS)
        target = ENC / f"{name}.bin"
        if not target.exists():
            buf = io.BytesIO()
            image.save(buf, "WEBP", quality=PHOTO_QUALITY, method=6)
            target.write_bytes(seal(keys["enc"], buf.getvalue()))
            fresh += 1
        names.add(name)
        out.setdefault(gid, []).append({
            "blob": name, "w": image.width, "h": image.height,
            "caption": p.get("caption", ""), "alt": p.get("alt", ""),
            "credit": p.get("credit", ""), "license": p.get("license", ""),
            "file": rel(src, SOURCES) if inside_sources(os.path.normpath(src)) else rel(src, CHANNEL),
        })
    return out, names, fresh


def cmd_seal(args):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from seal import blob_name, keys_for, new_key, read_salt, seal, write_lock  # needs cryptography

    data = load_all()
    problems = check(data)
    errors = [p for p in problems if p["level"] == "error"]
    if errors and not args.force:
        for p in errors:
            print(f"ERROR    {p['file'] or p['group']}: {p['message']}")
        sys.exit(f"{len(errors)} errors: fix them (or --force) before sealing")

    if args.new_code:
        code = new_key()
        DEV_VARS.write_text(f"DIALOG_KEY={code}\n", encoding="utf-8")
        DEV_VARS.chmod(0o600)
        if LOCK_FILE.exists():
            LOCK_FILE.unlink()  # a new code gets a new salt too
        print(f"  new passcode written to {DEV_VARS.name}: {code}")
    else:
        code = read_code()
    salt = read_salt(LOCK_FILE)
    keys = keys_for(code, salt)
    photos, photo_names, fresh_photos = seal_photos(data, keys, blob_name, seal)
    body = payload(data, problems, photos)
    name = blob_name(keys["name"], LABEL)
    target = ENC / f"{name}.bin"

    # The same research sealed again keeps the file it has: a fresh IV would
    # otherwise make every run a change to commit and deploy.
    old = None
    if target.exists():
        try:
            from cryptography.hazmat.primitives.ciphers.aead import AESGCM
            raw = target.read_bytes()
            old = json.loads(AESGCM(keys["enc"]).decrypt(raw[:12], raw[12:], None))
        except Exception:  # noqa: BLE001 — an old blob that will not open is simply replaced
            old = None
    unchanged = old is not None and {**old, "sealed": None} == {**body, "sealed": None}
    if unchanged:
        body = old
    blob = json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode()

    ENC.mkdir(parents=True, exist_ok=True)
    if not unchanged:
        target.write_bytes(seal(keys["enc"], blob))
    stale = [f for f in ENC.glob("*.bin") if f.stem != name and f.stem not in photo_names]
    for f in stale:
        f.unlink()
    write_lock(LOCK_FILE, salt, "research.py", noun="Dialog passcode")
    audit(data)

    counts = {lvl: sum(1 for p in problems if p["level"] == lvl) for lvl in ("error", "warning", "info")}
    print(f"  {len(body['groups'])} groups · {len(body['videos'])} video plans · "
          f"{sum(len(g['events']) for g in body['groups'].values())} events · "
          f"{counts['error']} errors, {counts['warning']} warnings, {counts['info']} notes")
    print(f"  {'unchanged' if unchanged else 'sealed'} {len(blob):,} bytes → site/research/enc/{name}.bin")
    if photo_names:
        print(f"  {len(photo_names)} photo(s) sealed as WebP, {fresh_photos} new")
    if stale:
        print(f"  removed {len(stale)} stale blob(s)")
    print("  next: commit and push this repo (GitHub Pages publishes site/); and commit the text repo")


# ----------------------------------------------------------------------------- the sources server

def safe_source_path(relpath):
    """A path inside the Sources folder, or None."""
    relpath = urllib.parse.unquote(relpath or "").lstrip("/")
    full = os.path.normpath(os.path.join(SOURCES, relpath))
    return Path(full) if inside_sources(full) else None


def open_on_pc(path, reveal=False):
    path = Path(path)
    if reveal:
        try:
            subprocess.run(["dbus-send", "--session", "--dest=org.freedesktop.FileManager1", "--type=method_call",
                            "/org/freedesktop/FileManager1", "org.freedesktop.FileManager1.ShowItems",
                            f"array:string:{path.as_uri()}", "string:"], check=True, timeout=5,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return
        except (OSError, subprocess.SubprocessError):
            path = path.parent if path.is_file() else path
    elif path.is_file() and (path.suffix.lower() in NEVER_OPEN or os.access(path, os.X_OK)):
        raise PermissionError("This file could run a program, so it is only shown in its folder.")
    subprocess.Popen(["xdg-open", str(path)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     start_new_session=True)


PAGE_CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; "
            "base-uri 'none'; form-action 'none'; frame-ancestors 'none'")

PAGE_CSS = """
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f3ede1; color: #2a231c;
       font: 16px/1.5 "Adwaita Sans", Cantarell, "Noto Sans", system-ui, sans-serif; }
main { width: min(560px, calc(100vw - 32px)); padding: 24px 26px; border-radius: 14px; background: #fffcf5;
       box-shadow: 0 1px 2px rgba(60,40,20,.08), 0 8px 24px rgba(60,40,20,.10); }
h1 { margin: 0 0 4px; font: 600 24px/1.2 Fraunces, Georgia, serif; color: #5a3a22; word-break: break-word; }
p { margin: 0 0 14px; color: #6f6455; }
code { font: 13px/1.4 ui-monospace, monospace; word-break: break-all; }
.row { display: flex; flex-wrap: wrap; gap: 8px; }
a, button { display: inline-flex; padding: 8px 15px; border: 1px solid #e0d4bf; border-radius: 8px; background: #fffcf5;
            color: #2a231c; font: 500 14px/1.3 inherit; text-decoration: none; cursor: pointer; }
a:hover, button:hover { border-color: #8b5e34; }
.primary { background: #2f5a3c; border-color: #2f5a3c; color: #fffcf5; }
#said:empty { display: none; }
#said { margin: 14px 0 0; color: #2f5a3c; font-weight: 600; }
"""

PAGE_JS = """
for (const b of document.querySelectorAll('button[data-action]')) {
  b.addEventListener('click', async () => {
    const said = document.getElementById('said');
    try {
      const r = await fetch('/api/open', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DD': '1' },
        body: JSON.stringify({ path: b.dataset.path, action: b.dataset.action }) });
      const data = await r.json().catch(() => ({}));
      said.textContent = r.ok ? (b.dataset.action === 'reveal' ? 'Shown in Files.' : 'Opening on this PC.') : (data.error || 'That did not work.');
    } catch (e) { said.textContent = String(e); }
  });
}
"""


def esc(s):
    return (str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;").replace("'", "&#39;"))


class Handler(BaseHTTPRequestHandler):
    server_version = "DialogResearchSources/1"

    def log_message(self, fmt, *args):
        if os.environ.get("DD_LOG"):
            super().log_message(fmt, *args)

    def names(self):
        port = self.server.server_address[1]
        return (f"127.0.0.1:{port}", f"localhost:{port}")

    def host_ok(self):
        return self.headers.get("Host") in self.names()

    def origin_ok(self):
        return self.headers.get("Origin") in tuple(f"http://{n}" for n in self.names())

    def send_body(self, body, status, ctype, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_json(self, obj, status=200):
        self.send_body(json.dumps(obj).encode(), status, "application/json; charset=utf-8")

    def send_page(self, title, inner, status=200):
        page = (f'<!doctype html><html lang="en"><head><meta charset="utf-8">'
                f'<meta name="viewport" content="width=device-width, initial-scale=1">'
                f'<meta name="robots" content="noindex"><title>{esc(title)}</title>'
                f'<link rel="stylesheet" href="/page.css"></head><body><main>{inner}</main>'
                f'<script src="/page.js"></script></body></html>')
        self.send_body(page.encode(), status, "text/html; charset=utf-8",
                       {"Content-Security-Policy": PAGE_CSP, "X-Frame-Options": "DENY"})

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.host_ok():
            return self.send_body(b"Forbidden", 403, "text/plain")
        url = urllib.parse.urlsplit(self.path)
        path = urllib.parse.unquote(url.path)
        query = urllib.parse.parse_qs(url.query)
        try:
            if path == "/page.css":
                return self.send_body(PAGE_CSS.encode(), 200, "text/css; charset=utf-8")
            if path == "/page.js":
                return self.send_body(PAGE_JS.encode(), 200, "text/javascript; charset=utf-8")
            if path == "/":
                return self.send_page("Dialog Research sources", (
                    "<h1>Dialog Research sources</h1><p>This server opens the research's source files on this PC "
                    f"for Dialog Research. It serves <code>{esc(SOURCES)}</code> and nothing else.</p>"
                    f'<div class="row"><a class="primary" href="{SITE_URL}">Open Dialog Research</a></div>'))
            if path.startswith("/files/"):
                p = safe_source_path(path[len("/files/"):])
                if not p or not p.is_file():
                    return self.send_page("Not on this PC", "<h1>Not on this PC</h1><p>There is no file "
                                          f"<code>Sources/{esc(path[len('/files/'):])}</code>.</p>", 404)
                return self.send_file(p)
            if path == "/pc":
                return self.send_actions(query.get("path", [""])[0])
            return self.send_body(b"Not found", 404, "text/plain")
        except (BrokenPipeError, ConnectionResetError):
            pass

    def send_actions(self, relpath):
        """A file's or folder's own page, with Open and Show in folder. A page and not a GET that
        acts, so another website linking here can show a file at most, never open one."""
        p = safe_source_path(relpath)
        if not p or not p.exists():
            return self.send_page("Not on this PC", f"<h1>Not on this PC</h1><p><code>Sources/{esc(relpath)}</code> "
                                  "is not there.</p>", 404)
        r = esc(rel(p, SOURCES)) if p != SOURCES else ""
        title = p.name if p != SOURCES else "Sources"
        if p.is_dir():
            buttons = (f'<button class="primary" type="button" data-action="open" data-path="{r}">Open the folder</button>')
        else:
            view = urllib.parse.quote(rel(p, SOURCES))
            buttons = (f'<a href="/files/{view}">View</a>'
                       f'<button class="primary" type="button" data-action="open" data-path="{r}">Open in its app</button>'
                       f'<button type="button" data-action="reveal" data-path="{r}">Show in folder</button>')
        self.send_page(title, f"<h1>{esc(title)}</h1><p><code>{esc(p)}</code></p>"
                              f'<div class="row">{buttons}</div><p id="said"></p>')

    def do_POST(self):
        if not self.host_ok() or not self.origin_ok() or self.headers.get("X-DD") != "1":
            return self.send_json({"error": "Forbidden"}, 403)
        length = int(self.headers.get("Content-Length") or 0)
        if length > 10_000:
            return self.send_json({"error": "Too large"}, 413)
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            return self.send_json({"error": "Bad JSON"}, 400)
        if urllib.parse.urlsplit(self.path).path != "/api/open":
            return self.send_json({"error": "Not found"}, 404)
        p = safe_source_path(body.get("path", ""))
        if not p or not p.exists():
            return self.send_json({"error": "Not found"}, 404)
        try:
            open_on_pc(p, reveal=body.get("action") == "reveal")
        except PermissionError as e:
            return self.send_json({"error": str(e)}, 403)
        return self.send_json({"ok": True})

    def send_file(self, p):
        size = p.stat().st_size
        ctype = TYPES.get(p.suffix.lower()) or mimetypes.guess_type(str(p))[0] or "application/octet-stream"
        start, end, status = 0, size - 1, 200
        rng = self.headers.get("Range")
        if rng and size:
            m = re.match(r"bytes=(\d*)-(\d*)$", rng.strip())
            if m and (m.group(1) or m.group(2)):
                if m.group(1):
                    start = int(m.group(1))
                    end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
                else:
                    start = max(0, size - int(m.group(2)))
                if start > end or start >= size:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                status = 206
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(end - start + 1 if size else 0))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        if ctype.startswith(SANDBOXED):
            # A saved web page cannot run its scripts here, and cannot reach /api/open.
            self.send_header("Content-Security-Policy", "sandbox allow-popups allow-popups-to-escape-sandbox")
        self.end_headers()
        if self.command == "HEAD" or not size:
            return
        with open(p, "rb") as f:
            f.seek(start)
            left = end - start + 1
            while left > 0:
                chunk = f.read(min(1 << 20, left))
                if not chunk:
                    break
                self.wfile.write(chunk)
                left -= len(chunk)


def cmd_serve(args):
    SOURCES.mkdir(parents=True, exist_ok=True)
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError as e:
        sys.exit(f"Cannot use port {args.port}: {e}. Is it already running (systemctl --user status "
                 "dialog-research-sources)?")
    server.daemon_threads = True
    print(f"Dialog Research sources: http://127.0.0.1:{args.port}/ serving {SOURCES}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


# ----------------------------------------------------------------------------- command line

def cmd_check(args):
    problems = check()
    counts = {lvl: [p for p in problems if p["level"] == lvl] for lvl in ("error", "warning", "info")}
    for lvl in ("error", "warning", "info"):
        if lvl == "info" and not args.all:
            continue
        for p in counts[lvl]:
            where = p["file"] or (f"groups/{p['group']}" if p["group"] else "")
            print(f"{lvl.upper():8} {where}: {p['message']}")
    print(f"\n{len(counts['error'])} errors, {len(counts['warning'])} warnings, {len(counts['info'])} notes"
          + ("" if args.all else " (add --all to list the notes)"))
    return 1 if counts["error"] else 0


def cmd_new(args):
    gid = args.id.strip("/").lower()
    if not re.match(r"^[a-z0-9][a-z0-9\-]*(/[a-z0-9][a-z0-9\-]*)*$", gid) or gid.split("/")[0] in ("library", "press", "videos"):
        sys.exit("Use lowercase letters, digits and hyphens, with / for subgroups, e.g. group/subgroup")
    folder = GROUPS / gid
    if (folder / "group.json").exists():
        sys.exit(f"{rel(folder)} already exists")
    folder.mkdir(parents=True, exist_ok=True)
    for f in TEMPLATE.iterdir():
        if f.is_file():
            (folder / f.name).write_text(f.read_text(encoding="utf-8").replace("{{NAME}}", args.name), encoding="utf-8")
    source_folder(gid).mkdir(parents=True, exist_ok=True)
    parent = next((p.as_posix() for p in Path(gid).parents
                   if p.as_posix() != "." and (GROUPS / p / "group.json").exists()), None)
    print(f"Made {rel(folder, DATA.parent)}" + (f" (a subgroup of {parent})" if parent else ""))
    print(f"Its files go in {source_folder(gid)}")
    print("Next: fill in group.json (provinces, locations), then seal.")


def cmd_video(args):
    vid = args.id.strip("/").lower()
    if not re.match(r"^[a-z0-9][a-z0-9\-]*$", vid):
        sys.exit("Use lowercase letters, digits and hyphens, e.g. my-next-video")
    folder = VIDEOS / vid
    if (folder / "video.json").exists():
        sys.exit(f"{rel(folder)} already exists")
    if args.group and not (GROUPS / args.group / "group.json").exists():
        sys.exit(f"There is no group '{args.group}' (no groups/{args.group}/group.json)")
    folder.mkdir(parents=True, exist_ok=True)
    for f in VIDEO_TEMPLATE.iterdir():
        if f.is_file():
            text = f.read_text(encoding="utf-8").replace("{{TITLE}}", args.title).replace("{{GROUP}}", args.group or "")
            (folder / f.name).write_text(text, encoding="utf-8")
    print(f"Made {rel(folder, DATA.parent)}: fill in video.json (shoot dates, status), write plan.md, then seal.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check", help="check the research for problems")
    c.add_argument("--all", action="store_true", help="also list notes (info)")
    n = sub.add_parser("new", help="make a group folder")
    n.add_argument("id", help="folder id, e.g. group/subgroup")
    n.add_argument("name", help='display name, e.g. "The Group"')
    w = sub.add_parser("video", help="make a video plan folder")
    w.add_argument("id", help="folder id, e.g. my-next-video")
    w.add_argument("title", help='working title, e.g. "My Next Video"')
    w.add_argument("--group", help="the group whose sources the plan cites, e.g. group/subgroup")
    s = sub.add_parser("seal", help="check, then seal into site/research/enc/")
    s.add_argument("--force", action="store_true", help="seal even with errors")
    s.add_argument("--new-code", action="store_true", help="make a new passcode (and salt), write it to .dev.vars")
    v = sub.add_parser("serve", help="the sources server on this PC")
    v.add_argument("--port", type=int, default=int(os.environ.get("DD_PORT", DEFAULT_PORT)))
    args = ap.parse_args()
    return {"check": cmd_check, "new": cmd_new, "video": cmd_video, "seal": cmd_seal,
            "serve": cmd_serve}[args.cmd](args) or 0


if __name__ == "__main__":
    sys.exit(main())
