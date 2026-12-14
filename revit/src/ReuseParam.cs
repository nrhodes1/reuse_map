using System;
using System.IO;
using System.Linq;
using Autodesk.Revit.ApplicationServices;
using Autodesk.Revit.DB;

namespace ReuseTool
{
    /// <summary>
    /// The "Reuse ID" instance parameter the app reads from the IFC. Uses one the model already
    /// has (any text parameter named Reuse ID); otherwise adds a shared parameter to all model categories.
    /// </summary>
    public static class ReuseParam
    {
        public const string Name = "Reuse ID";
        static readonly Guid SharedId = new Guid("c4a1e3b2-6f0d-4b8a-9e52-7d3f1a6c2b90");

        public static Parameter On(Element e) =>
            e.get_Parameter(SharedId) ?? e.LookupParameter(Name);

        /// <summary>Make sure the parameter is bound. Call inside a transaction.</summary>
        public static void Ensure(Document doc, Application app)
        {
            // already bound under this name (shared or project parameter)?
            var it = doc.ParameterBindings.ForwardIterator();
            while (it.MoveNext())
                if (it.Key is Definition d && string.Equals(d.Name, Name, StringComparison.OrdinalIgnoreCase)) return;

            var cats = app.Create.NewCategorySet();
            foreach (Category c in doc.Settings.Categories)
                if (c.CategoryType == CategoryType.Model && c.AllowsBoundParameters) cats.Insert(c);

            // a shared parameter needs a file; use a temporary one and put the user's back afterwards
            var previous = app.SharedParametersFilename;
            var temp = Path.Combine(Path.GetTempPath(), "ReuseTool.SharedParameters.txt");
            File.WriteAllText(temp, "");
            try
            {
                app.SharedParametersFilename = temp;
                var file = app.OpenSharedParameterFile();
                var group = file.Groups.get_Item("Reuse Tool") ?? file.Groups.Create("Reuse Tool");
                var options = new ExternalDefinitionCreationOptions(Name, SpecTypeId.String.Text)
                {
                    GUID = SharedId,
                    Description = "Inventory ID of a reused material (Reuse Tool)",
                    UserModifiable = true,
                };
                var def = group.Definitions.get_Item(Name) ?? group.Definitions.Create(options);
                var binding = app.Create.NewInstanceBinding(cats);
                if (!doc.ParameterBindings.Insert(def, binding, GroupTypeId.Data))
                    doc.ParameterBindings.ReInsert(def, binding, GroupTypeId.Data);
            }
            finally
            {
                try { app.SharedParametersFilename = previous ?? ""; } catch { }
                try { File.Delete(temp); } catch { }
            }
        }

        public static int CountTagged(Document doc) =>
            new FilteredElementCollector(doc)
                .WhereElementIsNotElementType()
                .Count(e =>
                {
                    var p = On(e);
                    return p != null && !string.IsNullOrWhiteSpace(p.AsString());
                });
    }
}
