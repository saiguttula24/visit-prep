// The parts of FHIR R4 that the records use: https://hl7.org/fhir/R4/
// [Something] is a list in FHIR that always has exactly one element here.

export interface Coding {
  system: string;
  code: string;
  display: string;
}

export interface CodeableConcept {
  coding?: Coding[];
  text: string;
}

/** A fixed FHIR word such as 'resolved' or 'H', without a text */
export interface Status {
  coding: [Coding];
}

export interface Quantity {
  value: number;
  unit: string;
}

export interface PatientResource {
  resourceType: 'Patient';
  id: string;
  name: [{ text: string }];
  gender: 'female' | 'male';
  birthDate: string;
}

export interface Appointment {
  resourceType: 'Appointment';
  id: string;
  /** '2027-01-04T09:00:00-05:00' */
  start: string;
  reasonCode: [CodeableConcept];
}

export interface Condition {
  resourceType: 'Condition';
  id: string;
  clinicalStatus: Status;
  code: CodeableConcept;
  /** Often only a year or a month: '2016', '2019-05' */
  onsetDateTime: string;
}

export interface MedicationRequest {
  resourceType: 'MedicationRequest';
  id: string;
  status: 'active' | 'stopped';
  medicationCodeableConcept: CodeableConcept;
  authoredOn: string;
  dosageInstruction: [{ text: string }];
}

/** A refill */
export interface MedicationDispense {
  resourceType: 'MedicationDispense';
  id: string;
  medicationCodeableConcept: CodeableConcept;
  quantity: Quantity;
  daysSupply?: Quantity;
  whenHandedOver: string;
}

export type AllergyIntolerance = {
  resourceType: 'AllergyIntolerance';
  id: string;
  code: CodeableConcept;
} & (
  | { onsetDateTime: string; reaction: [{ manifestation: [CodeableConcept] }] }
  // 'No known allergies' only has the day it was confirmed
  | { recordedDate: string; reaction?: undefined }
);

interface AnyObservation {
  resourceType: 'Observation';
  id: string;
  category: [Status];
  code: CodeableConcept;
  effectiveDateTime: string;
}

/** HbA1c, weight, heart rate */
export interface Measurement extends AnyObservation {
  valueQuantity: Quantity;
  interpretation?: [Status];
  referenceRange?: [{ text: string }];
}

export interface BloodPressure extends AnyObservation {
  /** The upper and the lower number */
  component: [{ valueQuantity: Quantity }, { valueQuantity: Quantity }];
}

/** A result in words: a negative HIV test, a former smoker */
export interface Answer extends AnyObservation {
  valueCodeableConcept: CodeableConcept;
  /** Former smokers: the pack-years and when they quit */
  component?: [{ valueQuantity: Quantity }, { valueDateTime: string }];
}

export type Observation = Measurement | BloodPressure | Answer;

export interface Procedure {
  resourceType: 'Procedure';
  id: string;
  code: CodeableConcept;
  performedDateTime: string;
  outcome: CodeableConcept;
}

export interface Immunization {
  resourceType: 'Immunization';
  id: string;
  vaccineCode: CodeableConcept;
  occurrenceDateTime: string;
  protocolApplied?: [{ doseNumberPositiveInt: number }];
}

export interface Encounter {
  resourceType: 'Encounter';
  id: string;
  type: [CodeableConcept];
  reasonCode: [CodeableConcept];
  period: { start: string };
}

/** A phone call */
export interface Communication {
  resourceType: 'Communication';
  id: string;
  topic: CodeableConcept;
  sent: string;
  payload: [{ contentString: string }];
}

/** A letter, or the note of a visit. A note has a context that points to its visit. */
export interface DocumentReference {
  resourceType: 'DocumentReference';
  id: string;
  type: CodeableConcept;
  description: string;
  content: [{ attachment: Attachment }];
  context?: { encounter: [{ reference: string }] };
}

export interface Attachment {
  contentType: 'text/plain';
  /** The text in base64 */
  data: string;
  title: string;
  creation: string;
}

export type Resource =
  | PatientResource
  | Appointment
  | Condition
  | MedicationRequest
  | MedicationDispense
  | AllergyIntolerance
  | Observation
  | Procedure
  | Immunization
  | Encounter
  | Communication
  | DocumentReference;

export interface Bundle {
  resourceType: 'Bundle';
  id: string;
  entry: { fullUrl: string; resource: Resource }[];
}
