using System;
using System.IO;
using System.Linq;
using Autodesk.Revit.Attributes;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;
using Autodesk.Revit.UI.Selection;

namespace ReuseTool
{
    static class Ui
    {
        public static void Say(string title, string main, string more = null)
        {
            var d = new TaskDialog("Reuse Tool") { MainInstruction = title, MainContent = main };
            if (more != null) d.ExpandedContent = more;
            d.Show();
        }

        public static Link NeedLink(Document doc)
        {
            var link = Link.Read(doc);
            if (link == null) Say("Not linked yet", "Use Reuse Tool ▸ Link first, with the code from the project's details in the app.");
            return link;
        }
    }

    /// <summary>Link this model to a project in the app.</summary>
    [Transaction(TransactionMode.Manual)]
    public class LinkCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
        {
            var doc = data.Application.ActiveUIDocument?.Document;
            if (doc == null || doc.IsFamilyDocument) { Ui.Say("Open a project", "Link works on a project model, not a family."); return Result.Cancelled; }

            var current = Link.Read(doc);
            var code = Prompt.Ask(
                "Link to Reuse Tool",
                current == null
                    ? "Paste the link code from the app (open the project ▸ click its name ▸ Revit link ▸ Copy)."
                    : $"Linked to \"{current.ProjectName}\". Paste a new code to change it, or leave it empty to unlink.",
                "");
            if (code == null) return Result.Cancelled;

