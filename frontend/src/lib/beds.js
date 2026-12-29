import CATALOG from '../../../backend/app/catalog/wards.json';

// The server reads this same file. Every ward gets its own room in the walk-through.
export const WARDS = CATALOG.wards.map((ward) => ({
  ...ward,
  beds: Array.from({ length: ward.beds }, (_, n) => `${ward.code}${n + 1}`),
}));
export const wardOf = (bed) => WARDS.find((ward) => ward.beds.includes(bed));

export const STATUS = {
  free: { label: 'Free', className: 'border-success-line bg-success-soft text-success' },
  taken: { label: 'Taken', className: 'border-line-strong bg-active text-ink-secondary' },
  cleaning: { label: 'Being cleaned', className: 'border-warn-line bg-warn-soft text-warn' },
};

export const freeBeds = (ward, beds) => ward.beds.filter((bed) => beds[bed] === 'free');
/** "3 of 8 free" */
export const freeText = (ward, beds) => `${freeBeds(ward, beds).length} of ${ward.beds.length} free`;
