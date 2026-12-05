"""Download a small, local satellite tile pack covering mainland China.

The script is intentionally limited to zoom levels 3-8 so the repository does
not silently turn into a global imagery mirror. Review the imagery provider's
terms before publishing the downloaded files.
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
from math import asinh, floor, pi, tan, radians
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
TILE_ROOT = ROOT / "tiles"
URL = "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
WEST, SOUTH, EAST, NORTH = 73.0, 18.0, 135.0, 54.0
MIN_ZOOM, MAX_ZOOM = 3, 8


def tile_x(lon: float, zoom: int) -> int:
    return floor((lon + 180.0) / 360.0 * (2**zoom))


def tile_y(lat: float, zoom: int) -> int:
    value = asinh(tan(radians(lat)))
    return floor((1.0 - value / pi) / 2.0 * (2**zoom))


def tile_jobs():
    for zoom in range(MIN_ZOOM, MAX_ZOOM + 1):
        x0, x1 = tile_x(WEST, zoom) - 1, tile_x(EAST, zoom) + 1
        y0, y1 = tile_y(NORTH, zoom) - 1, tile_y(SOUTH, zoom) + 1
        limit = 2**zoom - 1
        for x in range(max(0, x0), min(limit, x1) + 1):
            for y in range(max(0, y0), min(limit, y1) + 1):
                yield zoom, x, y


def download(job):
    zoom, x, y = job
    destination = TILE_ROOT / str(zoom) / str(x) / f"{y}.jpg"
    if destination.exists() and destination.stat().st_size > 0:
        return "skip", destination
    destination.parent.mkdir(parents=True, exist_ok=True)
    request = Request(URL.format(z=zoom, x=x, y=y), headers={"User-Agent": "travel-atlas-local-map/0.1"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=30) as response:
                data = response.read()
            if not data:
                raise OSError("empty tile")
            destination.write_bytes(data)
            return "download", destination
        except (HTTPError, URLError, TimeoutError, OSError):
            if attempt == 2:
                return "failed", destination
    return "failed", destination


if __name__ == "__main__":
    jobs = list(tile_jobs())
    counts = {"download": 0, "skip": 0, "failed": 0}
    print(f"Preparing {len(jobs)} local satellite tiles (zoom {MIN_ZOOM}-{MAX_ZOOM})")
    with ThreadPoolExecutor(max_workers=8) as executor:
        futures = [executor.submit(download, job) for job in jobs]
        for index, future in enumerate(as_completed(futures), start=1):
            result, destination = future.result()
            counts[result] += 1
            if result == "failed":
                print(f"FAILED {destination}")
            if index % 100 == 0 or index == len(jobs):
                print(f"{index}/{len(jobs)} downloaded={counts['download']} skipped={counts['skip']} failed={counts['failed']}")
    if counts["failed"]:
        raise SystemExit(f"{counts['failed']} tiles failed")
