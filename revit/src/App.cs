using System;
using System.Reflection;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Autodesk.Revit.UI;

namespace ReuseTool
{
    /// <summary>Adds the Reuse Tool tab: Link · Tag · Send.</summary>
    public class App : IExternalApplication
    {
        public Result OnStartup(UIControlledApplication app)
        {
            const string tab = "Reuse Tool";
            try { app.CreateRibbonTab(tab); } catch { /* already there */ }
            var panel = app.CreateRibbonPanel(tab, "Reuse");
            var dll = Assembly.GetExecutingAssembly().Location;

            Add(panel, "Link", "Link", typeof(LinkCommand), dll, "Link this model to a project in Reuse Tool (paste the code from the app).", "#111111");
            Add(panel, "Tag", "Tag", typeof(TagCommand), dll, "Tag the selected elements with a reused material from the Inventory.", "#FF6A3D");
            Add(panel, "Send", "Send", typeof(SendCommand), dll, "Export to IFC and send to the app as a new version.", "#2F5BFF");
            return Result.Succeeded;
        }

        public Result OnShutdown(UIControlledApplication app) => Result.Succeeded;

        static void Add(RibbonPanel panel, string id, string text, Type cmd, string dll, string tip, string color)
        {
            var b = new PushButtonData("ReuseTool." + id, text, dll, cmd.FullName)
            {
                ToolTip = tip,
                LargeImage = Icon(text.Substring(0, 1), color, 32),
                Image = Icon(text.Substring(0, 1), color, 16),
            };
            panel.AddItem(b);
        }

        /// <summary>A coloured dot with a letter, drawn here so the add-in ships as one DLL.</summary>
        static BitmapSource Icon(string letter, string color, int size)
        {
            var v = new DrawingVisual();
            using (var g = v.RenderOpen())
            {
                var brush = (Brush)new BrushConverter().ConvertFromString(color);
                g.DrawEllipse(brush, null, new Point(size / 2.0, size / 2.0), size / 2.0, size / 2.0);
                var t = new FormattedText(letter, System.Globalization.CultureInfo.InvariantCulture, FlowDirection.LeftToRight,
                    new Typeface(new FontFamily("Segoe UI"), FontStyles.Normal, FontWeights.Bold, FontStretches.Normal), size * 0.55, Brushes.White, 1.0);
                g.DrawText(t, new Point((size - t.Width) / 2, (size - t.Height) / 2));
            }
            var bmp = new RenderTargetBitmap(size, size, 96, 96, PixelFormats.Pbgra32);
            bmp.Render(v);
            bmp.Freeze();
            return bmp;
        }
    }
}
