"""Generate icon assets for SnapStick."""
from PIL import Image, ImageDraw


def create_icon(size: int) -> Image.Image:
    """Create the SnapStick icon at specified size."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Black rounded rectangle background
    corner_radius = size // 5
    draw.rounded_rectangle(
        [(0, 0), (size - 1, size - 1)],
        radius=corner_radius,
        fill=(20, 20, 20, 255)
    )

    # White corner brackets
    bracket_len = size // 4
    margin = size // 5
    line_width = max(2, size // 16)
    white = (255, 255, 255, 255)

    # Top-left bracket
    draw.line([(margin, margin), (margin + bracket_len, margin)], fill=white, width=line_width)
    draw.line([(margin, margin), (margin, margin + bracket_len)], fill=white, width=line_width)

    # Top-right bracket
    draw.line([(size - margin, margin), (size - margin - bracket_len, margin)], fill=white, width=line_width)
    draw.line([(size - margin, margin), (size - margin, margin + bracket_len)], fill=white, width=line_width)

    # Bottom-left bracket
    draw.line([(margin, size - margin), (margin + bracket_len, size - margin)], fill=white, width=line_width)
    draw.line([(margin, size - margin), (margin, size - margin - bracket_len)], fill=white, width=line_width)

    # Bottom-right bracket
    draw.line([(size - margin, size - margin), (size - margin - bracket_len, size - margin)], fill=white, width=line_width)
    draw.line([(size - margin, size - margin), (size - margin, size - margin - bracket_len)], fill=white, width=line_width)

    return img


def main():
    import os

    # Create assets directory
    assets_dir = os.path.join(os.path.dirname(__file__), '..', 'assets')
    os.makedirs(assets_dir, exist_ok=True)

    # Generate large PNG for README
    large_icon = create_icon(256)
    large_icon.save(os.path.join(assets_dir, 'icon-large.png'))
    print("Created icon-large.png (256x256)")

    # Generate ICO file with multiple sizes
    sizes = [16, 32, 48, 64, 128, 256]
    icons = [create_icon(s) for s in sizes]

    resources_dir = os.path.join(os.path.dirname(__file__), '..', 'resources')
    os.makedirs(resources_dir, exist_ok=True)

    ico_path = os.path.join(resources_dir, 'icon.ico')
    icons[0].save(ico_path, format='ICO', sizes=[(s, s) for s in sizes], append_images=icons[1:])
    print(f"Created icon.ico with sizes: {sizes}")


if __name__ == '__main__':
    main()
