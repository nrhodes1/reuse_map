using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;

namespace ReuseTool
{
    /// <summary>Pick a material from the Inventory to tag the selected elements with.</summary>
    public class TagForm : Form
    {
        readonly List<Material> all;
        readonly TextBox search = new TextBox();
        readonly ListView list = new ListView();
        public string ChosenId { get; private set; }

        public TagForm(List<Material> materials, int count, string current)
        {
            all = materials;
            Text = $"Tag {count} element{(count == 1 ? "" : "s")} with a reused material";
            Font = new Font("Segoe UI", 9f);
            BackColor = Color.White;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(640, 460);
            MinimumSize = new Size(480, 320);
            KeyPreview = true;

            search.Dock = DockStyle.Top;
            search.Margin = new Padding(12);
            search.TextChanged += (s, e) => Fill();
            search.KeyDown += (s, e) =>
            {
                if (e.KeyCode == Keys.Down && list.Items.Count > 0) { list.Focus(); list.Items[0].Selected = true; e.Handled = true; }
            };

            list.Dock = DockStyle.Fill;
            list.View = View.Details;
            list.FullRowSelect = true;
            list.MultiSelect = false;
            list.HideSelection = false;
            list.BorderStyle = BorderStyle.None;
            list.Columns.Add("ID", 90);
            list.Columns.Add("Material", 230);
            list.Columns.Add("Source", 170);
            list.Columns.Add("This project", 90);
            list.DoubleClick += (s, e) => Choose();

            var ok = new Button { Text = "Tag", DialogResult = DialogResult.None, Width = 90, Height = 30, BackColor = Color.Black, ForeColor = Color.White, FlatStyle = FlatStyle.Flat };
            ok.Click += (s, e) => Choose();
            var clear = new Button { Text = "Clear tag", Width = 90, Height = 30, FlatStyle = FlatStyle.Flat };
            clear.Click += (s, e) => { ChosenId = ""; DialogResult = DialogResult.OK; };
            var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, Width = 90, Height = 30, FlatStyle = FlatStyle.Flat };
            var hint = new Label { AutoSize = true, ForeColor = Color.Gray, Text = string.IsNullOrEmpty(current) ? "" : $"Now: {current}", Padding = new Padding(0, 8, 0, 0) };

            var bar = new FlowLayoutPanel { Dock = DockStyle.Bottom, FlowDirection = FlowDirection.RightToLeft, Height = 48, Padding = new Padding(8) };
            bar.Controls.AddRange(new Control[] { ok, cancel, clear, hint });

            var top = new Panel { Dock = DockStyle.Top, Height = 40, Padding = new Padding(10, 10, 10, 4) };
            search.Dock = DockStyle.Fill;
            top.Controls.Add(search);
            var label = new Label { Dock = DockStyle.Top, Height = 18, ForeColor = Color.Gray, Text = "  Search by ID, material or source", Padding = new Padding(10, 4, 0, 0) };

            Controls.Add(list);
            Controls.Add(top);
            Controls.Add(label);
            Controls.Add(bar);
            AcceptButton = ok;
            CancelButton = cancel;
            Fill();
            Shown += (s, e) => search.Focus();
        }

        void Fill()
        {
            var q = search.Text.Trim().ToLowerInvariant();
            list.BeginUpdate();
            list.Items.Clear();
            foreach (var m in all.Where(m => q == "" || $"{m.Id} {m.Name} {m.Source}".ToLowerInvariant().Contains(q)))
            {
                var item = new ListViewItem(new[] { m.Id, m.Name, m.Source, m.Reserved }) { Tag = m.Id };
                if (m.Reserved != "") item.Font = new Font(list.Font, FontStyle.Bold);
                list.Items.Add(item);
            }
            list.EndUpdate();
            if (list.Items.Count > 0) list.Items[0].Selected = true;
        }

        void Choose()
        {
            if (list.SelectedItems.Count == 0) return;
            ChosenId = (string)list.SelectedItems[0].Tag;
            DialogResult = DialogResult.OK;
        }
    }
}
