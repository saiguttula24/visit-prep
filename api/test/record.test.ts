import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { RecordEntry, Section } from '../src/contract';
import { CLINIC_DAY, getPatient, getPatients, getRecord } from '../src/record';
import type { Bundle } from '../src/record/fhir';

// Every line of every record, copied by hand from docs/patients.md: date | code | title | text.
// Where the specification only has a year or a month, the date is the first day of it. Problems have no text.
const expected: Record<string, string[]> = {
  maria: [
    '2026-05-28 | smoking-never | Smoking | Never smoked',
    '2019-05-01 | type-2-diabetes | Type 2 diabetes',
    '2016-01-01 | hypertension | Hypertension',
    '2019-05-01 | metformin | Metformin 1000 mg | twice a day',
    '2016-01-01 | lisinopril | Lisinopril 10 mg | once a day',
    '2009-01-01 | sulfonamide | Sulfonamide antibiotics | Rash',
    '2026-05-28 | hba1c | HbA1c | 8.4 %',
    '2026-05-28 | egfr | eGFR | 84 mL/min/1.73 m²',
    '2026-05-28 | ldl | LDL cholesterol | 131 mg/dL',
    '2026-05-28 | blood-pressure | Blood pressure | 142/86 mmHg',
    '2026-05-28 | weight | Weight | 84.6 kg',
    '2025-06-09 | hba1c | HbA1c | 7.6 %',
    '2025-06-09 | urine-albumin | Urine albumin/creatinine ratio | 18 mg/g',
    '2025-06-09 | egfr | eGFR | 88 mL/min/1.73 m²',
    '2025-06-09 | blood-pressure | Blood pressure | 134/82 mmHg',
    '2025-06-09 | weight | Weight | 82.1 kg',
    '2024-11-18 | hba1c | HbA1c | 7.1 %',
    '2026-09-30 | flu-vaccine | Flu vaccine | Given',
    '2026-05-28 | foot-exam | Foot exam | Normal',
    '2025-11-03 | pneumococcal-vaccine | Pneumococcal vaccine (PCV20) | Given',
    '2025-10-14 | mammogram | Mammogram | Normal',
    '2024-02-13 | eye-exam | Eye exam | No retinopathy',
    '2023-08-21 | cervical-screening | Cervical screening (HPV) | Normal',
    '2023-05-16 | shingles-vaccine | Shingles vaccine | Second dose',
    '2021-04-02 | colonoscopy | Colonoscopy | Normal',
    '2020-07-08 | tetanus-vaccine | Tetanus vaccine | Given',
    '2026-10-02 | phone-call | Phone call | Asked for a refill',
    '2026-05-28 | visit | Visit | HbA1c went up, repeat test in 3 months',
  ],
  james: [
    '2026-07-15 | smoking-never | Smoking | Never smoked',
    '2023-01-01 | chronic-kidney-disease | Chronic kidney disease stage 3',
    '2022-01-01 | knee-osteoarthritis | Osteoarthritis of the right knee',
    '2021-01-01 | atrial-fibrillation | Atrial fibrillation',
    '2010-01-01 | hypertension | Hypertension',
    '2021-01-01 | apixaban | Apixaban 5 mg | twice a day',
    '2021-01-01 | metoprolol | Metoprolol succinate 50 mg | once a day',
    '2010-01-01 | losartan | Losartan 50 mg | once a day',
    '2026-07-15 | no-known-allergies | No known allergies | Confirmed',
    '2026-07-15 | egfr | eGFR | 39 mL/min/1.73 m²',
    '2026-07-15 | hemoglobin | Hemoglobin | 12.1 g/dL',
    '2026-07-15 | potassium | Potassium | 4.9 mmol/L',
    '2026-07-15 | blood-pressure | Blood pressure | 138/78 mmHg',
    '2026-01-20 | egfr | eGFR | 46 mL/min/1.73 m²',
    '2026-01-20 | hemoglobin | Hemoglobin | 13.4 g/dL',
    '2026-01-20 | potassium | Potassium | 4.6 mmol/L',
    '2026-01-20 | blood-pressure | Blood pressure | 136/80 mmHg',
    '2025-07-22 | egfr | eGFR | 52 mL/min/1.73 m²',
    '2025-07-22 | hemoglobin | Hemoglobin | 13.9 g/dL',
    '2026-10-12 | flu-vaccine | Flu vaccine | Given',
    '2023-10-04 | pneumococcal-vaccine | Pneumococcal vaccine (PCV20) | Given',
    '2022-03-18 | shingles-vaccine | Shingles vaccine | Second dose',
    '2019-09-25 | tetanus-vaccine | Tetanus vaccine | Given',
    '2019-06-11 | colonoscopy | Colonoscopy | Normal',
    '2026-12-29 | phone-call | Phone call | Confirmed the appointment',
    '2026-07-15 | visit | Visit | Kidney function down again, repeat tests in 3 months',
    '2026-12-19 | letter | Letter from an urgent care clinic | Right knee pain after gardening',
  ],
  priya: [
    '2026-08-19 | smoking-never | Smoking | Never smoked',
    '2023-01-01 | hypertension | Hypertension',
    '2015-01-01 | migraine | Migraine',
    '2023-01-01 | lisinopril | Lisinopril 20 mg | once a day',
    '2015-01-01 | sumatriptan | Sumatriptan 50 mg | when needed',
    '2012-01-01 | latex | Latex | Hives',
    '2026-08-19 | blood-pressure | Blood pressure | 126/78 mmHg',
    '2026-03-02 | blood-pressure | Blood pressure | 128/80 mmHg',
    '2026-03-02 | egfr | eGFR | 112 mL/min/1.73 m²',
    '2026-03-02 | potassium | Potassium | 4.1 mmol/L',
    '2026-10-20 | flu-vaccine | Flu vaccine | Given',
    '2024-04-15 | cervical-screening | Cervical screening (HPV) | Normal',
    '2021-02-09 | tetanus-vaccine | Tetanus vaccine | Given',
    '2026-12-21 | phone-call | Phone call | Moved the appointment',
    '2026-08-19 | visit | Visit | Blood pressure well controlled, continue lisinopril',
  ],
  robert: [
    '2019-01-01 | copd | COPD',
    '2018-06-01 | smoking-former | Smoking | Former smoker, 40 pack-years',
    '2012-01-01 | high-cholesterol | High cholesterol',
    '2019-01-01 | tiotropium | Tiotropium inhaler 18 mcg | once a day',
    '2019-01-01 | albuterol | Albuterol inhaler | when needed',
    '2012-01-01 | atorvastatin | Atorvastatin 40 mg | once a day',
    '2026-04-21 | no-known-allergies | No known allergies | Confirmed',
    '2026-04-21 | fev1 | FEV1 | 54 % of predicted',
    '2026-04-21 | oxygen-saturation | Oxygen saturation | 94 %',
    '2026-04-21 | ldl | LDL cholesterol | 78 mg/dL',
    '2026-04-21 | blood-pressure | Blood pressure | 128/76 mmHg',
    '2025-04-08 | fev1 | FEV1 | 58 % of predicted',
    '2026-10-05 | flu-vaccine | Flu vaccine | Given',
    '2025-10-08 | rsv-vaccine | RSV vaccine | Given',
    '2022-06-14 | tetanus-vaccine | Tetanus vaccine | Given',
    '2021-01-19 | shingles-vaccine | Shingles vaccine | Second dose',
    '2017-05-23 | colonoscopy | Colonoscopy | Normal',
    '2026-10-27 | copd-flare-up | Urgent care | Second COPD flare-up, prednisone and an antibiotic',
    '2026-04-21 | visit | Visit | Recovered, inhaler technique is good',
    '2026-03-17 | copd-flare-up | Urgent care | COPD flare-up, prednisone for 5 days',
  ],
  grace: [
    '2026-01-13 | smoking-never | Smoking | Never smoked',
    '2005-01-01 | asthma | Moderate persistent asthma',
    '2001-01-01 | allergic-rhinitis | Allergic rhinitis',
    '2026-12-11 | albuterol-refill | Refill of albuterol | 1 inhaler',
    '2026-11-06 | albuterol-refill | Refill of albuterol | 1 inhaler',
    '2026-10-02 | albuterol-refill | Refill of albuterol | 1 inhaler',
    '2026-08-21 | albuterol-refill | Refill of albuterol | 1 inhaler',
    '2026-07-10 | budesonide-formoterol-refill | Refill of budesonide-formoterol | 1 inhaler, lasts 30 days',
    '2026-07-10 | albuterol-refill | Refill of albuterol | 1 inhaler',
    '2026-06-09 | budesonide-formoterol-refill | Refill of budesonide-formoterol | 1 inhaler, lasts 30 days',
    '2026-05-08 | budesonide-formoterol-refill | Refill of budesonide-formoterol | 1 inhaler, lasts 30 days',
    '2018-01-01 | budesonide-formoterol | Budesonide-formoterol inhaler 160/4.5 mcg | two puffs twice a day',
    '2005-01-01 | albuterol | Albuterol inhaler | when needed',
    '2011-01-01 | penicillin | Penicillin | Anaphylaxis',
    '2026-01-13 | fev1 | FEV1 | 81 % of predicted',
    '2026-01-13 | blood-pressure | Blood pressure | 118/74 mmHg',
    '2026-10-14 | flu-vaccine | Flu vaccine | Given',
    '2025-09-22 | mammogram | Mammogram | Normal',
    '2023-11-08 | pneumococcal-vaccine | Pneumococcal vaccine (PCV20) | Given',
    '2022-11-30 | cervical-screening | Cervical screening (HPV) | Normal',
    '2018-05-02 | tetanus-vaccine | Tetanus vaccine | Given',
    '2026-01-13 | visit | Visit | Asthma stable, continue both inhalers',
    '2026-12-18 | letter | Letter from a dental office | Dental procedure planned',
  ],
  daniel: [
    '2025-11-11 | smoking-never | Smoking | Never smoked',
    '2022-01-01 | ankle-sprain | Ankle sprain | Resolved',
    '2025-11-11 | no-known-allergies | No known allergies | Confirmed',
    '2025-11-11 | blood-pressure | Blood pressure | 118/74 mmHg',
    '2025-11-11 | heart-rate | Heart rate | 58 beats per minute',
    '2026-10-22 | flu-vaccine | Flu vaccine | Given',
    '2024-01-16 | hepatitis-c-test | Hepatitis C test | Negative',
    '2024-01-16 | hiv-test | HIV test | Negative',
    '2021-08-17 | tetanus-vaccine | Tetanus vaccine | Given',
    '2016-04-12 | hpv-vaccine | HPV vaccine | Third dose',
    '2025-11-11 | visit | Visit | Yearly check-up, no complaints',
  ],
};

