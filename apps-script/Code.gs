/**
 * Reuse Tool · Inventory sheet
 *
 * Turns this Google Sheet into the shared Inventory for the Reuse Tool.
 * 1. Extensions ▸ Apps Script, replace everything with this file, Save.
 * 2. Deploy ▸ New deployment ▸ type: Web app.
 *    Execute as: Me · Who has access: Anyone ▸ Deploy ▸ Authorize.
 * 3. Copy the Web app URL into Reuse Tool ▸ Inventory ▸ Connect.
 *
 * Tabs (Sources, Contacts, Materials, Allocations, Models) are created on first use.
 * Photos are saved to a Drive folder named "Reuse Tool photos", viewable by link.
 * Models sent from the Revit add-in are saved (gzipped IFC) to "Reuse Tool models".
 * Anyone with the web app URL can read and edit the Inventory.
 */

var TABLES = {
  sources: ['Sources', 'source_id', ['source_id', 'name', 'type', 'address', 'lat', 'lng', 'year_built', 'removal_date', 'notes', 'photos']],
  contacts: ['Contacts', 'contact_id', ['contact_id', 'source_id', 'name', 'role', 'organization', 'phone', 'email']],
  materials: ['Materials', 'material_id', ['material_id', 'name', 'source_id', 'status', 'masterformat', 'quantity', 'unit', 'condition', 'dimensions', 'mass_kg', 'via_depot_id', 'transport_mode', 'cost_per_unit', 'new_cost_per_unit', 'new_carbon_per_unit', 'collected_date', 'collected_by', 'notes', 'photos']],
  allocations: ['Allocations', 'allocation_id', ['allocation_id', 'material_id', 'project_id', 'project_name', 'quantity']],
  models: ['Models', 'model_id', ['model_id', 'project_id', 'project_name', 'version', 'file_id', 'file_name', 'size', 'tagged', 'uploaded_at', 'uploaded_by', 'revit_file']],
};
var PHOTO_FOLDER = 'Reuse Tool photos';
var MODEL_FOLDER = 'Reuse Tool models';

function doGet(e) {
  try {
    var p = (e && e.parameter) || {};
    if (p.model) return json(readModel(p.model));
    var out = { reuseTool: 1 };
    Object.keys(TABLES).forEach(function (t) {
      out[t] = readTable(t);
    });
    return json(out);
  } catch (err) {
    return json({ error: String((err && err.message) || err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var body = JSON.parse(e.postData.contents);
    if (body.photo) return json(savePhoto(body.photo));
    if (body.model) return json(saveModel(body.model));
    (body.ops || []).forEach(applyOp);
    return json({ ok: true });
  } catch (err) {
    return json({ error: String((err && err.message) || err) });
  } finally {
    lock.releaseLock();
  }
}

/** Optional: run once from the editor to create the tabs. */
function setup() {
  Object.keys(TABLES).forEach(sheetFor);
}

function sheetFor(table) {
  var def = TABLES[table];
  if (!def) throw new Error('Unknown table ' + table);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(def[0]);
  if (!sh) {
    sh = ss.insertSheet(def[0]);
    sh.getRange(1, 1, 1, def[2].length).setValues([def[2]]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function header(sh) {
  var n = sh.getLastColumn();
  return n ? sh.getRange(1, 1, 1, n).getDisplayValues()[0] : [];
}

function readTable(table) {
  var sh = sheetFor(table);
  var last = sh.getLastRow();
  var cols = sh.getLastColumn();
  if (last < 2 || !cols) return [];
  var values = sh.getRange(1, 1, last, cols).getDisplayValues();
  var head = values[0];
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var row = {};
    var any = false;
    for (var j = 0; j < head.length; j++) {
      var v = String(values[i][j]).trim();
      if (head[j] && v) {
        row[head[j]] = v;
        any = true;
      }
    }
    if (any) rows.push(row);
  }
  return rows;
}

function applyOp(op) {
  var sh = sheetFor(op.table);
  var keyName = TABLES[op.table][1];
  var head = header(sh);
  var keyCol = head.indexOf(keyName);
  if (keyCol < 0) throw new Error(TABLES[op.table][0] + ' needs a ' + keyName + ' column');
  var last = sh.getLastRow();
  var ids = last > 1 ? sh.getRange(2, keyCol + 1, last - 1, 1).getDisplayValues().map(function (r) { return String(r[0]).trim(); }) : [];
  var idx = ids.indexOf(String(op.key));

  if (op.op === 'delete') {
    if (idx >= 0) sh.deleteRow(idx + 2);
    return;
  }
  var row = op.row || {};
  Object.keys(row).forEach(function (k) {
    if (head.indexOf(k) < 0) {
      sh.getRange(1, head.length + 1).setValue(k).setFontWeight('bold');
      head.push(k);
    }
  });
  var values = head.map(function (h) {
    return h && row[h] != null ? String(row[h]) : '';
  });
  var target = idx >= 0 ? idx + 2 : last + 1;
  // stored as plain text, so IDs, codes and dates stay exactly as typed
  sh.getRange(target, 1, 1, head.length).setNumberFormat('@').setValues([values]);
}

function savePhoto(p) {
  var it = DriveApp.getFoldersByName(PHOTO_FOLDER);
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER);
  var blob = Utilities.newBlob(Utilities.base64Decode(p.data), p.mime || 'image/jpeg', p.name || 'photo.jpg');
  var file = folder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    // some Workspace domains don't allow link sharing; the photo is still saved
  }
  return { url: 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1600' };
}

/** A model sent from Revit: gzipped IFC, base64. Gets the next version number for its project. */
function saveModel(m) {
  if (!m.project_id || !m.data) throw new Error('Model needs project_id and data');
  var versions = readTable('models')
    .filter(function (r) { return r.project_id === String(m.project_id); })
    .map(function (r) { return Number(r.version) || 0; });
  var version = (versions.length ? Math.max.apply(null, versions) : 0) + 1;
  var it = DriveApp.getFoldersByName(MODEL_FOLDER);
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder(MODEL_FOLDER);
  var bytes = Utilities.base64Decode(m.data);
  var name = (m.file_name || 'model') + ' v' + version + '.ifc.gz';
  var file = folder.createFile(Utilities.newBlob(bytes, 'application/gzip', name));
  var row = {
    model_id: Utilities.getUuid(),
    project_id: String(m.project_id),
    project_name: m.project_name || '',
    version: String(version),
    file_id: file.getId(),
    file_name: m.file_name || '',
    size: String(bytes.length),
    tagged: m.tagged != null ? String(m.tagged) : '',
    uploaded_at: new Date().toISOString(),
    uploaded_by: m.uploaded_by || '',
    revit_file: m.revit_file || '',
  };
  applyOp({ op: 'upsert', table: 'models', key: row.model_id, row: row });
  return { ok: true, model_id: row.model_id, version: version };
}

/** The app downloads models through here (Drive files can't be fetched cross-origin). */
function readModel(fileId) {
  var file = DriveApp.getFileById(fileId);
  return { name: file.getName(), gz: true, data: Utilities.base64Encode(file.getBlob().getBytes()) };
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
