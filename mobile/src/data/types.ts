// Shapes returned by the MedNexus backend (backend/src/modules/*).

export type Risk = 'CRITICAL' | 'MODERATE' | 'LOW';
export type Severity = 'NOT_SERIOUS' | 'SEE_DOCTOR' | 'EMERGENCY';
export type ChatAction = { label: string; action: 'book' | 'remind' | 'sos' };

export interface EmergencyContact {
  id: string;
  name: string;
  phone: string;
  priority: number;
}

export interface Profile {
  id: string;
  phone: string;
  name: string;
  role: 'USER' | 'DOCTOR' | 'ADMIN';
  doctorVerified: boolean;
  lang: string;
  dateOfBirth: string | null;
  bloodGroup: string | null;
  allergies: string[];
  conditions: string[];
  trustedHospitalName: string | null;
  trustedHospitalPhone: string | null;
  familyDoctor: { id: string; name: string; phone: string } | null;
  emergencyContacts: EmergencyContact[];
}

export type DoseState = 'TAKEN' | 'MISSED' | 'DUE' | 'UPCOMING';

export interface Dose {
  medicineId: string;
  name: string;
  purpose?: string | null;
  dose: string;
  time: string;
  clock: string;
  part: 'morning' | 'afternoon' | 'night';
  scheduledFor: string;
  state: DoseState;
  takenAt: string | null;
}

export interface Medicine {
  id: string;
  name: string;
  purpose?: string | null;
  dose: string;
  times: string[];
}

export interface Appointment {
  id: string;
  startsAt: string;
  token: number;
  reason: string | null;
  status: 'BOOKED' | 'CANCELLED' | 'DONE';
  doctor: { id: string; name: string };
}

export interface ChatMessage {
  id: string;
  role: 'USER' | 'ASSISTANT';
  text: string;
  severity: Severity | null;
  actions: ChatAction[] | null;
  imageKey?: string | null;
  createdAt: string;
}

export interface ReportValue {
  id: string;
  name: string;
  value: number;
  unit: string;
  refLow: number;
  refHigh: number;
  abnormal: boolean;
}

export type CaptureKind = 'REPORT' | 'STRIP' | 'XRAY' | 'SYMPTOM';

export interface Report {
  id: string;
  kind: CaptureKind;
  title: string;
  note: string;
  reviewed: boolean;
  createdAt: string;
  imageUrl: string;
  values: ReportValue[];
}

export interface Metric {
  type: string;
  unit: string | null;
  points: { value: number; at: string }[];
  changePct: number | null;
}

export interface TimelineEvent {
  id: string;
  at: string;
  title: string;
  tag: { text: string; tone: 'success' | 'danger' | 'warning' | 'info' };
}

export interface FamilyLink {
  id: string;
  caregiverId: string;
  patientId: string;
  relation: string;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED';
  missedDoseAlertMins: number;
  patient?: { id: string; name: string; dateOfBirth: string | null; conditions: string[] };
  caregiver?: { id: string; name: string; phone: string };
}

export interface FamilyOverview {
  patient: {
    id: string;
    name: string;
    phone: string;
    conditions: string[];
    trustedHospitalName: string | null;
    trustedHospitalPhone: string | null;
    familyDoctor: { name: string } | null;
    emergencyContacts: EmergencyContact[];
  };
  doses: Dose[];
  missed: { id: string; medicine: string; scheduledFor: string }[];
  checks: { id: string; summary: string[]; suggestion: string; risk: Risk; status: string; doctorNote: string | null; createdAt: string }[];
  setup: { familyDoctor: string | null; trustedHospital: string | null; emergencyContacts: string[]; medicines: number };
}

export interface Suggestion {
  id: string;
  sourceType: string;
  summary: string[];
  suggestion: string;
  risk: Risk;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
}

export interface DoctorPatient {
  id: string;
  name: string;
  age: number | null;
  conditions: string[];
  risk: Risk | null;
  headline: string;
  pending: Suggestion[];
}

export interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}