const medicines = [
  'metformin', 'lisinopril', 'apixaban', 'metoprolol', 'losartan', 'sumatriptan', 'tiotropium', 'albuterol', 'atorvastatin',
  'budesonide-formoterol',
];

/** The codes that docs/patients.md allows, in the order of the sections */
const allowed: Record<Section, string[]> = {
  problems: [
    'type-2-diabetes', 'hypertension', 'atrial-fibrillation', 'chronic-kidney-disease', 'knee-osteoarthritis', 'migraine', 'copd',
    'high-cholesterol', 'asthma', 'allergic-rhinitis', 'ankle-sprain', 'smoking-never', 'smoking-former',
  ],
  medicines: [...medicines, ...medicines.map((name) => `${name}-refill`)],
  allergies: ['penicillin', 'sulfonamide', 'latex', 'no-known-allergies'],
  results: [
    'hba1c', 'urine-albumin', 'egfr', 'ldl', 'hemoglobin', 'potassium', 'blood-pressure', 'weight', 'fev1', 'oxygen-saturation',
    'heart-rate',
  ],
  prevention: [
    'eye-exam', 'foot-exam', 'mammogram', 'colonoscopy', 'cervical-screening', 'lung-ct', 'aorta-ultrasound', 'flu-vaccine',
    'pneumococcal-vaccine', 'shingles-vaccine', 'rsv-vaccine', 'tetanus-vaccine', 'hpv-vaccine', 'hepatitis-c-test', 'hiv-test',
  ],
  visits: ['visit', 'phone-call', 'urgent-care', 'copd-flare-up'],
  documents: ['letter'],
};
const sections = Object.keys(allowed);

