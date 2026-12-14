using System;
using System.Collections.Generic;
using System.Text;
using Autodesk.Revit.DB;
using Autodesk.Revit.DB.ExtensibleStorage;

namespace ReuseTool
{
    /// <summary>
    /// Which Reuse Tool project this Revit model belongs to. Saved inside the .rvt
    /// (Extensible Storage on Project Information), so everyone who opens the model is linked.
    /// </summary>
    public class Link
    {
        public string Url, ProjectId, ProjectName;

        static readonly Guid SchemaId = new Guid("8d3c2a7e-41b5-4f2e-9c61-0a7f5b3e9d14");

        /// <summary>Read a code copied from the app (Project details ▸ Revit link): RT1.&lt;base64url JSON&gt;.</summary>
        public static Link FromCode(string code)
        {
            code = (code ?? "").Trim();
            if (!code.StartsWith("RT1.")) throw new FormatException("That isn't a Reuse Tool link code. Copy it from the project's details in the app.");
            var b64 = code.Substring(4).Replace('-', '+').Replace('_', '/');
            b64 = b64.PadRight(b64.Length + (4 - b64.Length % 4) % 4, '=');
            var o = Json.Parse(Encoding.UTF8.GetString(Convert.FromBase64String(b64))) as Dictionary<string, object>;
            var link = new Link { Url = o.Str("u"), ProjectId = o.Str("p"), ProjectName = o.Str("n") };
            if (!link.Url.StartsWith("https://") || link.ProjectId == "") throw new FormatException("The link code is incomplete. Copy it again from the app.");
            return link;
        }

        static Schema GetSchema()
        {
            var s = Schema.Lookup(SchemaId);
            if (s != null) return s;
            var b = new SchemaBuilder(SchemaId);
            b.SetSchemaName("ReuseToolLink");
            b.SetVendorId("ReuseTool");
            b.SetReadAccessLevel(AccessLevel.Public);
            b.SetWriteAccessLevel(AccessLevel.Public);
            b.AddSimpleField("Url", typeof(string));
            b.AddSimpleField("ProjectId", typeof(string));
            b.AddSimpleField("ProjectName", typeof(string));
            return b.Finish();
        }

        public static Link Read(Document doc)
        {
            var s = Schema.Lookup(SchemaId);
            if (s == null) return null;
            var e = doc.ProjectInformation.GetEntity(s);
            if (e == null || !e.IsValid()) return null;
            var l = new Link { Url = e.Get<string>("Url"), ProjectId = e.Get<string>("ProjectId"), ProjectName = e.Get<string>("ProjectName") };
            return string.IsNullOrEmpty(l.Url) ? null : l;
        }

        /// <summary>Save into the model. Call inside a transaction.</summary>
        public void Write(Document doc)
        {
            var s = GetSchema();
            var e = new Entity(s);
            e.Set("Url", Url);
            e.Set("ProjectId", ProjectId);
            e.Set("ProjectName", ProjectName ?? "");
            doc.ProjectInformation.SetEntity(e);
        }

        public static void Clear(Document doc)
        {
            var s = Schema.Lookup(SchemaId);
            if (s != null) doc.ProjectInformation.DeleteEntity(s);
        }
    }
}
