import type { Patient, RecordEntry } from '../contract';
import type { Bundle } from './fhir';
import { toPatient, toRecord } from './normalize';
import daniel from './patients/daniel.json';
import grace from './patients/grace.json';
import james from './patients/james.json';
import maria from './patients/maria.json';
import priya from './patients/priya.json';
import robert from './patients/robert.json';

export const CLINIC_DAY = '2027-01-04';

// In the order of the appointments. TypeScript only sees plain strings in JSON, so the types come from fhir.ts.
const bundles = [maria, james, priya, robert, grace, daniel] as unknown as Bundle[];

const patients = bundles.map((bundle) => toPatient(bundle, CLINIC_DAY));
const records = new Map(bundles.map((bundle) => [bundle.id, toRecord(bundle)]));

export function getPatients(): Patient[] {
  return [...patients];
}

export function getPatient(id: string): Patient | undefined {
  return patients.find((patient) => patient.id === id);
}

export function getRecord(patientId: string): RecordEntry[] {
  const record = records.get(patientId);
  if (!record) throw new Error(`No patient with the id ${patientId}`);
  // A copy, so that nobody can change the order for everybody else
  return [...record];
}
