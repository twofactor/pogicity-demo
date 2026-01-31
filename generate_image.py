"""
Taxi Roguelike Sprite Generator
Uses Gemini 3 Pro Image ("Nano Banana Pro") via the Gemini API.
"""

import io
import os
from typing import Dict, Tuple, Optional

from google import genai
from google.genai import types
from PIL import Image

MODEL = "gemini-3-pro-image-preview"
DEFAULT_IMAGE_SIZE = "1K"
DEFAULT_COLORS = 48

SPRITES_DIR = os.path.join(os.path.dirname(__file__), "public", "roguelike")

BASE_STYLE = (
    "pixel art, isometric 2:1 view, crisp edges, limited palette, "
    "clean flat shading, minimal texture, no dithering, no noise, "
    "warm neon city glow, rainy night ambience, subtle grime, "
    "consistent lighting from upper left, transparent background, "
    "no checkerboard, no frame, no border"
)
TILE_STYLE = "isometric diamond ground tile"
SPRITE_STYLE = "isometric sprite, clean shading"
ICON_STYLE = "pixel art UI icon, bold silhouette"

SUPPORTED_ASPECT_RATIOS = {
    "1:1": 1.0,
    "2:3": 2 / 3,
    "3:2": 3 / 2,
    "3:4": 3 / 4,
    "4:3": 4 / 3,
    "4:5": 4 / 5,
    "5:4": 5 / 4,
    "9:16": 9 / 16,
    "16:9": 16 / 9,
    "21:9": 21 / 9,
}

