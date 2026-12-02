#!/usr/bin/env python3
"""
Reusable GIS Data Acquisition Script for VANGUARD Real-World City Sections.
Fetches:
  1. OpenStreetMap vector layers (buildings, roads, waterways, railways, POIs, landuse) via Overpass API (ODbL 1.0)
  2. Copernicus GLO-30 DEM (30m DSM) via AWS Open Data COG windowed read (Copernicus DEM License)
  3. Local MIMU reference PDF inventory
Records complete provenance, timestamps, URLs, CRS metadata, and licenses.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import pathlib
import sys
import time
from typing import Any

import requests
import rasterio
from rasterio.windows import from_bounds

PROVISIONAL_ENVELOPE = {
    "north": 17.365,
    "south": 17.310,
    "west": 96.475,
    "east": 96.515,
}

OVERPASS_ENDPOINTS = [
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]

COPERNICUS_GLO30_COG_URL = (
    "https://copernicus-dem-30m.s3.amazonaws.com/"
    "Copernicus_DSM_COG_10_N17_00_E096_00_DEM/"
    "Copernicus_DSM_COG_10_N17_00_E096_00_DEM.tif"
)


def query_overpass(ql: str, label: str, timeout_sec: int = 40) -> tuple[dict[str, Any], str]:
    headers = {
        "User-Agent": "VanguardGisPipeline/1.0 (Bago City 3D Mapping; ODbL compliant)",
        "Accept": "application/json",
    }
    last_err: Exception | None = None
    for endpoint in OVERPASS_ENDPOINTS:
        try:
            print(f"[OSM] Fetching {label} via {endpoint}...", flush=True)
            resp = requests.post(
                endpoint,
                data={"data": ql},
                headers=headers,
                timeout=timeout_sec,
            )
            if resp.status_code == 200:
                data = resp.json()
                if "elements" in data:
                    print(f"[OSM] {label}: OK ({len(data['elements'])} elements)", flush=True)
                    return data, endpoint
            print(f"[OSM] {label}: HTTP {resp.status_code} from {endpoint}", flush=True)
            time.sleep(1.5)
        except Exception as exc:
            last_err = exc
            print(f"[OSM] {label}: error from {endpoint}: {exc}", flush=True)
            time.sleep(1.5)
    raise RuntimeError(f"Failed to acquire OSM {label} from all Overpass mirrors: {last_err}")


def fetch_copernicus_dem_window(
    south: float,
    west: float,
    north: float,
    east: float,
    out_tif: pathlib.Path,
) -> dict[str, Any]:
    # Add 0.006 deg (~650m) buffer so interpolation & terrain edge gradients stay artifact-free
    buf = 0.006
    b_west = west - buf
    b_south = south - buf
    b_east = east + buf
    b_north = north + buf
    print(f"[DEM] Windowed COG read from {COPERNICUS_GLO30_COG_URL}...", flush=True)

    with rasterio.Env(AWS_NO_SIGN_REQUEST="YES", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"):
        with rasterio.open(COPERNICUS_GLO30_COG_URL) as src:
            win = from_bounds(b_west, b_south, b_east, b_north, transform=src.transform)
            win = win.round_offsets().round_lengths()
            arr = src.read(1, window=win)
            transform = src.window_transform(win)
            profile = src.profile.copy()
            profile.update(
                {
                    "driver": "GTiff",
                    "height": arr.shape[0],
                    "width": arr.shape[1],
                    "transform": transform,
                    "count": 1,
                    "compress": "deflate",
                }
            )
            out_tif.parent.mkdir(parents=True, exist_ok=True)
            with rasterio.open(out_tif, "w", **profile) as dst:
                dst.write(arr, 1)

            meta = {
                "source_url": COPERNICUS_GLO30_COG_URL,
                "source_crs": str(src.crs),
                "width": int(arr.shape[1]),
                "height": int(arr.shape[0]),
                "min_elev_m": float(arr.min()),
                "max_elev_m": float(arr.max()),
                "mean_elev_m": float(arr.mean()),
                "bounds_wgs84": [b_west, b_south, b_east, b_north],
                "nodata": src.nodata,
            }
            print(
                f"[DEM] Saved {out_tif.name}: {arr.shape[1]}x{arr.shape[0]}, "
                f"elev {meta['min_elev_m']:.2f}m..{meta['max_elev_m']:.2f}m (CRS {meta['source_crs']})",
                flush=True,
            )
            return meta


def main() -> int:
    parser = argparse.ArgumentParser(description="Acquire live OSM + Copernicus GLO-30 DEM for a city section.")
    parser.add_argument("--section", default="bago_east")
    parser.add_argument("--south", type=float, default=PROVISIONAL_ENVELOPE["south"])
    parser.add_argument("--west", type=float, default=PROVISIONAL_ENVELOPE["west"])
    parser.add_argument("--north", type=float, default=PROVISIONAL_ENVELOPE["north"])
    parser.add_argument("--east", type=float, default=PROVISIONAL_ENVELOPE["east"])
    parser.add_argument("--skip-existing", action="store_true")
    args = parser.parse_args()

    repo_root = pathlib.Path(__file__).resolve().parents[2]
    raw_dir = repo_root / "data" / "gis" / args.section / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)

    bbox = f"{args.south},{args.west},{args.north},{args.east}"
    retrieved_at = dt.datetime.now(dt.timezone.utc).isoformat()

    queries = {
        "osm_buildings": f"""