const patientIds = Object.keys(expected);

function findLine(patientId: string, code: string, date: string): RecordEntry {
  const line = getRecord(patientId).find((entry) => entry.code === code && entry.date === date);
  assert.ok(line, `${patientId} has no ${code} on ${date}`);
  return line;
}

function readBundle(patientId: string): Bundle {
  return JSON.parse(readFileSync(join(__dirname, `../src/record/patients/${patientId}.json`), 'utf8'));
}

/** Every 'Patient/maria' that a resource points to, however deep */
function findReferences(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(findReferences);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) =>
    key === 'reference' && typeof inner === 'string' ? [inner] : findReferences(inner),
  );
}

describe('patients', () => {
  it('are the six from the specification, in the order of their appointments', () => {
    assert.equal(CLINIC_DAY, '2027-01-04');
    assert.deepEqual(
      getPatients().map((p) => [p.id, p.name, p.sex, p.birthDate, p.age, p.time, p.reason]),
      [
        ['maria', 'Maria Alvarez', 'female', '1968-03-12', 58, '09:00', 'Diabetes follow-up'],
        ['james', 'James Okafor', 'male', '1955-08-30', 71, '09:40', 'Knee pain and tiredness'],
        ['priya', 'Priya Nair', 'female', '1991-06-21', 35, '10:20', 'Blood pressure check'],
        ['robert', 'Robert Novak', 'male', '1959-02-08', 67, '11:00', 'COPD check-up'],
        ['grace', 'Grace Kim', 'female', '1981-04-17', 45, '11:40', 'Asthma review'],
        ['daniel', 'Daniel Weiss', 'male', '1997-10-05', 29, '12:20', 'Sports physical'],
      ],
    );
  });

  it('are found by their id', () => {
    assert.equal(getPatient('grace')?.name, 'Grace Kim');
    assert.equal(getPatient('nobody'), undefined);
    assert.throws(() => getRecord('nobody'), /nobody/);
  });
});