SPRITES: Dict[str, Dict] = {
    # Tiles (44x22 isometric)
    "tile_road_basic": {
        "category": "tiles",
        "prompt": (
            f"{BASE_STYLE}, {TILE_STYLE}, clean asphalt road tile, faint lane "
            "markings, subtle texture, exactly 45x22 pixels"
        ),
        "size": (45, 22),
        "mask": "diamond",
        "colors": 32,
    },
    "tile_road_battle": {
        "category": "tiles",
        "prompt": (
            f"{BASE_STYLE}, {TILE_STYLE}, cracked asphalt road tile, skid marks, "
            "hazard stripes on corners, exactly 45x22 pixels"
        ),
        "size": (45, 22),
        "mask": "diamond",
        "colors": 32,
    },
    "tile_road_shop": {
        "category": "tiles",
        "prompt": (
            f"{BASE_STYLE}, {TILE_STYLE}, pit stop road tile, subtle neon wrench "
            "glow, painted curb, exactly 45x22 pixels"
        ),
        "size": (45, 22),
        "mask": "diamond",
        "colors": 32,
    },
    "tile_road_event": {
        "category": "tiles",
        "prompt": (
            f"{BASE_STYLE}, {TILE_STYLE}, event road tile, traffic cones, small "
            "flare glow, exactly 45x22 pixels"
        ),
        "size": (45, 22),
        "mask": "diamond",
        "colors": 32,
    },
    "tile_road_minigame": {
        "category": "tiles",
        "prompt": (
            f"{BASE_STYLE}, {TILE_STYLE}, minigame road tile, chalk arrows, "
            "arcade neon accents, exactly 45x22 pixels"
        ),
        "size": (45, 22),
        "mask": "diamond",
        "colors": 32,
    },
    "tile_road_start": {
        "category": "tiles",
        "prompt": (
            f"{BASE_STYLE}, {TILE_STYLE}, taxi stand road tile, checkered "
            "pattern, yellow curb paint, exactly 45x22 pixels"
        ),
        "size": (45, 22),
        "mask": "diamond",
        "colors": 32,
    },
    "tile_road_junction": {
        "category": "tiles",
        "prompt": (
            f"{BASE_STYLE}, {TILE_STYLE}, intersection road tile, crossing "
            "lines, subtle painted arrows, exactly 45x22 pixels"
        ),
        "size": (45, 22),
        "mask": "diamond",
        "colors": 32,
    },

    # Vehicles (64x64 isometric)
    "taxi_n": {
        "category": "vehicles",
        "prompt": (
            f"{BASE_STYLE}, {SPRITE_STYLE}, yellow taxi cab facing north, "
            "roof light, checkered stripe, exactly 64x31 pixels"
        ),
        "size": (64, 31),
        "colors": 48,
    },
    "taxi_s": {
        "category": "vehicles",
        "prompt": (
            f"{BASE_STYLE}, {SPRITE_STYLE}, yellow taxi cab facing south, "
            "roof light, checkered stripe, exactly 64x31 pixels"
        ),
        "size": (64, 31),
        "colors": 48,
    },
    "taxi_e": {
        "category": "vehicles",
        "prompt": (
            f"{BASE_STYLE}, {SPRITE_STYLE}, yellow taxi cab facing east, "
            "roof light, checkered stripe, exactly 64x31 pixels"
        ),
        "size": (64, 31),
        "colors": 48,
    },
    "taxi_w": {
        "category": "vehicles",
        "prompt": (
            f"{BASE_STYLE}, {SPRITE_STYLE}, yellow taxi cab facing west, "
            "roof light, checkered stripe, exactly 64x31 pixels"
        ),
        "size": (64, 31),
        "colors": 48,
    },

    # Characters (48x48)
    "passenger_business": {
        "category": "characters",
        "prompt": (
            f"{BASE_STYLE}, {SPRITE_STYLE}, business passenger sprite, briefcase, "
            "dark suit, 48x48 pixels"
        ),
        "size": (48, 48),
        "colors": 32,
    },
    "passenger_tourist": {
        "category": "characters",
        "prompt": (
            f"{BASE_STYLE}, {SPRITE_STYLE}, tourist passenger sprite, bright "
            "jacket, camera bag, 48x48 pixels"
        ),
        "size": (48, 48),
        "colors": 32,
    },

    # UI icons (32x32)
    "icon_hp": {
        "category": "ui",
        "prompt": (
            f"{BASE_STYLE}, {ICON_STYLE}, engine heart icon, 32x32 pixels"
        ),
        "size": (32, 32),
        "colors": 24,
    },
    "icon_fuel": {
        "category": "ui",
        "prompt": (
            f"{BASE_STYLE}, {ICON_STYLE}, fuel can icon, 32x32 pixels"
        ),
        "size": (32, 32),
        "colors": 24,
    },
    "icon_tips": {
        "category": "ui",
        "prompt": (
            f"{BASE_STYLE}, {ICON_STYLE}, coin with small taxi symbol, 32x32 pixels"
        ),
        "size": (32, 32),
        "colors": 24,
    },
    "icon_junction": {
        "category": "ui",
        "prompt": (
            f"{BASE_STYLE}, {ICON_STYLE}, branching route icon, 32x32 pixels"
        ),
        "size": (32, 32),
        "colors": 24,
    },

    # Items (32x32)
    "item_meter_upgrade": {
        "category": "items",
        "prompt": (
            f"{BASE_STYLE}, {ICON_STYLE}, taxi meter upgrade icon, 32x32 pixels"
        ),
        "size": (32, 32),
        "colors": 24,
    },
    "item_soft_suspension": {
        "category": "items",
        "prompt": (
            f"{BASE_STYLE}, {ICON_STYLE}, suspension springs icon, 32x32 pixels"
        ),
        "size": (32, 32),
        "colors": 24,
    },
    "item_spare_tire": {
        "category": "items",
        "prompt": (
            f"{BASE_STYLE}, {ICON_STYLE}, spare tire icon, 32x32 pixels"
        ),
        "size": (32, 32),
        "colors": 24,
    },
    "item_energy_drink": {
        "category": "items",
        "prompt": (
            f"{BASE_STYLE}, {ICON_STYLE}, energy drink can icon, 32x32 pixels"
        ),
        "size": (32, 32),
        "colors": 24,
    },
    "relic_lucky_idol": {
        "category": "items",
        "prompt": (
            f"{BASE_STYLE}, {ICON_STYLE}, lucky dashboard idol charm icon, "
            "32x32 pixels"
        ),
        "size": (32, 32),
        "colors": 24,
    },
}


def get_api_key() -> Optional[str]:
    return os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")


def ensure_dir(path: str) -> None:
    os.makedirs(path, exist_ok=True)


def ensure_output_dir(output_path: str) -> None:
    ensure_dir(os.path.dirname(output_path))


def pick_aspect_ratio(size: Optional[Tuple[int, int]]) -> str:
    if not size:
        return "1:1"
    target_ratio = size[0] / size[1]
    return min(
        SUPPORTED_ASPECT_RATIOS,
        key=lambda ratio: abs(SUPPORTED_ASPECT_RATIOS[ratio] - target_ratio),
    )


def ensure_pil_image(image) -> Image.Image:
    if isinstance(image, Image.Image):
        return image
    if hasattr(image, "image_bytes") and image.image_bytes:
        return Image.open(io.BytesIO(image.image_bytes)).convert("RGBA")
    if hasattr(image, "data") and image.data:
        return Image.open(io.BytesIO(image.data)).convert("RGBA")
    raise ValueError("Unsupported image type returned from Gemini API")


