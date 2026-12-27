import type { Patient, RecordEntry, Section } from '../contract';
import { plainName } from './codes';
import type {
  Answer,
  BloodPressure,
  Bundle,
  Condition,
  DocumentReference,
  Encounter,
  Immunization,
  Measurement,
  MedicationDispense,
  Resource,
} from './fhir';

type Line = Omit<RecordEntry, 'id' | 'resource'>;

const sections: Section[] = ['problems', 'medicines', 'allergies', 'results', 'prevention', 'visits', 'documents'];

export function toPatient(bundle: Bundle, clinicDay: string): Patient {
  const patient = find(bundle, 'Patient');
  const appointment = find(bundle, 'Appointment');
  return {
    id: patient.id,
    name: patient.name[0].text,
    sex: patient.gender,
    birthDate: patient.birthDate,
    age: ageOn(clinicDay, patient.birthDate),
    // Cut out as it is written, so the time zone of the server does not matter
    time: appointment.start.slice(11, 16),
    reason: appointment.reasonCode[0].text,
  };
}

export function toRecord(bundle: Bundle): RecordEntry[] {
  const notes = visitNotes(bundle);
  const lines: Omit<RecordEntry, 'id'>[] = [];
  for (const { resource } of bundle.entry) {
    const line = toLine(resource, notes);
    if (line) lines.push({ ...line, resource: `${resource.resourceType}/${resource.id}` });
  }
  // Lines with the same date stay in the order of the bundle
  lines.sort((a, b) => sections.indexOf(a.section) - sections.indexOf(b.section) || newestFirst(a.date, b.date));
  return lines.map((line, index) => ({ id: `R${index + 1}`, ...line }));
}

function toLine(resource: Resource, notes: Map<string, DocumentReference>): Line | undefined {
  switch (resource.resourceType) {
    case 'Condition':
      return problem(resource);

    case 'MedicationRequest':
      return {
        section: 'medicines',
        date: fullDate(resource.authoredOn),
        title: resource.medicationCodeableConcept.text,
        text: resource.dosageInstruction[0].text,
        code: plainName(resource.medicationCodeableConcept),
        status: resource.status,
      };

    case 'MedicationDispense':
      return refill(resource);

    case 'AllergyIntolerance':
      return {
        section: 'allergies',
        date: fullDate(resource.reaction ? resource.onsetDateTime : resource.recordedDate),
        title: resource.code.text,
        text: resource.reaction ? resource.reaction[0].manifestation[0].text : 'Confirmed',
        code: plainName(resource.code),
        status: 'active',
      };

    case 'Observation':
      if ('valueQuantity' in resource) return measurement(resource);
      if ('valueCodeableConcept' in resource) return answer(resource);
      return bloodPressure(resource);

    case 'Procedure':
      return {
        section: 'prevention',
        date: resource.performedDateTime,
        title: resource.code.text,
        text: resource.outcome.text,
        code: plainName(resource.code),
      };

    case 'Immunization':
      return vaccine(resource);

    case 'Encounter':
      return visit(resource, notes.get(`Encounter/${resource.id}`));

    case 'Communication':
      return {
        section: 'visits',
        date: resource.sent,
        title: 'Phone call',
        text: resource.topic.text,
        note: resource.payload[0].contentString,
        code: 'phone-call',
      };

    case 'DocumentReference':
      // The note of a visit is shown with the visit
      return resource.context ? undefined : letter(resource);

    case 'Patient':
    case 'Appointment':
      return undefined;
  }
}

function problem(condition: Condition): Line {
  const resolved = condition.clinicalStatus.coding[0].code === 'resolved';
  return {
    section: 'problems',
    date: fullDate(condition.onsetDateTime),
    title: condition.code.text,
    text: resolved ? 'Resolved' : '',
    code: plainName(condition.code),
    status: resolved ? 'resolved' : 'active',
  };
}

function refill({ medicationCodeableConcept, quantity, daysSupply, whenHandedOver }: MedicationDispense): Line {
  const name = plainName(medicationCodeableConcept);
  const amount = `${quantity.value} ${quantity.unit}`;
  return {
    section: 'medicines',
    date: whenHandedOver,
    title: `Refill of ${name}`,
    text: daysSupply ? `${amount}, lasts ${daysSupply.value} ${daysSupply.unit}` : amount,
    code: `${name}-refill`,
  };
}