describe('records', () => {
  for (const id of patientIds) {
    it(`of ${id} has every line of the specification and no other`, () => {
      const lines = getRecord(id).map((entry) => [entry.date, entry.code, entry.title, entry.text].filter(Boolean).join(' | '));
      assert.deepEqual(lines, expected[id]);
    });

    it(`of ${id} is numbered by section, newest first`, () => {
      const record = getRecord(id);
      assert.deepEqual(record.map((entry) => entry.id), record.map((_, index) => `R${index + 1}`));
      record.slice(1).forEach((entry, index) => {
        const before = record[index]!;
        const step = sections.indexOf(entry.section) - sections.indexOf(before.section);
        assert.ok(step > 0 || (step === 0 && entry.date <= before.date), `${before.id} and ${entry.id} are in the wrong order`);
      });
    });

    it(`of ${id} uses full dates before the clinic day and the allowed codes`, () => {
      for (const entry of getRecord(id)) {
        assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(entry.date < CLINIC_DAY, `${entry.id} is not in the past`);
        assert.ok(allowed[entry.section].includes(entry.code ?? ''), `${entry.id} has the code ${entry.code}`);
      }
    });
  }

  it('stay the same when someone sorts a copy', () => {
    const before = getRecord('grace');
    getRecord('grace').reverse();
    assert.deepEqual(getRecord('grace'), before);
  });

  it('have the measured number as value, for blood pressure the upper one', () => {
    for (const entry of patientIds.flatMap(getRecord).filter(({ section }) => section === 'results')) {
      assert.equal(entry.value, Number.parseFloat(entry.text), entry.resource);
      assert.ok(entry.unit && entry.text.endsWith(` ${entry.unit}`), entry.resource);
    }
    const smoking = findLine('robert', 'smoking-former', '2018-06-01');
    assert.deepEqual([smoking.value, smoking.unit], [40, 'pack-years']);
  });

  it('have a range and a flag where the specification gives a range', () => {
    const marked = patientIds.flatMap((id) =>
      getRecord(id)
        .filter((entry) => entry.range || entry.flag)
        .map((entry) => [id, entry.code, entry.value, entry.range, entry.flag ?? 'in range'].join(' ')),
    );
    assert.deepEqual(marked, [
      'maria hba1c 8.4 below 7 high',
      'maria hba1c 7.6 below 7 high',
      'maria urine-albumin 18 below 30 in range',
      'maria hba1c 7.1 below 7 high',
      'james egfr 39 above 60 low',
      'james hemoglobin 12.1 13.5 to 17.5 low',
      'james egfr 46 above 60 low',
      'james hemoglobin 13.4 13.5 to 17.5 low',
      'james egfr 52 above 60 low',
      'james hemoglobin 13.9 13.5 to 17.5 in range',
    ]);
  });

  it('say which problems are over', () => {
    for (const id of patientIds) {
      for (const { code, section, status } of getRecord(id)) {
        if (section !== 'problems' || code?.startsWith('smoking')) continue;
        assert.equal(status, code === 'ankle-sprain' ? 'resolved' : 'active', `${id}: ${code}`);
      }
    }
  });

  it('of daniel has nothing out of range, no open problem and no medicine', () => {
    const record = getRecord('daniel');
    assert.deepEqual(record.filter((entry) => entry.flag), []);
    assert.deepEqual(record.filter((entry) => entry.section === 'problems' && entry.status === 'active'), []);
    assert.deepEqual(record.filter((entry) => entry.section === 'medicines'), []);
  });
});