def crop_and_resize(image, size: Optional[Tuple[int, int]]) -> Image.Image:
    image = ensure_pil_image(image)
    if not size:
        return image
    target_w, target_h = size
    src_w, src_h = image.size
    target_ratio = target_w / target_h
    src_ratio = src_w / src_h

    if abs(src_ratio - target_ratio) > 1e-3:
        if src_ratio > target_ratio:
            new_w = int(src_h * target_ratio)
            left = (src_w - new_w) // 2
            image = image.crop((left, 0, left + new_w, src_h))
        else:
            new_h = int(src_w / target_ratio)
            top = (src_h - new_h) // 2
            image = image.crop((0, top, src_w, top + new_h))

    if image.size != (target_w, target_h):
        if target_w < src_w or target_h < src_h:
            resample = Image.Resampling.LANCZOS
        else:
            resample = Image.Resampling.NEAREST
        image = image.resize((target_w, target_h), resample)

    return image


def apply_diamond_mask(image: Image.Image) -> Image.Image:
    width, height = image.size
    cx = (width - 1) / 2.0
    cy = (height - 1) / 2.0
    rx = width / 2.0
    ry = height / 2.0
    mask = Image.new("L", (width, height), 0)
    mask_pixels = mask.load()
    for y in range(height):
        for x in range(width):
            dx = abs(x - cx) / rx
            dy = abs(y - cy) / ry
            if dx + dy <= 1.0:
                mask_pixels[x, y] = 255
    if image.mode != "RGBA":
        image = image.convert("RGBA")
    r, g, b, a = image.split()
    a = Image.composite(a, mask, mask)
    image = Image.merge("RGBA", (r, g, b, a))
    return image


def remove_background(image: Image.Image, threshold: int = 28) -> Image.Image:
    image = ensure_pil_image(image)
    rgb = image.convert("RGB")
    width, height = rgb.size

    def quantize(color: Tuple[int, int, int], step: int = 8) -> Tuple[int, int, int]:
        return tuple(int(round(c / step) * step) for c in color)

    # Sample edge pixels for background colors.
    edge_pixels = []
    for x in range(width):
        edge_pixels.append(quantize(rgb.getpixel((x, 0))))
        edge_pixels.append(quantize(rgb.getpixel((x, height - 1))))
    for y in range(height):
        edge_pixels.append(quantize(rgb.getpixel((0, y))))
        edge_pixels.append(quantize(rgb.getpixel((width - 1, y))))

    from collections import Counter, deque

    counts = Counter(edge_pixels)
    bg_colors = [c for c, _ in counts.most_common(2)]
    if not bg_colors:
        return image

    def is_bg(color: Tuple[int, int, int]) -> bool:
        for bg in bg_colors:
            dist = sum((color[i] - bg[i]) ** 2 for i in range(3)) ** 0.5
            if dist <= threshold:
                return True
        return False

    visited = [[False] * width for _ in range(height)]
    bg_mask = Image.new("L", (width, height), 0)
    mask_pixels = bg_mask.load()
    q = deque()

    # Seed queue with border pixels matching background.
    for x in range(width):
        for y in (0, height - 1):
            if not visited[y][x] and is_bg(quantize(rgb.getpixel((x, y)))):
                visited[y][x] = True
                mask_pixels[x, y] = 255
                q.append((x, y))
    for y in range(height):
        for x in (0, width - 1):
            if not visited[y][x] and is_bg(quantize(rgb.getpixel((x, y)))):
                visited[y][x] = True
                mask_pixels[x, y] = 255
                q.append((x, y))

    # Flood fill background region.
    while q:
        x, y = q.popleft()
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < width and 0 <= ny < height and not visited[ny][nx]:
                if is_bg(quantize(rgb.getpixel((nx, ny)))):
                    visited[ny][nx] = True
                    mask_pixels[nx, ny] = 255
                    q.append((nx, ny))

    r, g, b, a = image.split()
    new_alpha = Image.composite(Image.new("L", (width, height), 0), a, bg_mask)
    return Image.merge("RGBA", (r, g, b, new_alpha))


def quantize_image(image: Image.Image, colors: int) -> Image.Image:
    image = ensure_pil_image(image)
    if colors <= 0:
        return image
    if image.mode != "RGBA":
        image = image.convert("RGBA")
    r, g, b, a = image.split()
    rgb = Image.merge("RGB", (r, g, b))
    quant = rgb.quantize(colors=colors, dither=Image.Dither.NONE)
    qr, qg, qb = quant.convert("RGB").split()
    return Image.merge("RGBA", (qr, qg, qb, a))


def extract_first_image(response) -> Optional[Image.Image]:
    parts = []
    if hasattr(response, "parts") and response.parts:
        parts = response.parts
    elif hasattr(response, "candidates") and response.candidates:
        parts = response.candidates[0].content.parts

    for part in parts:
        if hasattr(part, "as_image"):
            image = part.as_image()
            if image is not None:
                return image
    return None


