"""Convert a small, extracted OSM XML file to the application's raw JSON contract.

Preserve the OSM IDs and geometry needed by the map. Do not copy contributor
metadata (names, user IDs or changesets) into the public snapshot.
"""
import argparse
import json
from pathlib import Path
import xml.etree.ElementTree as ET

TAGS = {
    "highway", "building", "building:part", "building:levels", "height",
    "building:height", "min_height", "building:min_level", "building:material", "building:colour", "building:color",
    "roof:shape", "roof:height", "roof:levels", "roof:orientation", "roof:direction", "roof:material", "roof:colour", "roof:color",
    "width", "width:carriageway", "lanes", "oneway", "junction", "bridge", "tunnel", "covered", "layer", "area:highway", "construction",
    "landuse", "leisure", "natural", "wetland", "waterway",
    "barrier", "amenity", "shop", "area", "type", "name", "name:en", "alt_name", "official_name", "loc_name",
    "tourism", "historic", "public_transport", "railway", "place", "leaf_type", "leaf_cycle", "species",
    "species:en", "genus", "diameter_crown", "circumference", "ref", "surface",
}


def convert(source, destination, timestamp):
    elements = []
    for _, item in ET.iterparse(source, events=("end",)):
        if item.tag not in {"node", "way", "relation"}:
            continue

        element = {"type": item.tag, "id": int(item.attrib["id"])}
        if item.tag == "node":
            element["lat"] = float(item.attrib["lat"])
            element["lon"] = float(item.attrib["lon"])
        elif item.tag == "way":
            element["nodes"] = [int(node.attrib["ref"]) for node in item.findall("nd")]
        else:
            element["members"] = [
                {
                    "type": member.attrib["type"],
                    "ref": int(member.attrib["ref"]),
                    "role": member.attrib.get("role", ""),
                }
                for member in item.findall("member")
            ]

        tags = {
            tag.attrib["k"]: tag.attrib["v"]
            for tag in item.findall("tag")
            if tag.attrib["k"] in TAGS
        }
        if tags:
            element["tags"] = tags

        elements.append(element)
        if len(elements) > 300000:
            raise ValueError("OSM extract exceeds the application element budget")
        item.clear()

    value = {
        "version": 0.6,
        "generator": "CIMUMW60 bounded OSM extract",
        "osm3s": {"timestamp_osm_base": timestamp or None},
        "elements": elements,
    }
    Path(destination).write_text(
        json.dumps(value, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source")
    parser.add_argument("destination")
    parser.add_argument("--timestamp", default="")
    args = parser.parse_args()
    convert(args.source, args.destination, args.timestamp)
