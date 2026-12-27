export type MedicineGroup =
  | 'ace-inhibitor-or-arb'
  | 'blood-thinner'
  | 'controller-inhaler'
  | 'long-acting-bronchodilator'
  | 'nsaid'
  | 'penicillin'
  | 'rescue-inhaler'
  | 'statin'
  | 'sulfonamide';

// The generic name comes first, then the brand names that people write in letters and say on the phone.
const groups: Record<MedicineGroup, string[]> = {
  'ace-inhibitor-or-arb': [
    'benazepril lotensin', 'captopril', 'enalapril vasotec', 'fosinopril', 'lisinopril zestril prinivil', 'moexipril', 'perindopril',
    'quinapril accupril', 'ramipril altace', 'trandolapril',
    'azilsartan edarbi', 'candesartan atacand', 'irbesartan avapro', 'losartan cozaar', 'olmesartan benicar', 'telmisartan micardis',
    'valsartan diovan entresto',
  ],
  'blood-thinner': [
    'apixaban eliquis', 'dabigatran pradaxa', 'edoxaban savaysa', 'rivaroxaban xarelto', 'warfarin coumadin jantoven',
    'dalteparin fragmin', 'enoxaparin lovenox', 'fondaparinux arixtra',
  ],
  // Everything with an inhaled steroid
  'controller-inhaler': ['beclomethasone', 'budesonide', 'ciclesonide', 'fluticasone', 'mometasone'],
  'long-acting-bronchodilator': [
    'aclidinium', 'glycopyrrolate', 'revefenacin', 'tiotropium spiriva', 'umeclidinium',
    'arformoterol', 'formoterol', 'indacaterol', 'olodaterol', 'salmeterol', 'vilanterol',
  ],
  // Without aspirin on purpose: a low dose is often meant to go with a blood thinner, and labels treat it on its own.
  nsaid: [
    'celecoxib celebrex', 'diclofenac voltaren', 'diflunisal', 'etodolac', 'flurbiprofen', 'ibuprofen advil motrin', 'indomethacin indocin',
    'ketoprofen', 'ketorolac toradol', 'mefenamic', 'meloxicam mobic', 'nabumetone', 'naproxen aleve naprosyn', 'oxaprozin', 'piroxicam',
    'sulindac',
  ],
  penicillin: [
    'amoxicillin amoxil augmentin', 'ampicillin unasyn', 'dicloxacillin', 'nafcillin', 'oxacillin', 'penicillin bicillin',
    'piperacillin zosyn', 'pivmecillinam',
  ],
  'rescue-inhaler': ['albuterol proair proventil ventolin salbutamol', 'levalbuterol xopenex'],
  statin: [
    'atorvastatin lipitor', 'fluvastatin', 'lovastatin', 'pitavastatin livalo', 'pravastatin', 'rosuvastatin crestor', 'simvastatin zocor',
  ],
  // The allergy in these records is to the antibiotics, so water pills and other relatives are left out.
  // Sulfasalazine is in because its label names this allergy.
  sulfonamide: ['sulfacetamide', 'sulfadiazine', 'sulfamethoxazole bactrim septra', 'sulfasalazine azulfidine'],
};

/** Every name with all names of the same medicine: 'motrin' leads to ['ibuprofen', 'advil', 'motrin'] */
const sameMedicine = new Map<string, string[]>();
for (const entry of Object.values(groups).flat()) {
  const names = entry.split(' ');
  for (const name of names) sameMedicine.set(name, names);
}

/** 'budesonide-formoterol' and 'Advil 200 mg' become single words */
const wordsIn = (text: string) => text.toLowerCase().split(/[^a-z]+/).filter(Boolean);

export function isIn(group: MedicineGroup, medicine: string): boolean {
  return wordsIn(medicine).some((word) => groups[group].some((entry) => entry.split(' ').includes(word)));
}

/** The generic names in 'Advil 200 mg'. If no word is known, the first long one is probably the name. */
export function readMedicines(text: string): string[] {
  const words = wordsIn(text);
  const known = words.flatMap((word) => sameMedicine.get(word)?.[0] ?? []);
  return known.length > 0 ? [...new Set(known)] : words.filter((word) => word.length > 3).slice(0, 1);
}

/** Generic name and brand names: ['ibuprofen', 'advil', 'motrin'] */
export function namesOf(medicine: string): string[] {
  return sameMedicine.get(medicine) ?? [medicine];
}
