# Changelog

## Unreleased

- On phones the name in the header no longer disappears behind the buttons.
- The colours are those of the original logo and our designer's files. Buttons are raised, pills and tiles light up under the mouse, the header is glass, and the logo is the original one. Panels and tables stay still, so the running work is what moves.
- What is being made glows and turns; waiting cards, and everything while the server is gone, stand still.
- Four themes (Light, Dark, Kompas light, Kompas dark) or follow the device, with the button at the top right. The colours come from the same file as the main site.
- Library filters: counts on every kind, chips for what is being made and what failed, and one search on top. "Clear failed" only touches the cards you see (it also cleared ones the kind filter hid).
- The library lists everything it keeps (up to 500 items); it stopped at the newest 50.
- Deploys with only `docker compose up -d`: every setting has a default in `docker-compose.yml`, the library and finished files live in named volumes, and `LOCAL_USER` lets one person use it without a sign-in proxy. Host-specific extras go in a `docker-compose.override.yml`.
- No more built-in addresses: ComfyUI defaults to the same PC, music and sound effects are off until `MUSIC_URL` / `SFX_URL` are set, and the Kompanion links come from `KOMPANION_LINK` (hidden when empty).
- README with screenshots, banner, licence file and this changelog; `docs/screenshots/shoot.js` retakes the screenshots from a demo library.
- `data/` (your library) is no longer tracked in git.
- "Motion from text" in the Pose tab: describe a movement and get a short clip as OpenPose frames and a BVH file. It needs Kompanion's motion service at `MOTION_URL`; without it the part says it is not set up.
- Runs on Node 26 and Express 5.

## 3.0.0 (2026-10-19)

The Kreative Studio rewrite on ComfyUI (2026-10-05 to 2026-10-19):

- ComfyUI back end with OC sheet, VN portrait and VN scene, photo likeness, live progress and per-person libraries from the sign-in header.
- Video (Wan 2.2 Q8 GGUF), music (HeartMuLa) and sound effects (MOSS) on one GPU with one visible queue; the library survives restarts.
- Jobs through Kreative Kompanion (placement, GPU scheduler, "Studio runs on", one shared library, licence warnings).
- "Leave out" field, delete with Undo, Refine tab (4K, recolour, repaint, chibi, parts), helmet pairs and headshot / cowboy shots on OC sheets.
- Facelift: details drawer, lightbox, progress ring, grouped fields with inline help, segmented controls, queue place and elapsed time, failed jobs with reason and Retry, waveform player, keyboard shortcuts.
- 3D model refine step (image to 3D, `.glb` download).
- Pose editor, animation from poses (BVH, `.glb`, sprite strip, OpenPose frames) and pose check (DWPose).

## 1.0.0 (2026-03-09)

First version: a simple web front end for SD.Next (text to image, image to image, prompt enhancer).
