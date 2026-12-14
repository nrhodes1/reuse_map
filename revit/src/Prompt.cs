using System.Drawing;
using System.Windows.Forms;

namespace ReuseTool
{
    /// <summary>A one-line text prompt (Revit has none).</summary>
    public static class Prompt
    {
        /// <returns>The text, or null when cancelled.</returns>
        public static string Ask(string title, string text, string value)
        {
            using (var f = new Form
            {
                Text = title,
                Font = new Font("Segoe UI", 9f),
                BackColor = Color.White,
                StartPosition = FormStartPosition.CenterScreen,
                FormBorderStyle = FormBorderStyle.FixedDialog,
                MinimizeBox = false,
                MaximizeBox = false,
                ClientSize = new Size(520, 150),
            })
            {
                var label = new Label { Left = 14, Top = 14, Width = 492, Height = 40, Text = text };
                var box = new TextBox { Left = 14, Top = 60, Width = 492, Text = value };
                var ok = new Button { Text = "OK", Left = 326, Top = 104, Width = 86, Height = 30, DialogResult = DialogResult.OK };
                var cancel = new Button { Text = "Cancel", Left = 420, Top = 104, Width = 86, Height = 30, DialogResult = DialogResult.Cancel };
                f.Controls.AddRange(new Control[] { label, box, ok, cancel });
                f.AcceptButton = ok;
                f.CancelButton = cancel;
                return f.ShowDialog() == DialogResult.OK ? box.Text : null;
            }
        }
    }
}
