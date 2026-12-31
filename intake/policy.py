"""Input validation independent of any HTTP or persistence layer."""
import base64
import binascii
import hashlib
import io
import json
import math
import re
import struct
import uuid
import zlib
from datetime import datetime, timedelta, timezone
from pathlib import Path

from PIL import Image

CATEGORIES = frozenset(
    [f"S{i:02d}" for i in range(1, 9)]
    + [f"R{i:02d}" for i in range(1, 8)]
    + [f"E{i:02d}" for i in range(1, 7)]
)
TEXT_ONLY = frozenset({"S01", "S05", "S06", "S07", "S08"})
MAX_IMAGE = 4 * 1024 * 1024
MAX_BODY = 6 * 1024 * 1024
HEX64 = re.compile(r"[a-f0-9]{64}")
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
PNG_CHUNKS = {b"IHDR", b"PLTE", b"IDAT", b"IEND", b"tRNS",
              b"sRGB", b"gAMA", b"cHRM", b"pHYs", b"cICP", b"sBIT", b"bKGD"}
Image.MAX_IMAGE_PIXELS = 1600 * 1600


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False).encode("utf-8")


def report_id(value):
    require(isinstance(value, str), "Invalid report reference")
    require(str(uuid.UUID(value)) == value and uuid.UUID(value).version == 4,
            "Invalid report reference")
    return value


def receipt_secret(value):
    require(isinstance(value, str) and HEX64.fullmatch(value), "Invalid tracking code")
    return value


def finite_number(value):
    return type(value) in (int, float) and math.isfinite(value)


def point(value):
    require(isinstance(value, list) and len(value) == 2 and all(map(finite_number, value)),
            "Invalid coordinates")
    lon, lat = value
    require(-180 <= lon <= 180 and -90 <= lat <= 90, "Invalid coordinates")
    return value


def polygons(feature):
    geometry = feature["geometry"]
    require(geometry["type"] in {"Polygon", "MultiPolygon"}, "Expected electoral polygon")
    return [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]


def load_boundary(path):
    source = Path(path)
    require(source.is_file() and source.stat().st_size <= 30 * 1024 * 1024,
            "Provide the verified electoral GeoJSON")
    raw = json.loads(source.read_text(encoding="utf-8"))
    require(raw.get("type") == "FeatureCollection", "Expected FeatureCollection")
    matches = []
    for feature in raw["features"]:
        p = feature.get("properties") or {}
        ids = [p.get("ward_no"), p.get("WARD_NO"), (p.get("source_properties") or {}).get("WARD_NO")]
        ids = [str(i) for i in ids if i is not None]
        if "60" in ids:
            require(all(i == "60" for i in ids), "Conflicting ward identifiers")
            matches.append(feature)
    require(len(matches) == 1, "Expected one Ward 60 feature")
    ward = matches[0]
    p = ward["properties"]
    require(not p.get("synthetic") and p.get("dataset_id") == "mumbai_electoral_2025_pdf"
            and p.get("boundary_vintage") == "2025-10-03" and p.get("geometry_valid") is True,
            "Expected verified October 2025 electoral data")
    positions = []
    for polygon in polygons(ward):
        require(polygon, "Empty polygon")
        for ring in polygon:
            require(4 <= len(ring) <= 100000 and ring[0] == ring[-1], "Invalid ring")
            positions.extend(point(position) for position in ring)
    require(positions and all(72.81 < lon < 72.84 and 19.12 < lat < 19.16
                              for lon, lat in positions), "Unexpected Ward 60 extent")
    return ward


def ring_membership(p, ring):
    x, y = p
    inside = False
    for a, b in zip(ring, ring[1:]):
        ax, ay = a
        bx, by = b
        dx, dy = bx - ax, by - ay
        t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy or 1)))
        if math.hypot(x - ax - t * dx, y - ay - t * dy) < 1e-10:
            return "boundary"
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            inside = not inside
    return "inside" if inside else "outside"


def within_ward(p, ward):
    for polygon in polygons(ward):
        outer = ring_membership(p, polygon[0])
        if outer == "boundary":
            return True
        if outer != "inside":
            continue
        holes = [ring_membership(p, ring) for ring in polygon[1:]]
        if "boundary" in holes or "inside" not in holes:
            return True
    return False