function measurement(resource: Measurement): Line {
  const { value, unit } = resource.valueQuantity;
  const mark = resource.interpretation?.[0].coding[0].code;
  return {
    section: 'results',
    date: resource.effectiveDateTime,
    title: resource.code.text,
    text: `${value} ${unit}`,
    code: plainName(resource.code),
    value,
    unit,
    range: resource.referenceRange?.[0].text,
    flag: mark === 'H' ? 'high' : mark === 'L' ? 'low' : undefined,
  };
}

function bloodPressure(resource: BloodPressure): Line {
  const [upper, lower] = resource.component;
  const { value, unit } = upper.valueQuantity;
  return {
    section: 'results',
    date: resource.effectiveDateTime,
    title: resource.code.text,
    text: `${value}/${lower.valueQuantity.value} ${unit}`,
    code: plainName(resource.code),
    value,
    unit,
  };
}

function answer(resource: Answer): Line {
  if (resource.category[0].coding[0].code === 'social-history') return smoking(resource);
  return {
    section: 'prevention',
    date: resource.effectiveDateTime,
    title: resource.code.text,
    text: resource.valueCodeableConcept.text,
    code: plainName(resource.code),
  };
}

function smoking(resource: Answer): Line {
  const line = {
    section: 'problems',
    title: resource.code.text,
    text: resource.valueCodeableConcept.text,
    code: plainName(resource.valueCodeableConcept),
  } as const;
  if (!resource.component) return { ...line, date: resource.effectiveDateTime };
  const [{ valueQuantity: { value, unit } }, { valueDateTime: quit }] = resource.component;
  return { ...line, date: fullDate(quit), text: `${line.text}, ${value} ${unit}`, value, unit };
}

function vaccine(immunization: Immunization): Line {
  const dose = immunization.protocolApplied?.[0].doseNumberPositiveInt;
  return {
    section: 'prevention',
    date: immunization.occurrenceDateTime,
    title: immunization.vaccineCode.text,
    text: dose ? `${['First', 'Second', 'Third'][dose - 1]} dose` : 'Given',
    code: plainName(immunization.vaccineCode),
  };
}

function visit(encounter: Encounter, note?: DocumentReference): Line {
  const title = encounter.type[0].text;
  const reason = encounter.reasonCode[0];
  return {
    section: 'visits',
    date: encounter.period.start,
    title,
    text: note?.description ?? reason.text,
    note: note && readText(note),
    // Of all reasons for a visit, only a COPD flare-up has a code
    code: reason.coding ? plainName(reason) : title === 'Urgent care' ? 'urgent-care' : 'visit',
  };
}

function letter(document: DocumentReference): Line {
  const { title, creation } = document.content[0].attachment;
  return {
    section: 'documents',
    date: creation,
    title,
    text: document.description,
    note: readText(document),
    code: plainName(document.type),
  };
}

/** The notes by the visit they belong to: 'Encounter/maria-visit-2026-05-28' */
function visitNotes(bundle: Bundle): Map<string, DocumentReference> {
  const notes = new Map<string, DocumentReference>();
  for (const { resource } of bundle.entry) {
    if (resource.resourceType === 'DocumentReference' && resource.context) {
      notes.set(resource.context.encounter[0].reference, resource);
    }
  }
  return notes;
}

function readText(document: DocumentReference): string {
  return Buffer.from(document.content[0].attachment.data, 'base64').toString('utf8');
}

function find<Type extends Resource['resourceType']>(bundle: Bundle, type: Type): Extract<Resource, { resourceType: Type }> {
  const entry = bundle.entry.find(({ resource }) => resource.resourceType === type);
  if (!entry) throw new Error(`${bundle.id} has no ${type}`);
  return entry.resource as Extract<Resource, { resourceType: Type }>;
}

function newestFirst(a: string, b: string): number {
  return a === b ? 0 : a < b ? 1 : -1;
}

/** FHIR dates can be a year or a month only: '2016' becomes '2016-01-01', '2019-05' becomes '2019-05-01' */
function fullDate(date: string): string {
  return `${date}-01-01`.slice(0, 10);
}

function ageOn(day: string, birthDate: string): number {
  const years = Number(day.slice(0, 4)) - Number(birthDate.slice(0, 4));
  const birthdayStillToCome = day.slice(5) < birthDate.slice(5);
  return birthdayStillToCome ? years - 1 : years;
}
