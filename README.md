# Reuse Tool

See where every reclaimed material in a building came from.

Load a building model (IFC) and a provenance database. Reused materials light up in 3D, coloured by source. Click one to see its full record, and see on the map how far it travelled.

- **Portfolio:** every project, with totals and one map of all buildings and sources.
- **Inventory:** the shared database of sources, contacts and reclaimed material families. Log them on site from a phone, with photos, and get an ID to write on each material.
- **3D:** reused materials in bold colour; everything else ghosted. Includes a section cut, level isolation, source and MasterFormat filters, and a summary panel.
- **Split / Map:** source → (depot) → building routes, with distance and transport CO₂e for each material.
- **Data:** the full database as tables. Any extra column you add to the sheet appears automatically.
- **Export:** a one-page summary sheet and a material passport for each material, with a QR code (print or save as PDF).

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/ (Netlify, GitHub Pages, …)
```

The basemap is [OpenFreeMap](https://openfreemap.org) (OpenStreetMap data): free, with no API key and no usage limits. Projects and model files stay in the browser (IndexedDB). The Inventory is saved on the device first and synced to a Google Sheet when one is connected.

---

## Inventory

**Projects · Map · Inventory** at the top of the portfolio. The Inventory holds:

- **Sources:** buildings being taken apart, and depots that materials pass through. Each has a short code (`CCM`), a location, photos and **contacts**.
- **Materials:** one record per material family from a source: all bricks of one kind share an ID, a different brick gets its own. IDs are the source code plus a number: `CCM-01`, `CCM-02`…
- **Reservations:** how much of a material each project takes, so one batch can be split across projects. Status follows from them: *In building*, *Available*, *Part reserved*, *Reserved*, *Installed* (tagged in a project's model).

### On site

1. **Sources → + Source** → name (the code is suggested), *Use my location*, contacts, photos.
2. **+ Material** → photos first, then division and section, quantity and unit, condition. Save.
3. The ID is shown large: write it on the material. **Label** prints QR stickers that open the record.

It works offline: open the site once with signal (or add it to the home screen) and it keeps working without signal. Changes wait on the phone and sync when you're back online. If two people pick the same ID offline, whoever syncs second gets the next free ID and is told to relabel. If they logged the same building, the two are merged.

### Connect a Google Sheet

The Inventory starts on each device on its own. To share it:

1. Make a Google Sheet. **Extensions ▸ Apps Script**, paste [`apps-script/Code.gs`](apps-script/Code.gs), save.
2. **Deploy ▸ New deployment ▸ Web app**. Execute as *Me*, access *Anyone*. Authorize.
3. In the app, **Inventory ▸ This device only ▸** paste the web app URL.
4. **Copy setup link** and send it to the team: opening it connects their device.

Tabs **Sources, Contacts, Materials, Allocations, Models** are created automatically, and photos and Revit models go to Drive folders named *Reuse Tool photos* and *Reuse Tool models*. **After updating `Code.gs`, deploy a new version** (Deploy ▸ Manage deployments ▸ edit ▸ New version) so the URL stays the same. You can edit the Sheet directly too; changes show up in the app on the next sync (every minute, and when the app is opened). To connect everyone automatically, put the URL in `INVENTORY_URL` in `src/lib/config.ts`.

Anyone with the web app URL can read and edit. Sign-in and roles come with the Supabase backend: `src/lib/inventory/backend.ts` is the interface to implement, and `supabase/schema.sql` has the tables.

---

## Revit setup

There are two ways to get a model into a project:

- **Revit link (add-in)**: tag elements and send the model from Revit. Each send is a new version, and the app picks it up when the project is opened.
- **Import**: export an IFC yourself and drop it on the project (**Import** in the project's top bar). This always works, with or without the add-in.

### Revit link

1. Build and install the add-in. See [`revit/README.md`](revit/README.md). It works with Revit 2024–2026.
2. The Inventory must be connected to a Google Sheet (above), with the current `Code.gs` deployed: models are stored in the Sheet's Drive.
3. In the app, open the project, click its name, and under **Revit link** click **Copy**.
4. In Revit, **Reuse Tool ▸ Link**, then paste the code. The link is saved in the .rvt, so save the model.
5. **Tag**: select elements and pick the material they're made from. The list comes from the Inventory, with this project's reservations first. This sets a `Reuse ID` instance parameter, which is created if the model doesn't have one.
6. **Send**: this exports what the active 3D view shows (or the default {3D} view) to IFC and uploads it.

The project's details then show *From Revit · v3 · date · who*. Importing a file by hand replaces the model until the next send. Sends are limited to about 35 MB compressed (Apps Script's limit). Older versions stay in the Sheet's **Models** tab and the *Reuse Tool models* Drive folder.

The steps below also apply when you export by hand.

### 1. Tag materials with a reuse ID

Give each reclaimed **material** its Inventory ID at the start of its Revit material name:

```
HOL-01 Reclaimed Western Red Cedar Siding
```

Material names always survive IFC export, so this is the most reliable link. The model is matched against the whole Inventory: anything tagged is counted in the project, even before it's reserved.

The app also reads, in this order of preference:

- a `ReuseID` property on the material (IFC4 material property sets), and
- a `ReuseID` property on the element, as a fallback. The add-in's `Reuse ID` parameter is this one.

### 2. Split layered assemblies into Parts

If only some layers of a wall, floor or roof are reused, select the assembly and use **Create Parts**. Then turn on **Export parts as building elements** in the IFC exporter. Each layer then exports as its own piece of geometry with its own material, and the app highlights it on its own.

Without Parts, the app still finds the reused layer through the assembly's layer set. It highlights the whole element and lists the reused layers in the panel.

### 3. Export

- **File → Export → IFC**, using IFC4 (IFC2x3 also works).
- Set the project location in Revit, and the building is placed on the map automatically (`IfcSite` latitude/longitude). Otherwise, set it when you create the project.

The demo models in `public/demo/` are built the same way: `python3 scripts/make_demo_ifc.py`, which needs `pip install ifcopenshell`.

---

## Importing data

Project **Import** takes the model plus, optionally, CSV files. CSV rows are added to the Inventory and reserved in full for that project. Column names are case-insensitive; the Sheet tabs use the same columns.

**Sources**

| column | |
|---|---|
| `source_id` | short code, e.g. `CCM` |
| `name`, `address` | |
| `type` | `building` or `depot` |
| `lat`, `lng` | decimal degrees |
| `year_built`, `removal_date`, `notes`, `photos` | optional |

**Contacts**: `contact_id`, `source_id`, `name`, `role`, `organization`, `phone`, `email`.

**Materials**: one row per material family.

| column | |
|---|---|
| `material_id` | the ID used in Revit, e.g. `CCM-01` |
| `name` | |
| `source_id` | where it came from |
| `via_depot_id` | optional depot it passed through |
| `status` | `in_building` or `available` |
| `masterformat` | e.g. `06 13 00`; the division is derived from it |
| `quantity`, `unit`, `mass_kg` | total for the family |
| `cost_per_unit`, `new_cost_per_unit` | used for cost saved |
| `new_carbon_per_unit` | kg CO₂e of the new equivalent, used for carbon avoided |
| `transport_mode` | `truck`, `van`, `rail`, `ship`, `barge`, `air` |
| `collected_date`, `collected_by`, `condition`, `dimensions`, `notes`, `photos` | optional |

**Allocations**: `allocation_id`, `material_id`, `project_id`, `project_name`, `quantity`.

Any other column is shown as-is in the app, so you can add fields without changing code. Older sheets with `yard` / `via_yard_id` still read.

### How the numbers are worked out

- **Distance:** straight-line distance from source → depot (if any) → building.
- **Transport CO₂e:** distance × mass × the factor for the mode. Factors are in kg CO₂e per tonne-km, set in `src/lib/config.ts`.
- **Carbon avoided:** `new_carbon_per_unit × quantity` (the project's reserved quantity; mass is scaled to match).
- **Net CO₂e saved:** carbon avoided − transport.
- **Cost saved:** `(new_cost_per_unit − cost_per_unit) × quantity`.
- **Reused by volume:** reused element volume ÷ total model volume, from the IFC geometry.

---

## Code map

```
src/lib/ifc.ts        IFC loading (web-ifc): geometry, materials, layers, storeys, site
src/lib/viewer.ts     three.js viewer: styling, picking, section cut, snapshots
src/lib/data.ts       CSV parsing, distances, carbon and cost
src/lib/store.ts      projects and IFC files (this browser)
src/lib/inventory/    Inventory: store + offline queue + sync, Google Sheet backend, photos, IDs
src/lib/resolve.ts    joins a project with its share of the Inventory
src/lib/print.ts      summary sheet + material passport
src/lib/basemap.ts    OpenFreeMap basemap, converted to greyscale
src/components/       React UI
scripts/              demo model generator
apps-script/          the Google Sheet script
supabase/             schema for the future backend
public/sw.js          offline cache
```

## Roadmap

1. **Supabase backend:** sign-in with roles (viewer, collector, editor), projects and models stored server-side, so share links and QR codes work for everyone.
2. **Revit sync:** two options to try:
   - **Speckle:** free Revit connector; "Publish" in Revit updates the web app. Fastest route; geometry and parameters come through together.
   - **Revit add-in button:** a small pyRevit or .NET add-in that lists Inventory IDs to pick from, writes them into material names, and sends the model back.

The demo projects, sources and people are fictional.
