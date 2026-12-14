/** Bold, playful source colours, assigned in order. */
export const PALETTE = [
  '#2F5BFF', // cobalt
  '#FF4A1C', // tomato
  '#00B86B', // green
  '#FFC400', // yellow
  '#FF4FA3', // pink
  '#8A3FFC', // violet
  '#00B2CC', // teal
  '#FF8A00', // orange
  '#8CC800', // lime
  '#9E1F4F', // maroon
];

/**
 * Transport emission factors, kg CO2e per tonne-km.
 * Approximate freight averages (UK DESNZ / GLEC style); edit to suit.
 */
export const TRANSPORT_FACTORS: Record<string, number> = {
  truck: 0.107,
  van: 0.58,
  rail: 0.028,
  ship: 0.016,
  barge: 0.03,
  air: 1.13,
};

export const MASTERFORMAT: Record<string, string> = {
  '02': 'Existing Conditions',
  '03': 'Concrete',
  '04': 'Masonry',
  '05': 'Metals',
  '06': 'Wood, Plastics, Composites',
  '07': 'Thermal & Moisture',
  '08': 'Openings',
  '09': 'Finishes',
  '10': 'Specialties',
  '11': 'Equipment',
  '12': 'Furnishings',
  '13': 'Special Construction',
  '14': 'Conveying',
  '21': 'Fire Suppression',
  '22': 'Plumbing',
  '23': 'HVAC',
  '26': 'Electrical',
  '31': 'Earthwork',
  '32': 'Exterior Improvements',
};

export function division(code?: string): { code: string; name: string } | null {
  if (!code) return null;
  const d = code.trim().slice(0, 2);
  if (!/^\d\d$/.test(d)) return null;
  return { code: d, name: MASTERFORMAT[d] ?? `Division ${d}` };
}

/**
 * Common MasterFormat sections for reclaimed materials, for the on-site picker.
 * Any other code can be typed in.
 */
export const SECTIONS: Record<string, [string, string][]> = {
  '03': [['03 30 00', 'Cast-in-place concrete'], ['03 40 00', 'Precast concrete']],
  '04': [['04 21 13', 'Brick'], ['04 22 00', 'Concrete block'], ['04 40 00', 'Stone'], ['04 43 00', 'Stone masonry']],
  '05': [['05 12 00', 'Structural steel'], ['05 40 00', 'Cold-formed framing'], ['05 51 00', 'Metal stairs'], ['05 52 00', 'Railings'], ['05 50 00', 'Metal fabrications']],
  '06': [['06 10 00', 'Rough carpentry'], ['06 13 00', 'Heavy timber'], ['06 18 00', 'Glulam'], ['06 20 00', 'Finish carpentry'], ['06 40 00', 'Architectural woodwork']],
  '07': [['07 21 00', 'Insulation'], ['07 31 00', 'Shingles & shakes'], ['07 32 00', 'Roof tiles'], ['07 41 00', 'Metal roof panels'], ['07 46 23', 'Wood siding'], ['07 46 00', 'Siding']],
  '08': [['08 11 00', 'Metal doors & frames'], ['08 14 00', 'Wood doors'], ['08 51 13', 'Steel windows'], ['08 52 00', 'Wood windows'], ['08 50 00', 'Windows'], ['08 71 00', 'Door hardware'], ['08 80 00', 'Glazing']],
  '09': [['09 29 00', 'Gypsum board'], ['09 30 00', 'Tile'], ['09 51 00', 'Acoustic ceilings'], ['09 64 00', 'Wood flooring'], ['09 65 00', 'Resilient flooring'], ['09 68 00', 'Carpet']],
  '10': [['10 11 00', 'Boards & displays'], ['10 14 00', 'Signage'], ['10 21 00', 'Toilet partitions'], ['10 28 00', 'Bath accessories'], ['10 51 00', 'Lockers']],
  '11': [['11 40 00', 'Kitchen equipment']],
  '12': [['12 35 00', 'Casework'], ['12 50 00', 'Furniture'], ['12 93 00', 'Site furnishings']],
  '22': [['22 41 00', 'Plumbing fixtures'], ['22 42 00', 'Commercial fixtures']],
  '23': [['23 30 00', 'Air distribution'], ['23 80 00', 'HVAC equipment']],
  '26': [['26 51 00', 'Interior lighting'], ['26 56 00', 'Exterior lighting'], ['26 20 00', 'Electrical distribution']],
  '32': [['32 14 00', 'Unit paving'], ['32 31 00', 'Fences & gates'], ['32 32 00', 'Retaining walls']],
};
/** Divisions shown first in the picker. */
export const PICKER_DIVISIONS = ['04', '05', '06', '07', '08', '09', '10', '12', '22', '26', '03', '23', '32', '11'];

export const UNITS = ['ea', 'sf', 'lf', 'bf', 'm²', 'm', 'm³', 'kg', 't'];
export const CONDITIONS = ['Good', 'Fair', 'Poor'];
export const STATUSES: [string, string][] = [
  ['in_building', 'In building'],
  ['available', 'Available'],
];

/**
 * Inventory Google Sheet (Apps Script web app URL). Set this to give
 * everyone using the site the shared Inventory without connecting by hand.
 */
export const INVENTORY_URL = '';

/** Columns handled specially; anything else in the sheet is shown as-is. */
export const MATERIAL_FIELDS = [
  'material_id', 'uid', 'name', 'source_id', 'via_depot_id', 'masterformat', 'quantity', 'unit',
  'mass_kg', 'cost_per_unit', 'new_cost_per_unit', 'new_carbon_per_unit', 'transport_mode',
  'status', 'collected_date', 'collected_by', 'condition', 'dimensions', 'photos', 'notes',
  'created_at', 'updated_at',
];
export const SOURCE_FIELDS = [
  'source_id', 'uid', 'name', 'type', 'address', 'lat', 'lng', 'year_built', 'removal_date', 'photos', 'notes',
  'created_at', 'updated_at',
];

/** Project phases, in order. */
export const PHASES: [string, string][] = [
  ['PD', 'Pre-design'],
  ['SD', 'Schematic design'],
  ['DD', 'Design development'],
  ['CD', 'Construction documents'],
  ['CA', 'Construction'],
  ['Done', 'Complete'],
];
