using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;

namespace ReuseTool
{
    /// <summary>A material from the Inventory, as the Tag list shows it.</summary>
    public class Material
    {
        public string Id, Name, Source, Status, Reserved;
    }

    /// <summary>The Reuse Tool's Google Sheet (its Apps Script web app): read the Inventory, send models.</summary>
    public class Sheet
    {
        static readonly HttpClient http = Make();
        readonly string url;

        public Sheet(string url) { this.url = url; }

        static HttpClient Make()
        {
#if NETFRAMEWORK
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
#endif
            // Apps Script answers with a redirect to the result; HttpClient follows it (POST → GET is what it expects)
            return new HttpClient(new HttpClientHandler { AllowAutoRedirect = true, AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate })
            {
                Timeout = TimeSpan.FromMinutes(10),
            };
        }

        static Dictionary<string, object> Reply(string text)
        {
            Dictionary<string, object> o;
            try { o = Json.Parse(text) as Dictionary<string, object>; }
            catch { o = null; }
            if (o == null) throw new Exception("The Sheet didn't answer as expected. Is the web app deployed with access for \"Anyone\"?");
            if (o.ContainsKey("error")) throw new Exception(o.Str("error"));
            return o;
        }

        static T Run<T>(Func<Task<T>> f) => Task.Run(f).GetAwaiter().GetResult();

        /// <summary>Everything in the Inventory (sources, materials, allocations, …).</summary>
        public Dictionary<string, object> Pull()
        {
            var text = Run(() => http.GetStringAsync(url));
            var o = Reply(text);
            if (!o.ContainsKey("reuseTool")) throw new Exception("That address isn't a Reuse Tool Sheet.");
            return o;
        }

        static IEnumerable<Dictionary<string, object>> Rows(Dictionary<string, object> inv, string table) =>
            (inv.TryGetValue(table, out var v) ? v as List<object> : null)?.OfType<Dictionary<string, object>>() ?? Enumerable.Empty<Dictionary<string, object>>();

        /// <summary>Materials, with the ones reserved for this project first.</summary>
        public List<Material> Materials(string projectId)
        {
            var inv = Pull();
            var sources = Rows(inv, "sources").ToDictionary(s => s.Str("source_id"), s => s.Str("name"));
            var reserved = new Dictionary<string, double>();
            foreach (var a in Rows(inv, "allocations").Where(a => a.Str("project_id") == projectId))
            {
                double.TryParse(a.Str("quantity"), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var q);
                reserved.TryGetValue(a.Str("material_id"), out var had);
                reserved[a.Str("material_id")] = had + q;
            }
            return Rows(inv, "materials")
                .Where(m => m.Str("material_id") != "")
                .Select(m =>
                {
                    var src = m.Str("source_id");
                    var id = m.Str("material_id");
                    return new Material
                    {
                        Id = id,
                        Name = m.Str("name"),
                        Source = sources.TryGetValue(src, out var n) && n != "" ? n : src,
                        Status = m.Str("status"),
                        Reserved = reserved.TryGetValue(id, out var q) ? (q > 0 ? q.ToString("0.##") : "yes") : "",
                    };
                })
                .OrderBy(m => m.Reserved == "" ? 1 : 0)
                .ThenBy(m => m.Id, StringComparer.OrdinalIgnoreCase)
                .ToList();
        }

        public class Sent
        {
            public string ModelId;
            public int Version;
        }

        /// <summary>Upload an IFC file as the project's next model version.</summary>
        public Sent SendModel(Link link, string ifcPath, string fileName, int tagged, string user, string revitFile, out long compressed)
        {
            byte[] gz;
            using (var ms = new MemoryStream())
            {
                using (var z = new GZipStream(ms, CompressionLevel.Optimal, true))
                using (var f = File.OpenRead(ifcPath))
                    f.CopyTo(z);
                gz = ms.ToArray();
            }
            compressed = gz.Length;
            if (gz.Length > 35 * 1024 * 1024)
                throw new Exception($"The model is {gz.Length / 1048576} MB compressed; a Google Sheet takes about 35 MB. Send a 3D view with fewer elements.");

            var body = new StringBuilder();
            body.Append("{\"model\":{");
            body.Append("\"project_id\":").Append(Json.Quote(link.ProjectId)).Append(',');
            body.Append("\"project_name\":").Append(Json.Quote(link.ProjectName)).Append(',');
            body.Append("\"file_name\":").Append(Json.Quote(fileName)).Append(',');
            body.Append("\"tagged\":").Append(tagged).Append(',');
            body.Append("\"uploaded_by\":").Append(Json.Quote(user)).Append(',');
            body.Append("\"revit_file\":").Append(Json.Quote(revitFile)).Append(',');
            body.Append("\"data\":\"").Append(Convert.ToBase64String(gz)).Append("\"}}");

            // text/plain keeps Apps Script happy (it reads the raw body)
            var content = new StringContent(body.ToString(), Encoding.UTF8, "text/plain");
            var text = Run(async () =>
            {
                var res = await http.PostAsync(url, content).ConfigureAwait(false);
                return await res.Content.ReadAsStringAsync().ConfigureAwait(false);
            });
            var o = Reply(text);
            int.TryParse(o.Str("version"), out var v);
            return new Sent { ModelId = o.Str("model_id"), Version = v };
        }
    }
}