[out:json][timeout:120];
(
  way["building"]({bbox});
  relation["building"]({bbox});
);
out body;
>;
out skel qt;
""".strip(),
        "osm_roads_rail": f"""
[out:json][timeout:90];
(
  way["highway"]({bbox});
  way["railway"]({bbox});
  way["bridge"]({bbox});
);
out body;
>;
out skel qt;
""".strip(),
        "osm_water_landuse": f"""
[out:json][timeout:30];
(
  way["waterway"]({bbox});
  way["natural"="water"]({bbox});
  way["water"]({bbox});
  way["landuse"~"residential|commercial|retail|industrial|religious|cemetery|grass|meadow|recreation_ground"]({bbox});
  way["leisure"~"park|pitch|garden|stadium|sports_centre"]({bbox});
);
out geom({bbox});
""".strip(),
        "osm_pois_places": f"""
[out:json][timeout:25];
(
  node["place"]({bbox});
  node["historic"]({bbox});
  way["historic"]({bbox});
  node["tourism"]({bbox});
  way["tourism"]({bbox});
  node["amenity"]({bbox});
  way["amenity"="place_of_worship"]({bbox});
  node["railway"="station"]({bbox});
  way["railway"="station"]({bbox});
);
out center tags;
""".strip(),
    }

    osm_meta: dict[str, Any] = {}
    for key, ql in queries.items():
        out_path = raw_dir / f"{key}.json"
        if args.skip_existing and out_path.exists() and out_path.stat().st_size > 200:
            existing = json.loads(out_path.read_text(encoding="utf-8"))
            osm_meta[key] = {
                "file": str(out_path.relative_to(repo_root)),
                "elements": len(existing.get("elements", [])),
                "reused_cached": True,
            }
            print(f"[OSM] Reused cached {out_path.name} ({osm_meta[key]['elements']} elements)", flush=True)
            continue
        data, endpoint = query_overpass(ql, key)
        out_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        osm_meta[key] = {
            "file": str(out_path.relative_to(repo_root)),
            "endpoint": endpoint,
            "elements": len(data.get("elements", [])),
            "bytes": out_path.stat().st_size,
            "retrieved_at_utc": retrieved_at,
        }
        time.sleep(1.5)

    dem_tif = raw_dir / f"copernicus_glo30_{args.section}.tif"
    if args.skip_existing and dem_tif.exists() and dem_tif.stat().st_size > 1000:
        with rasterio.open(dem_tif) as src:
            arr = src.read(1)
            dem_meta = {
                "file": str(dem_tif.relative_to(repo_root)),
                "source_url": COPERNICUS_GLO30_COG_URL,
                "source_crs": str(src.crs),
                "width": int(arr.shape[1]),
                "height": int(arr.shape[0]),
                "min_elev_m": float(arr.min()),
                "max_elev_m": float(arr.max()),
                "reused_cached": True,
            }
    else:
        dem_meta = fetch_copernicus_dem_window(args.south, args.west, args.north, args.east, dem_tif)
        dem_meta["file"] = str(dem_tif.relative_to(repo_root))
        dem_meta["retrieved_at_utc"] = retrieved_at

    mimu_pdfs = sorted(
        p.name for p in repo_root.glob("*Bago*MIMU*.pdf") if p.is_file()
    )

    provenance = {
        "section_id": args.section,
        "retrieved_at_utc": retrieved_at,
        "provisional_envelope_wgs84": {
            "south": args.south,
            "west": args.west,
            "north": args.north,
            "east": args.east,
        },
        "datasets": {
            "openstreetmap": {
                "license": "Open Database License (ODbL) 1.0",
                "attribution": "© OpenStreetMap contributors",
                "crs": "EPSG:4326",
                "layers": osm_meta,
            },
            "copernicus_dem_glo30": {
                "license": "Copernicus DEM — Global and European Digital Elevation Model (COP-DEM) Free & Open License (ESA / Airbus)",
                "attribution": "© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA",
                "meta": dem_meta,
            },
            "mimu_reference_maps": {
                "license": "Myanmar Information Management Unit (MIMU) — Non-commercial/attribution reference",
                "attribution": "Myanmar Information Management Unit (MIMU)",
                "local_files": mimu_pdfs,
            },
        },
    }
    prov_path = raw_dir / "provenance.json"
    prov_path.write_text(json.dumps(provenance, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[DONE] Acquisition complete. Provenance saved to {prov_path}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