def validate_png(raw):
    """Reject metadata, animation, extra bytes, bad checksums and oversized images.

    This is a format check, not a guarantee that pixels are anonymous.
    """
    require(0 < len(raw) <= MAX_IMAGE and raw.startswith(PNG_MAGIC), "Invalid PNG evidence")
    cursor = len(PNG_MAGIC)
    first = True
    pixels = False
    ended = False
    while cursor < len(raw):
        require(cursor + 12 <= len(raw), "Invalid PNG chunk")
        length, kind = struct.unpack_from(">I4s", raw, cursor)
        end = cursor + 12 + length
        require(end <= len(raw) and kind in PNG_CHUNKS, "PNG contains unsupported metadata")
        body = raw[cursor + 8:end - 4]
        crc = struct.unpack_from(">I", raw, end - 4)[0]
        require(zlib.crc32(kind + body) & 0xffffffff == crc, "Corrupt PNG")
        if first:
            require(kind == b"IHDR" and length == 13, "Invalid PNG header")
            width, height = struct.unpack_from(">II", body)
            require(0 < width <= 1600 and 0 < height <= 1600, "Image dimensions too large")
            first = False
        else:
            require(kind != b"IHDR", "Duplicate PNG header")
        if kind == b"IDAT":
            pixels = True
        if kind == b"IEND":
            require(length == 0 and end == len(raw) and pixels, "Invalid PNG ending")
            ended = True
            break
        cursor = end
    require(ended, "Incomplete PNG")
    try:
        with Image.open(io.BytesIO(raw)) as image:
            require(image.format == "PNG" and getattr(image, "n_frames", 1) == 1,
                    "Static PNG required")
            image.verify()
        with Image.open(io.BytesIO(raw)) as image:
            image.load()
    except (OSError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValueError("Invalid PNG pixels") from exc


def validate_image(image, category):
    if image is None:
        return None
    require(category not in TEXT_ONLY, "This category permits text only")
    require(isinstance(image, dict) and set(image) == {"mime", "sha256", "data", "approved"},
            "Invalid evidence envelope")
    require(image["mime"] == "image/png" and image["approved"] is True,
            "Explicit derivative approval required")
    require(isinstance(image["data"], str) and len(image["data"]) <= 4 * ((MAX_IMAGE + 2) // 3),
            "Evidence exceeds 4 MiB")
    try:
        raw = base64.b64decode(image["data"], validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("Invalid evidence encoding") from exc
    require(digest(raw) == image["sha256"], "Evidence checksum mismatch")
    validate_png(raw)
    return image


def validate_submission(value, ward):
    keys = {"schema", "report_id", "receipt_secret", "category", "location",
            "observed_at", "condition", "note", "image", "privacy_confirmed"}
    require(isinstance(value, dict) and set(value) == keys, "Unexpected report fields")
    require(value["schema"] == "cimumw60.public-report.v1", "Invalid schema")
    report_id(value["report_id"])
    receipt_secret(value["receipt_secret"])
    require(isinstance(value["category"], str) and value["category"] in CATEGORIES,
            "Choose a civic category")
    location = point(value["location"])
    require(within_ward(location, ward), "Choose a point within the Ward 60 boundary")
    require(isinstance(value["observed_at"], str) and len(value["observed_at"]) <= 40,
            "Invalid observation time")
    try:
        observed = datetime.fromisoformat(value["observed_at"].replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("Invalid observation time") from exc
    now = datetime.now(timezone.utc)
    require(observed.tzinfo is not None and now - timedelta(days=90) <= observed <= now + timedelta(minutes=5),
            "Choose a recent observation time, not a future time")
    require(value["condition"] in ("present", "uncertain"), "Invalid observation condition")
    require(isinstance(value["note"], str) and 5 <= len(value["note"].strip()) <= 1000
            and "\x00" not in value["note"], "Enter a short description")
    require(value["privacy_confirmed"] is True, "Confirm the privacy notice")
    validate_image(value["image"], value["category"])
    # Never retain a tracking secret or any request transport metadata.
    return {key: item for key, item in value.items() if key != "receipt_secret"}
