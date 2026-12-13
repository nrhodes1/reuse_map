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

/** Columns handled specially; anything else in the sheet is shown as-is. */
export const MATERIAL_FIELDS = [
  'material_id', 'name', 'source_id', 'via_yard_id', 'masterformat', 'quantity', 'unit',
  'mass_kg', 'cost_per_unit', 'new_cost_per_unit', 'new_carbon_per_unit', 'transport_mode',
  'collected_date', 'collected_by', 'condition', 'photo_url', 'notes',
];
export const SOURCE_FIELDS = [
  'source_id', 'name', 'type', 'address', 'lat', 'lng', 'year_built', 'contact', 'photo_url', 'notes',
];
