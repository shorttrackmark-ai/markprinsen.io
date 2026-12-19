// Ordovia Next – the domain model shared by the Worker and the web app.
//
// Seven concepts, nothing more:
//   Organisation  people, departments (with a manager) and roles
//   Form          what information, in which format (kind "register" = long-lived records such as suppliers)
//   Process       an ordered list of steps with routes; who does what, when
//   Case          one run of a process, with its tasks and data
//   Record        a submitted register form (an object that lives on: a supplier, a machine)
//   Event         the audit trail: every change, hash-chained so it cannot be altered unnoticed
//   Definition    forms and processes share one lifecycle: draft → active (versioned) → archived,
//                 with an owner and a review date

export type Status = 'draft' | 'active' | 'archived';

export interface Definition {
  id: number;
  name: string;
  description: string;
  owner: number | null;        // person responsible (ISO: process owner)
  department: string | null;
  status: Status;
  version: number;             // last published version (0 = never published)
  review_at: string | null;    // next review date (YYYY-MM-DD)
  updated_at: string;
  dirty?: boolean;             // draft differs from the published version
}

// ---------------------------------------------------------------- conditions (rule builder)
export type Op = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'filled' | 'empty' | 'contains';
export interface Clause { field: string; op: Op; value?: string | number | boolean | null }
/** All clauses must hold ("and"); `any: true` means at least one ("or"). `formula` is the expert escape hatch. */
export interface Cond { clauses: Clause[]; any?: boolean; formula?: string }

// ---------------------------------------------------------------- forms
export type FieldType = 'text' | 'textarea' | 'number' | 'date' | 'choice' | 'multi' | 'yesno' | 'person' | 'record' | 'calc' | 'section' | 'scan' | 'email' | 'phone' | 'amount' | 'info';
export interface Field {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  help?: string;
  options?: string[];          // choice / multi
  min?: number | null;         // number: value; text: length
  max?: number | null;
  formula?: string;            // calc
  showWhen?: Cond | null;      // visibility rule
  editWhen?: Cond | null;      // editable only while this holds; otherwise shown read-only
  text?: string;               // info: the explanation text
  rule?: Cond | null;          // validation rule; message below
  ruleMessage?: string;
  role?: string | null;        // person: only people with this role
  recordForm?: number | null;  // record: link to a register form
  half?: boolean;              // half width
}
/** Elements that show something but hold no value. */
export const isLayout = (f: { type: string }) => f.type === 'section' || f.type === 'info';
export interface FormBody { kind: 'step' | 'register'; fields: Field[] }
export type Form = Definition & FormBody;

// ---------------------------------------------------------------- processes
export type Assignee =
  | { kind: 'starter' }                    // whoever started the case
  | { kind: 'manager' }                    // manager of the starter's department
  | { kind: 'role'; role: string }         // anyone with this role
  | { kind: 'person'; personId: number }
  | { kind: 'field'; field: string };      // the person chosen in an earlier field

export type StepType = 'task' | 'approval' | 'automation' | 'register' | 'end';
/** A register action: find, create or change an item of a class (a supplier, a machine …) from inside a process. */
export interface RegisterAction {
  form: number | null;                         // the class (register form)
  mode: 'find' | 'create' | 'update';
  /** find: the register field that is compared … */ match?: string;
  /** … with the outcome of this expression over the case data (e.g. a field of the request form) */ value?: string;
  /** update: the case value holding the item to change (a field of type "register", or the result of a find) */ target?: string;
  /** create / update: which register field gets which value (each value is a case field or a formula) */ map?: { field: string; value: string }[];
  /** the name under which the item is kept in the case: as = its id, as.field = its values (empty when nothing was found) */ as?: string;
}
export interface Route { when: Cond; goto: string }
export interface Step {
  id: string;
  type: StepType;
  name: string;
  instructions?: string;        // the work instruction, shown in the task and in the handbook
  formId?: number | null;       // task: the form to fill
  assignee?: Assignee;          // task / approval
  dueDays?: number | null;      // task / approval: deadline in working days
  set?: { key: string; formula: string }[];   // automation: calculate values
  register?: RegisterAction;    // register: find, create or change an item
  routes?: Route[];             // first matching route wins …
  next?: string | null;         // … otherwise this step (null/undefined = the following step in the list; '' = nothing follows)
  outcome?: string;             // end: the result, e.g. "Approved"
  x?: number; y?: number;       // the place of the block on the canvas
}
export interface ProcessBody {
  purpose: string;
  scope: string;
  startForm: number | null;     // the request form: input of the process
  starters: string[];           // roles that may start it (empty = everyone)
  steps: Step[];
}
export type Process = Definition & ProcessBody;

// ---------------------------------------------------------------- runtime
export type CaseStatus = 'open' | 'done' | 'stuck' | 'cancelled';
export interface Task {
  id: number; case_id: number; step_id: string; name: string; type: StepType;
  assignee: Assignee; status: 'open' | 'done'; due_at: string | null;
  done_by: number | null; done_at: string | null; created_at: string;
}

export interface Person { id: number; name: string; email: string; department: string | null; roles: string[]; admin: boolean; active: boolean }
export interface Department { name: string; manager: number | null }

export const KEY_RE = /^[a-z][a-z0-9_]{0,40}$/;
