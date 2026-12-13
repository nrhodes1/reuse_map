# Reuse Tool

See where every reclaimed material in a building came from.

Load a building model (IFC) and a provenance database. Reused materials light up in 3D, coloured by source. Click one to see its full record, and see on the map how far it travelled.

- **Portfolio:** every project, with totals and one map of all buildings and sources.
- **3D:** reused materials in bold colour; everything else ghosted. Includes a section cut, level isolation, source and MasterFormat filters, and a summary panel.
- **Split / Map:** source → (salvage yard) → building routes, with distance and transport CO₂e for each material.
- **Data:** the full database as tables. Any extra column you add to the sheet appears automatically.
- **Export:** a one-page summary sheet and a material passport for each material, with a QR code (print or save as PDF).

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/ (Netlify, GitHub Pages, …)
```

The basemap is [OpenFreeMap](https://openfreemap.org) (OpenStreetMap data): free, with no API key and no usage limits. Everything runs in the browser for now. Projects are stored in the browser (IndexedDB), and files are never uploaded anywhere.

---

## Revit setup

### 1. Tag materials with a reuse ID

Give each reclaimed **material** an ID at the start of its Revit material name:

```
RU-004 Reclaimed Western Red Cedar Siding
```

Material names always survive IFC export, so this is the most reliable link. Use one ID per material type from a source: all bricks of one kind share an ID, and a different brick gets a different ID.

The app also reads, in this order of preference:

- a `ReuseID` property on the material (IFC4 material property sets), and
- a `ReuseID` property on the element, as a fallback.

### 2. Split layered assemblies into Parts

If only some layers of a wall, floor or roof are reused, select the assembly and use **Create Parts**. Then turn on **Export parts as building elements** in the IFC exporter. Each layer then exports as its own piece of geometry with its own material, and the app highlights it on its own.

Without Parts, the app still finds the reused layer through the assembly's layer set. It highlights the whole element and lists the reused layers in the panel.

### 3. Export

- **File → Export → IFC**, using IFC4 (IFC2x3 also works).
- Set the project location in Revit, and the building is placed on the map automatically (`IfcSite` latitude/longitude). Otherwise, set it when you create the project.

The demo models in `public/demo/` are built the same way: `python3 scripts/make_demo_ifc.py`, which needs `pip install ifcopenshell`.

---

## Database

Use two tables, either as two CSV files or as two tabs of a Google Sheet named **Sources** and **Materials**. A Google Sheet must be shared as "anyone with the link can view". Column names are case-insensitive.

**Sources**: buildings that were taken apart, plus salvage yards.

| column | |
|---|---|
| `source_id` | e.g. `S01`, `Y01` |
| `name`, `address` | |
| `type` | `building` or `yard` |
| `lat`, `lng` | decimal degrees |
| `year_built`, `contact`, `notes`, `photo_url` | optional |

**Materials**: one row per reuse ID.

| column | |
|---|---|
| `material_id` | the ID used in Revit, e.g. `RU-004` |
| `name` | |
| `source_id` | where it came from |
| `via_yard_id` | optional salvage yard it passed through |
| `masterformat` | e.g. `06 13 00`; the division is derived from it |
| `quantity`, `unit`, `mass_kg` | |
| `cost_per_unit`, `new_cost_per_unit` | used for cost saved |
| `new_carbon_per_unit` | kg CO₂e of the new equivalent, used for carbon avoided |
| `transport_mode` | `truck`, `van`, `rail`, `ship`, `barge`, `air` |
| `collected_date`, `collected_by`, `condition`, `notes`, `photo_url` | optional |

Any other column is shown as-is in the info panel, the data table and the passport, so you can add fields without changing code.

### How the numbers are worked out

- **Distance:** straight-line distance from source → yard (if any) → building.
- **Transport CO₂e:** distance × mass × the factor for the mode. Factors are in kg CO₂e per tonne-km, set in `src/lib/config.ts`.
- **Carbon avoided:** `new_carbon_per_unit × quantity`.
- **Net CO₂e saved:** carbon avoided − transport.
- **Cost saved:** `(new_cost_per_unit − cost_per_unit) × quantity`.
- **Reused by volume:** reused element volume ÷ total model volume, from the IFC geometry.

---

## Code map

```
src/lib/ifc.ts        IFC loading (web-ifc): geometry, materials, layers, storeys, site
src/lib/viewer.ts     three.js viewer: styling, picking, section cut, snapshots
src/lib/data.ts       CSV / Google Sheet parsing, distances, carbon and cost
src/lib/store.ts      local storage: projects, IFC files, source colours
src/lib/print.ts      summary sheet + material passport
src/lib/basemap.ts    OpenFreeMap basemap, converted to greyscale
src/components/       React UI
scripts/              demo model generator
```

`store.ts` is the only module that knows where data lives, so a backend can replace it later.

## Roadmap

1. **Backend + sharing:** saved projects, view-only share links, editing records in the app. QR codes then resolve for anyone, not only on the browser that made them.
2. **Revit sync:** two options to try:
   - **Speckle:** free Revit connector; "Publish" in Revit updates the web app. Fastest route; geometry and parameters come through together.
   - **Revit add-in button:** a small pyRevit or .NET add-in that sends element IDs, materials and reuse IDs straight to the app's API, and can pull IDs back down into Revit.
3. **On-site collection app:** create a source, log its metadata, then tag each material type to be reclaimed (MasterFormat division, photos, quantity, condition) and get an ID to write on it. Those IDs go into the Revit material names, and the viewer picks everything up. The Sources → Materials structure above is already shaped for this.

The demo projects, sources and people are fictional.
