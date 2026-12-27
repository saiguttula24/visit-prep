import type { CodeableConcept } from './fhir';

/** The standard codes in the bundles and the plain names that the rules look for. All names are in docs/patients.md. */
const names: Record<string, Record<string, string>> = {
  'http://hl7.org/fhir/sid/icd-10-cm': {
    'E11.9': 'type-2-diabetes',
    'E78.00': 'high-cholesterol',
    'G43.909': 'migraine',
    'I10': 'hypertension',
    'I48.91': 'atrial-fibrillation',
    'J30.9': 'allergic-rhinitis',
    'J44.1': 'copd-flare-up',
    'J44.9': 'copd',
    'J45.40': 'asthma',
    'M17.11': 'knee-osteoarthritis',
    'N18.30': 'chronic-kidney-disease',
    'S93.409A': 'ankle-sprain',
  },
  'http://www.nlm.nih.gov/research/umls/rxnorm': {
    '1246304': 'budesonide-formoterol',
    '1364445': 'apixaban',
    '313161': 'sumatriptan',
    '314076': 'lisinopril',
    '314077': 'lisinopril',
    '485032': 'tiotropium',
    '617311': 'atorvastatin',
    '745678': 'albuterol',
    '861004': 'metformin',
    '866436': 'metoprolol',
    '979492': 'losartan',
  },
  'http://loinc.org': {
    '13955-0': 'hepatitis-c-test',
    '20152-5': 'fev1',
    '2089-1': 'ldl',
    '2708-6': 'oxygen-saturation',
    '2823-3': 'potassium',
    '29463-7': 'weight',
    '4548-4': 'hba1c',
    '51852-2': 'letter',
    '56888-1': 'hiv-test',
    '718-7': 'hemoglobin',
    '82675-0': 'cervical-screening',
    '85354-9': 'blood-pressure',
    '8867-4': 'heart-rate',
    '9318-7': 'urine-albumin',
    '98979-8': 'egfr',
  },
  'http://snomed.info/sct': {
    '1003755004': 'latex',
    '134395001': 'eye-exam',
    '24623002': 'mammogram',
    '266919005': 'smoking-never',
    '401191002': 'foot-exam',
    '716186003': 'no-known-allergies',
    '73761001': 'colonoscopy',
    '8517006': 'smoking-former',
    '91936005': 'penicillin',
    '91939003': 'sulfonamide',
  },
  'http://hl7.org/fhir/sid/cvx': {
    '88': 'flu-vaccine',
    '137': 'hpv-vaccine',
    '139': 'tetanus-vaccine',
    '187': 'shingles-vaccine',
    '216': 'pneumococcal-vaccine',
    '304': 'rsv-vaccine',
  },
};

export function plainName(concept: CodeableConcept): string {
  for (const { system, code } of concept.coding ?? []) {
    const name = names[system]?.[code];
    if (name) return name;
  }
  // Better to stop than to show a line that no rule can see
  throw new Error(`No plain name for ${concept.text}`);
}
