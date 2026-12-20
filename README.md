# 🎄 Christmas Photobooth

A hand-tracked Christmas photobooth built from the "Christmas Photobooth" Figma file.
It uses p5.js and MediaPipe Hands.

**Live site:** https://pearlynsing.github.io/christmas-photobooth/

**Flow:** Home → choose a format (1 or 2 photos) → choose a design (Green Christmas, Red Joy or Winter Wonderland) → "Have fun" → camera → preview (Retake / Next / Finish) → final strip → **Save & Print**.

**Strip designs:** each design has hand-drawn borders (cream squiggles, cursive loops, or a frosty starry band with snow on the ledges) drawn in code, plus illustrated decor and lettering from `public/assets/strip/` — bells, holly, tree and "Merry Christmas"; baubles, a candy-cane heart, presents and "JOY"; fairy lights, snowflakes, a snowman and "let it snow". To move or resize a piece, change its `place(...)` line in the design's function in `public/js/strip.js`; the same layout is used for the 1- and 2-photo strips.

Open the site in **Chrome or Edge** on the laptop, allow the camera, and press **F11** for full screen.

## On the camera screen

A "How to play" card in the top-left corner of the camera view shows these with small animations.

| Do this | What happens |
| --- | --- |
| Hold up an **open palm** for 2 s | A ring fills up and that hand gets the controls. Only one person can use them at a time: a second hand works only if it's the same person's other hand (it also needs its own 2 s open palm). Other people's hands show as a faint dot. When the person in control leaves the view for 3 s, someone else can take over |
| Move your hand | A red circle follows your palm |
| Make a **fist** over a sticker | You grab it, it grows to full size and follows your hand |
| **Open** your hand | The sticker stays where it is |
| **Pinch** (thumb + index) with **both hands** on a sticker | Pull your hands apart or together to resize it; turn them to rotate it. Let go and it keeps that size and angle, and a fist still moves it |
| Hold your hand over the **camera button** for 2 s | A ring fills up, then 3‑2‑1 and the photo is taken |
| Mouse | Drag stickers or hover the button. The wheel resizes a sticker and Shift + wheel rotates it. This is handy for testing |
| `Esc` | Back to the previous screen |

The dashed box in the camera view shows which part of the picture ends up in the strip.

There are seven stickers: antlers, Santa hat, a "HO HO HO!" speech bubble, "Merry Christmas" lettering, and gift, present and snowman glasses. Their sizes are set in the `STICKERS` list at the top of `public/js/booth.js`. Every new photo and every retake starts with the stickers back in the tray.

## Saving to OneDrive

The first time you press **Save & Print**, the browser asks you to pick a folder. Choose your OneDrive folder, for example `OneDrive/Christmas Photobooth`, and allow access. After that, every strip is saved straight into that folder as a 1276 × 2008 px PNG (600 dpi), which prints at exactly 54 × 85 mm.

- Chrome or Edge may ask you to confirm access again after the browser restarts.
- To use a different folder, click **change folder** in the bottom-right corner of the final screen.
- In browsers that can't save to a folder, such as Safari or Firefox, the strip goes to your Downloads folder.

## Editing

All the files are in `public/`. Every push to `main` redeploys the site automatically within about a minute. The **Actions** tab shows the progress.

Settings you can change in `public/js/config.js`:

- `dwellSeconds`: how long to hover over the camera button (default 2)
- `printAfterSave`: also open the print dialog after saving (default off)
- `handMarginX` / `handMarginY`: how far you need to reach to get to the screen edges
- `cursorFilter`: smoothing of the hand cursor (a One Euro filter: steady when the hand is still, quick when it moves). In a simulated test with typical tracking noise it has about 25% less jitter and about 70% less lag than the earlier smoothing
- `palmSeconds` / `releaseSeconds`: how long to show an open palm to take the controls (2), and how long the person in control can be out of view before someone else can take over (3)
- `stripPrint`: the strip's printed size (54 × 85 mm) and the resolution it's saved at (600 dpi, 1276 × 2008 px)

## Running it offline (optional)

You need [Node.js](https://nodejs.org) 18 or newer. No `npm install` is needed. Run:

```bash
npm start
```

Then open http://localhost:5173. With this local server running, strips are saved without asking for a folder. They go to `<your OneDrive folder>/Christmas Photobooth`, or to the folder in the `PHOTOBOOTH_SAVE_DIR` environment variable.

## Files

```
public/index.html    all screens, laid out on the 1512×982 Figma artboard
public/css/styles.css
public/js/app.js     screen flow and state
public/js/booth.js   p5.js camera sketch: video, stickers, dwell button, countdown, capture
public/js/hands.js   MediaPipe Hand Landmarker + fist and pinch detection
public/js/strip.js   draws the three strip designs (final strip, design previews, format cards)
public/js/save.js    saving: local server → chosen folder → download
public/js/config.js  settings, design background colours, strip geometry
public/assets/       images exported from Figma
public/vendor/       p5.js, MediaPipe (+ hand model) and fonts, bundled for offline use
server.js            optional local server that saves straight to OneDrive
```
