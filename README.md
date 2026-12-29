# Gallery 🖼️

Explore a photographic collection in a 3D museum, an orbiting constellation, or a grid. The gallery runs as a static site.

## Installation

1. Install Python requirements for preparing the gallery with `pip install -r requirements.txt`

2. Put JPEG originals in `fulls/`. Keep each filename stem unique. When `fulls/` is empty, the build generates the original 25 numbered test pictures. Remove these test pictures before adding a personal collection.
3. Run `python prepareSite.py` to create thumbnails and metadata. This preserves original filenames, including uppercase extensions. Check the generated metadata for GPS coordinates before publishing.
4. Run `python -m http.server 8000 --bind 127.0.0.1` for a local preview at <http://127.0.0.1:8000>.
5. Use `make dist` or `make.bat dist` to package the site in `_site/`. A personal build includes only the current collection. All asset URLs are relative, so you can serve a separate build under each portfolio path.

### Personal Captions

Optionally add `captions.json` beside `prepareSite.py`. Keys are filenames without extensions. Rebuild after editing. The museum reads the existing `metadata/metadata.json` directly, including `image_order` and the records keyed by filename stem. No caption file is required. Exhibit titles prefer an explicit title or description, then a descriptive filename, capture date, or camera filename.

Museum and photo previews show the camera model, focal length, aperture, shutter speed, and ISO in a separate row, even with custom captions. Missing fields are omitted. The numbered samples have no camera data, so the row stays hidden. Open **Info** for the lens, resolution, file size, and a map link for photos with coordinates.

```json
{
    "_MG_0174": {
        "title": "Granite Above the Valley",
        "subtitle": "TheDoShoots"
    }
}
```

### Gallery Name and Emoji

Edit `.gallery-name` and the document `<title>` in each collection’s `index.html`. Set the existing `gallery-emoji` tag to choose the icon beside the name and in the browser tab.

```html
<meta name="gallery-emoji" content="🦊">
```

This choice stays with the gallery across all modes and is independent of the 3D layout. With an empty tag, the gallery uses a customized header emoji or the optional `gallery-shape-emoji`, then matches the gallery name or folder to a default.

| Gallery Name or Folder | Emoji |
| --- | --- |
| Astronomy | 🌌 |
| Landscape or Landscapes | 🏔️ |
| Planes or Aviation | ✈️ |
| Food | 🍽️ |
| Wildlife | 🦉 |
| Other Galleries | 🪐 |

## Features 🌟

### Museum

The desktop gallery opens on a curved exhibition path. Scroll, drag, press arrow keys or WASD, or use the position slider to walk between exhibits. Hover to highlight a work. Select a photograph or its caption to move the camera in for a closer view. Select it again to magnify. Escape returns to the gallery.

**Northern Lights** is the default background for Museum, Orbit, and Grid. Blue and green ribbons flow in opposite directions. The animation pauses when you open a photo, change themes, or enable reduced motion. Choose **Northern Lights**, **Night Sky**, **Blue Hour**, or **Golden Hour** in **Gallery Settings** under **Museum Theme** or **Sky Theme**. Your browser remembers the selection across all three views.

### Orbit

Drag to rotate, scroll to zoom, and select a photograph to inspect it. On mobile, swipe to rotate and pinch to zoom. The mobile 3D view keeps photographs upright. Both renderers honor reduced-motion preferences and pause rendering when idle.

### Classic 2D Grid ▦
Photos move between their 3D positions and the visible grid cells as you switch modes. The selected photo stays in view. With reduced motion enabled, the layout changes immediately.

---

## Operations

Here's how to operate the gallery:

### General
*   **Switch Modes**: Choose **Museum**, **Orbit**, or **Grid** on desktop. Mobile offers **3D** and **Grid**.

### Navigating the Gallery
*   **3D Mode**: Drag to rotate, Scroll to zoom. Click an image to enter viewing mode.
*   **2D Mode**: Scroll vertically. Click a thumbnail to open the fullscreen viewer.

### Top Controls
*   **⛶**: Toggle Fullscreen for the entire experience.
*   **Menu** opens settings, reload, and fullscreen controls.

### Fullscreen Viewer
When an image is selected:
*   **Zoom & Pan**: Mouse scroll or pinch to zoom. Drag to pan. Double-click to reset.
*   **Navigation** works with the on-screen arrows, `←` and `→`, the thumbnail strip, or a horizontal swipe on mobile. Photos slide in the direction of travel, including when the slideshow loops. Enable reduced motion for instant changes.
*   **Metadata**: Click `i` or the **Info** button to see EXIF data (Date, Camera, ISO, Location, etc.).
*   **Exit**: Click `✖️` or press `Esc` to return to the gallery.

### Keyboard Shortcuts
*   `←` / `→`: Next/Prev Image.
*   `Esc`: Close Viewer / Reset View.
*   `Enter`: Open selected image.
*   `I`: Toggle Info/Metadata.
*   `F`: Toggle Fullscreen.
*   `T`: Toggle Thumbnails.

### URL Parameters 🔗
Customize the gallery experience using query parameters. Append these to your URL (e.g., `?mode=2d&slideshow`):

*   `?datasaver`: **Data Saver Mode**. Loads lower-resolution thumbnails instead of full-sized images. Ideal for slow connections.
*   `?mode=2d`: Starts the gallery in **2D Grid View** instead of 3D.
*   `?mode=orbit`: Opens the desktop constellation.
*   `?mode=museum`: Opens the desktop museum, including in galleries that specify a shape.
*   `?slideshow`: Automatically starts the slideshow upon loading.
*   `?interval=3000`: Sets the slideshow speed in milliseconds (default is 3000ms).
*   `?img=filename`: Deep link to specific image. Opens the gallery with `filename.jpg` selected.
*   `?fullscreen`: Automatically enters fullscreen mode **every time** an image is opened. Exiting fullscreen (e.g., via `Esc`) will also close the image viewer.
*   `?debug`: Enables verbose logging in the browser console.

---

## Example Portfolios Using Gallery

1. [TheDoShoots](https://thedoshoots.me/) by Timothy Do

## Optional 3D Shape Emoji

Set this in the gallery HTML head to select a layout:

```html
<meta name="gallery-shape-emoji" content="⭐">
```

Supported values: ⭐ star, 🌳 tree, 🐕 dog, ✈️ airplane, 🏙️ skyline, 🍎 apple. An active shape opens Orbit by default. Blank, missing, and unsupported values use the default layout. Variation selectors are accepted. No configuration is required for standalone galleries.

Shapes are deterministic photo outlines with shallow depth, designed for a recognizable front view while remaining orbitable in 3D. Complex outlines become abstract with small image counts; 25 is a useful starting point. Every source image receives one position, with no duplicated photos. Shape galleries open facing forward and offer a View Sphere / View Shape button. Returning from photo view restores the selected arrangement. Shape switching respects reduced motion. 2D remains unchanged.

Add outlines in `js/shapes.js`; positioning and transitions are in `js/desktopView3d.js` and `js/mobileView3d.js`. Run `node --test tests/*.test.mjs` to verify count preservation, deterministic positions, and fallback resolution.
