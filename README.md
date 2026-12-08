# Base Fleet

One set of detailed cars shared by Crumple Zone, Scrap Dome and Wreck Rally. Only detailed models go in here: no low-poly or blocky cars.

- `src/` holds the source cars (glTF JSON, Crumple Zone part names: `Carroceria`, `Roda_DE`, `Vidro`, ...).
- `node build.mjs [ids]` writes the optimised cars to `crumple-zone/assets/cars` and updates `fleet.json`. Tuned for Crumple Zone: denting walks every body vertex near a hit, so heavy hidden parts (underbody, interior, trim) are simplified to about 14k body vertices. Painted panels stay as made unless very dense, and real wheels and tyres are never touched (only above 1,400 vertices per wheel). Textures are capped at 1024 px.
- `node parked.mjs ../crumple-zone/assets/parked.json <ids>` bakes light parked-car versions (about 2,600 triangles, texture colours baked into the vertices, paint mask for random colours). Scrap Dome uses the same file.
- Wreck Rally's car builder (`wreck-rally/tools/carkit.py`) builds the combat cars for Scrap Dome and the Wreck Rally sprites from these same cars, keeping each car's real wheels.
- `sheet.html` and `parked.html` render contact sheets for checking (serve the repo root, open `/fleet/sheet.html?cars=dz_duke,dz_saba`).

Licences: see `crumple-zone/assets/CREDITS.txt` (Daniel Zhabotinsky low-poly models, "Generic Sedan Car" by Márcio Meireles and "V12 Goblin" by ollitei, all CC BY 4.0).