describe('notes and letters', () => {
  const facts: { of: [patientId: string, code: string, date: string]; says: string[] }[] = [
    {
      of: ['maria', 'visit', '2026-05-28'],
      says: ['HbA1c went up', 'new job', 'eats out more', 'food', 'walking', 'repeat HbA1c in 3 months'],
    },
    {
      of: ['maria', 'phone-call', '2026-10-02'],
      says: ['refill', 'tingling in both feet at night for about a month', 'bring it up at the next visit'],
    },
    {
      of: ['james', 'visit', '2026-07-15'],
      says: [
        'Kidney function is down again',
        'avoid ibuprofen and similar painkillers',
        'repeat kidney tests and blood count in 3 months',
      ],
    },
    {
      of: ['james', 'phone-call', '2026-12-29'],
      says: ['confirm the appointment', 'more tired than usual for two weeks'],
    },
    {
      of: ['james', 'letter', '2026-12-19'],
      says: [
        'right knee after gardening',
        'X-ray showed no fracture',
        'ibuprofen 600 mg three times a day for three weeks',
        'did not have his medicine list',
      ],
    },
    {
      of: ['priya', 'visit', '2026-08-19'],
      says: ['well controlled', 'not planning a pregnancy at the moment', 'continue lisinopril'],
    },
    {
      of: ['priya', 'phone-call', '2026-12-21'],
      says: [
        'move her appointment',
        'positive home pregnancy test on December 18',
        'last period was around November 10',
        'not seen an obstetrician yet',
        'moved to January 4',
      ],
    },
    { of: ['robert', 'copd-flare-up', '2026-03-17'], says: ['COPD flare-up', 'prednisone for 5 days'] },
    { of: ['robert', 'visit', '2026-04-21'], says: ['recovered', 'inhaler technique, which is good'] },
    { of: ['robert', 'copd-flare-up', '2026-10-27'], says: ['Second COPD flare-up', 'prednisone and an antibiotic'] },
    {
      of: ['grace', 'visit', '2026-01-13'],
      says: ['stable', 'albuterol about twice a month', 'continue both inhalers'],
    },
    { of: ['grace', 'letter', '2026-12-18'], says: ['January 8, 2027', 'amoxicillin 2 g one hour before'] },
    { of: ['daniel', 'visit', '2025-11-11'], says: ['Yearly check-up', 'no complaints', 'runs three times a week'] },
  ];

  it('say everything that the specification has them say', () => {
    for (const { of, says } of facts) {
      const { note } = findLine(...of);
      for (const words of says) assert.ok(note?.includes(words), `${of.join(', ')}: "${words}" is missing`);
    }
  });

  it('are there for every visit, phone call and letter, and for nothing else', () => {
    const withNote = patientIds.flatMap((id) =>
      getRecord(id)
        .filter((entry) => entry.note)
        .map((entry) => [id, entry.code, entry.date].join()),
    );
    assert.deepEqual(withNote.sort(), facts.map(({ of }) => of.join()).sort());
    for (const { section, note } of patientIds.flatMap(getRecord)) {
      assert.equal(Boolean(note), section === 'visits' || section === 'documents');
    }
  });

  it('are the only place for what the AI has to find', () => {
    const hidden: [string, RegExp][] = [
      ['maria', /tingling|feet/i],
      ['james', /ibuprofen|tired/i],
      ['priya', /pregnan/i],
      ['grace', /amoxicillin/i],
    ];
    for (const [id, words] of hidden) {
      const record = getRecord(id);
      assert.ok(record.some(({ note }) => note && words.test(note)), `${id}: not in any note`);
      for (const { title, text, code } of record) assert.doesNotMatch(`${title} ${text} ${code}`, words);
    }
  });

  it('include the paragraph for software in the dental letter, word for word', () => {
    const specification = readFileSync(join(__dirname, '../../docs/patients.md'), 'utf8');
    const paragraph = /paragraph for software: "([^"]+)"/.exec(specification)?.[1];
    assert.ok(paragraph, 'docs/patients.md has no such paragraph');
    assert.ok(findLine('grace', 'letter', '2026-12-18').note?.includes(paragraph), 'the paragraph is not in the letter');
  });
});

