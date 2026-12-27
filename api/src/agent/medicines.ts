// Finds medicines in a text. No list is complete, so the typical endings count as well: "-statin" or "-cillin" also catch
// a medicine that the AI made up for this patient.

const NAMES = [
  'acetaminophen', 'albuterol', 'allopurinol', 'amiodarone', 'amitriptyline', 'aspirin', 'budesonide', 'bupropion', 'carvedilol', 'celecoxib',
  'cetirizine', 'chlorthalidone', 'clonidine', 'clopidogrel', 'codeine', 'dabigatran', 'digoxin', 'diltiazem', 'ezetimibe', 'fentanyl', 'formoterol',
  'gabapentin', 'glimepiride', 'glipizide', 'glyburide', 'hydralazine', 'indomethacin', 'insulin', 'ketorolac', 'labetalol', 'levothyroxine', 'lithium',
  'loratadine', 'meloxicam', 'methotrexate', 'methyldopa', 'morphine', 'naproxen', 'nitrofurantoin', 'nitroglycerin', 'pregabalin', 'salmeterol',
  'spironolactone', 'sulfonamide', 'tamsulosin', 'tramadol', 'trimethoprim', 'umeclidinium', 'venlafaxine', 'verapamil', 'vilanterol', 'warfarin', 'zolpidem',
];

const ENDINGS = [
  'azole', 'caine', 'cillin', 'codone', 'cycline', 'dipine', 'fenac', 'floxacin', 'formin', 'gliflozin', 'gliptin', 'glutide', 'lukast', 'mycin', 'olol',
  'oxetine', 'parin', 'pril', 'profen', 'sartan', 'semide', 'setron', 'solone', 'sone', 'statin', 'talopram', 'thiazide', 'tidine', 'traline', 'triptan',
  'tropium', 'xaban', 'zepam', 'zolam',
];

/** Brand names, and names that are only common outside the United States */
const SAME_AS: Record<string, string> = {
  advil: 'ibuprofen', aleve: 'naproxen', augmentin: 'amoxicillin', coumadin: 'warfarin', cozaar: 'losartan', eliquis: 'apixaban', glucophage: 'metformin',
  imitrex: 'sumatriptan', lantus: 'insulin', lipitor: 'atorvastatin', motrin: 'ibuprofen', ozempic: 'semaglutide', paracetamol: 'acetaminophen',
  prinivil: 'lisinopril', proair: 'albuterol', proventil: 'albuterol', salbutamol: 'albuterol', spiriva: 'tiotropium', symbicort: 'budesonide',
  toprol: 'metoprolol', tylenol: 'acetaminophen', ventolin: 'albuterol', xarelto: 'rivaroxaban', zestril: 'lisinopril', zithromax: 'azithromycin',
};

/** "Metoprolol succinate" and "losartan potassium" are the full names of metoprolol and losartan. */
const SALT = ' (?:hydrochloride|potassium|sodium|succinate|tartrate)';

/** For a regular expression without regard to upper and lower case. "A statin" is a group of medicines and does not count. */
export const MEDICINE = `(?:${[...NAMES, ...Object.keys(SAME_AS)].join('|')}|[a-z]{2,}(?:${ENDINGS.join('|')}))(?:${SALT})?`;

export function toGenericName(name: string): string {
  const lower = name.toLowerCase().replace(new RegExp(`${SALT}$`), '');
  return SAME_AS[lower] ?? lower;
}
