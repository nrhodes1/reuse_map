# Reuse Tool for Revit

A small add-in that links a Revit model to a project in Reuse Tool. It adds a **Reuse Tool** tab with three buttons:

| Button | What it does |
| --- | --- |
| **Link** | Paste the code from the app (open the project ▸ click its name ▸ Revit link ▸ Copy). The link is saved in the .rvt. Run it again with an empty code to unlink. |
| **Tag** | Select elements (or pick them), then choose the reused material from the Inventory. This sets the `Reuse ID` instance parameter, which is added to model categories if the model doesn't have one. **Clear tag** removes it. |
| **Send** | Exports what the active 3D view shows (else the default {3D} view) to IFC 2x3 with Revit property sets, compresses it and uploads it as the project's next version. |

The app downloads the newest version the next time the project is opened. Manual IFC import in the app keeps working alongside this.

## Download

Each change to `revit/` is built by GitHub Actions (**Actions ▸ Revit add-in ▸** latest run ▸ *Artifacts*). Download the zip for your Revit version and unzip it into `%AppData%\Autodesk\Revit\Addins\<version>\`. It already has the right layout.

## Build

You need the [.NET 8 SDK](https://dotnet.microsoft.com/download). Revit itself isn't needed to build, because the API comes from NuGet reference packages.

```sh
cd revit
dotnet build -c Release -p:RevitVersion=2025   # or 2024, 2026
```

The output is in `bin/Release/<version>/`. Revit 2024 builds for .NET Framework 4.8; 2025 and later build for .NET 8.

## Install

1. Make a folder `%AppData%\Autodesk\Revit\Addins\<version>\ReuseTool\` and copy `ReuseTool.dll` into it.
2. Copy `ReuseTool.addin` into `%AppData%\Autodesk\Revit\Addins\<version>\` (next to the folder, not inside it).
3. Start Revit. Choose **Always Load** when it asks about the unsigned add-in.

## Notes and limits (first draft)

- Models go through the Inventory's Google Sheet, so the Sheet must run the current `apps-script/Code.gs` (with the **Models** tab). Remember to deploy a new version after updating it.
- Uploads are limited to about 35 MB compressed. Send a 3D view that hides what the app doesn't need, such as site, furniture or linked models.
- Revit is busy while it exports and uploads. There's no progress bar yet.
- Anyone with the link code can send models, just as anyone with the Sheet URL can edit the Inventory. Sign-in comes with the Supabase backend.