def generate_sprite(client: genai.Client, name: str, config: Dict) -> bool:
    prompt = config["prompt"]
    size = config.get("size")
    aspect_ratio = config.get("aspect_ratio") or pick_aspect_ratio(size)
    image_size = config.get("image_size", DEFAULT_IMAGE_SIZE)
    mask = config.get("mask")
    remove_bg = config.get("remove_background", True)
    colors = config.get("colors", DEFAULT_COLORS)

    print(f"Generating sprite: {name}")
    print(f"  Aspect ratio: {aspect_ratio} | Target size: {size}")

    try:
        response = client.models.generate_content(
            model=MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_modalities=["Image"],
                image_config=types.ImageConfig(
                    aspect_ratio=aspect_ratio,
                    image_size=image_size,
                ),
            ),
        )

        image = extract_first_image(response)
        if image is None:
            print("  FAILED: No image returned")
            return False

        image = crop_and_resize(image, size)
        if remove_bg:
            image = remove_background(image)
        if mask == "diamond":
            image = apply_diamond_mask(image)
        image = quantize_image(image, colors)
        output_path = os.path.join(SPRITES_DIR, f"{name}.png")
        ensure_output_dir(output_path)
        image.save(output_path)
        print(f"  SUCCESS: Saved to {output_path}")
        return True

    except Exception as e:
        print(f"  ERROR: {e}")
        return False


def build_categories() -> Dict[str, list]:
    categories: Dict[str, list] = {}
    for name, config in SPRITES.items():
        category = config.get("category", "misc")
        categories.setdefault(category, []).append(name)
    return categories


def generate_all_sprites(client: genai.Client) -> None:
    ensure_dir(SPRITES_DIR)
    print("=" * 60)
    print("Taxi Roguelike Sprite Generator")
    print(f"Model: {MODEL}")
    print(f"Output: {SPRITES_DIR}")
    print("=" * 60)

    successful = 0
    failed = 0

    for name, config in SPRITES.items():
        if generate_sprite(client, name, config):
            successful += 1
        else:
            failed += 1
        print()

    print("=" * 60)
    print("Generation complete")
    print(f"  Successful: {successful}")
    print(f"  Failed: {failed}")
    print("=" * 60)


def generate_single(client: genai.Client, sprite_name: str) -> None:
    if sprite_name not in SPRITES:
        print(f"Unknown sprite: {sprite_name}")
        list_sprites()
        return
    ensure_dir(SPRITES_DIR)
    generate_sprite(client, sprite_name, SPRITES[sprite_name])


def generate_category(client: genai.Client, category: str) -> None:
    categories = build_categories()
    if category not in categories:
        print(f"Unknown category: {category}")
        print("\nAvailable categories:")
        for cat in sorted(categories.keys()):
            print(f"  {cat}")
        return
    ensure_dir(SPRITES_DIR)
    print(f"Generating category: {category}")
    print("=" * 40)
    for sprite_name in categories[category]:
        generate_sprite(client, sprite_name, SPRITES[sprite_name])
        print()


def generate_custom(client: genai.Client, name: str, prompt: str) -> None:
    ensure_dir(SPRITES_DIR)
    full_prompt = f"{BASE_STYLE}, {prompt}"
    generate_sprite(client, name, {"prompt": full_prompt})


def list_sprites() -> None:
    categories = build_categories()
    print("Available sprites:")
    print("=" * 40)
    for category in sorted(categories.keys()):
        print(f"\n{category}:")
        for name in categories[category]:
            print(f"  - {name}")


def build_client() -> genai.Client:
    api_key = get_api_key()
    if not api_key:
        raise RuntimeError(
            "Missing API key. Set GEMINI_API_KEY or GOOGLE_API_KEY in your env."
        )
    return genai.Client(api_key=api_key)


if __name__ == "__main__":
    import sys

    if len(sys.argv) == 1:
        client = build_client()
        generate_all_sprites(client)
    elif sys.argv[1] == "--list":
        list_sprites()
    elif sys.argv[1] == "--category" and len(sys.argv) >= 3:
        client = build_client()
        generate_category(client, sys.argv[2])
    elif sys.argv[1] == "--custom" and len(sys.argv) >= 4:
        client = build_client()
        name = sys.argv[2]
        prompt = " ".join(sys.argv[3:])
        generate_custom(client, name, prompt)
    elif len(sys.argv) == 2:
        client = build_client()
        generate_single(client, sys.argv[1])
    else:
        print("Usage:")
        print("  python generate_image.py                         - Generate all")
        print("  python generate_image.py --list                  - List all")
        print("  python generate_image.py <sprite_name>           - Generate one")
        print("  python generate_image.py --category <name>       - Generate category")
        print("  python generate_image.py --custom <name> <prompt> - Custom prompt")