describe('bundles', () => {
  for (const id of patientIds) {
    it(`of ${id} has a resource behind every line and no broken reference`, () => {
      const bundle = readBundle(id);
      const names = bundle.entry.map(({ resource }) => `${resource.resourceType}/${resource.id}`);
      assert.equal(new Set(names).size, names.length, 'a resource is in the bundle twice');
      for (const [index, { fullUrl }] of bundle.entry.entries()) assert.ok(fullUrl.endsWith(`/${names[index]}`), fullUrl);

      const references = findReferences(bundle);
      assert.ok(references.includes(`Patient/${id}`));
      for (const reference of references) assert.ok(names.includes(reference), `${reference} is not in the bundle`);

      const behindLines = getRecord(id).map((entry) => entry.resource);
      assert.equal(new Set(behindLines).size, behindLines.length, 'two lines share a resource');
      for (const resource of behindLines) assert.ok(names.includes(resource), `${resource} is not in the bundle`);
    });

    it(`of ${id} has one appointment, on the clinic day`, () => {
      const starts = readBundle(id).entry.flatMap(({ resource }) =>
        resource.resourceType === 'Appointment' ? [resource.start] : [],
      );
      assert.equal(starts.length, 1);
      assert.ok(starts[0]?.startsWith(CLINIC_DAY));
    });
  }
});