            using (var t = new Transaction(doc, "Reuse Tool link"))
            {
                if (code.Trim() == "")
                {
                    if (current == null) return Result.Cancelled;
                    t.Start();
                    Link.Clear(doc);
                    t.Commit();
                    Ui.Say("Unlinked", "This model no longer sends to Reuse Tool.");
                    return Result.Succeeded;
                }

                Link link;
                try
                {
                    link = Link.FromCode(code);
                    new Sheet(link.Url).Pull(); // check the Sheet answers before saving
                }
                catch (Exception e)
                {
                    Ui.Say("Couldn't link", e.Message);
                    return Result.Failed;
                }
                t.Start();
                link.Write(doc);
                t.Commit();
                Ui.Say("Linked", $"This model now sends to \"{link.ProjectName}\".\n\nTag reused elements with Tag, then Send. Save the model to keep the link.");
                return Result.Succeeded;
            }
        }
    }

    /// <summary>Set the Reuse ID of the selected elements from the Inventory.</summary>
    [Transaction(TransactionMode.Manual)]
    public class TagCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
        {
            var uidoc = data.Application.ActiveUIDocument;
            var doc = uidoc?.Document;
            if (doc == null) return Result.Cancelled;
            var link = Ui.NeedLink(doc);
            if (link == null) return Result.Cancelled;

            var ids = uidoc.Selection.GetElementIds().ToList();
            if (ids.Count == 0)
            {
                try
                {
                    ids = uidoc.Selection.PickObjects(ObjectType.Element, "Pick the elements made from one reused material, then Finish").Select(r => r.ElementId).ToList();
                }
                catch (Autodesk.Revit.Exceptions.OperationCanceledException)
                {
                    return Result.Cancelled;
                }
            }
            var els = ids.Select(doc.GetElement).Where(e => e != null && e.Category != null && !(e is ElementType)).ToList();
            if (els.Count == 0) { Ui.Say("Nothing to tag", "Select model elements (walls, beams, doors…) first."); return Result.Cancelled; }

            System.Collections.Generic.List<Material> materials;
            try { materials = new Sheet(link.Url).Materials(link.ProjectId); }
            catch (Exception e) { Ui.Say("Couldn't read the Inventory", e.Message); return Result.Failed; }
            if (materials.Count == 0) { Ui.Say("The Inventory is empty", "Add materials in the app first."); return Result.Cancelled; }

            var current = els.Select(e => ReuseParam.On(e)?.AsString()).Where(s => !string.IsNullOrEmpty(s)).Distinct().ToList();
            string chosen;
            using (var f = new TagForm(materials, els.Count, current.Count == 1 ? current[0] : current.Count > 1 ? "mixed" : null))
            {
                if (f.ShowDialog() != System.Windows.Forms.DialogResult.OK) return Result.Cancelled;
                chosen = f.ChosenId;
            }

            using (var t = new Transaction(doc, "Reuse Tool tag"))
            {
                t.Start();
                ReuseParam.Ensure(doc, data.Application.Application);
                int done = 0, skipped = 0;
                foreach (var e in els)
                {
                    var p = ReuseParam.On(e);
                    if (p == null || p.IsReadOnly || p.StorageType != StorageType.String) { skipped++; continue; }
                    p.Set(chosen);
                    done++;
                }
                t.Commit();
                var what = chosen == "" ? "Cleared the tag on" : $"Tagged {chosen} on";
                Ui.Say(chosen == "" ? "Cleared" : $"Tagged {chosen}", $"{what} {done} element{(done == 1 ? "" : "s")}." + (skipped > 0 ? $"\n{skipped} couldn't take a Reuse ID (no instance parameter for their category)." : ""));
            }
            return Result.Succeeded;
        }
    }

    /// <summary>Export the model to IFC and send it to the app as a new version.</summary>
    [Transaction(TransactionMode.Manual)]
    public class SendCommand : IExternalCommand
    {
        public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
        {
            var uidoc = data.Application.ActiveUIDocument;
            var doc = uidoc?.Document;
            if (doc == null) return Result.Cancelled;
            var link = Ui.NeedLink(doc);
            if (link == null) return Result.Cancelled;

            // export what a 3D view shows: the active one, else the default {3D}
            var view = doc.ActiveView as View3D;
            if (view == null || view.IsTemplate)
                view = new FilteredElementCollector(doc).OfClass(typeof(View3D)).Cast<View3D>()
                    .Where(v => !v.IsTemplate)
                    .OrderBy(v => v.Name.StartsWith("{3D") ? 0 : 1)
                    .FirstOrDefault();
            if (view == null) { Ui.Say("No 3D view", "Make a 3D view to send; what it shows is what the app gets."); return Result.Cancelled; }

            var tagged = ReuseParam.CountTagged(doc);
            if (tagged == 0)
            {
                var ask = new TaskDialog("Reuse Tool")
                {
                    MainInstruction = "No reused elements tagged",
                    MainContent = "The app colours elements by their Reuse ID. Send anyway?",
                    CommonButtons = TaskDialogCommonButtons.Yes | TaskDialogCommonButtons.No,
                };
                if (ask.Show() != TaskDialogResult.Yes) return Result.Cancelled;
            }

            var dir = Path.Combine(Path.GetTempPath(), "ReuseTool", Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            var name = string.IsNullOrWhiteSpace(doc.Title) ? "model" : Path.GetFileNameWithoutExtension(doc.Title);
            try
            {
                var options = new IFCExportOptions
                {
                    FileVersion = IFCVersion.IFC2x3CV2,
                    FilterViewId = view.Id,
                    ExportBaseQuantities = false,
                    WallAndColumnSplitting = false,
                };
                options.AddOption("VisibleElementsOfCurrentView", "true");
                options.AddOption("ExportInternalRevitPropertySets", "true"); // carries the Reuse ID into the IFC
                options.AddOption("ExportIFCCommonPropertySets", "true");
                options.AddOption("ExportSchedulesAsPsets", "false");
                options.AddOption("ExportPartsAsBuildingElements", "true"); // reused layers split into Parts come through on their own

                // IFC export changes the document while it runs; roll it back afterwards
                using (var t = new Transaction(doc, "Reuse Tool export"))
                {
                    t.Start();
                    var ok = doc.Export(dir, name + ".ifc", options);
                    t.RollBack();
                    if (!ok) throw new Exception("Revit couldn't export the IFC.");
                }
                var path = Path.Combine(dir, name + ".ifc");
                if (!File.Exists(path)) throw new Exception("Revit didn't write the IFC file.");

                var user = data.Application.Application.Username;
                var sent = new Sheet(link.Url).SendModel(link, path, name, tagged, user, doc.Title, out var size);
                Ui.Say(
                    $"Sent v{sent.Version} to \"{link.ProjectName}\"",
                    $"{tagged} tagged element{(tagged == 1 ? "" : "s")} · {Math.Max(1, size / 1024)} KB compressed · view \"{view.Name}\".\n\nThe app picks it up the next time the project is opened.");
                return Result.Succeeded;
            }
            catch (Exception e)
            {
                Ui.Say("Couldn't send", e.Message, e.ToString());
                return Result.Failed;
            }
            finally
            {
                try { Directory.Delete(dir, true); } catch { }
            }
        }
    }
}
