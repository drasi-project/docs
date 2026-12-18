// A small model of the incident-alert query on the Continuous Queries concept page. It evaluates the query over
// each state, so the polled snapshots and the Continuous Query's result changes always agree.

export interface IncidentRow {
  key: string;
  employee: string;
  manager: string;
  region: string;
  severity: string;
}

export interface IncidentChange {
  kind: 'added' | 'updated' | 'removed';
  row: IncidentRow;
  fields?: Array<{ name: keyof IncidentRow; from: string; to: string }>;
}

interface Incident {
  type: string;
  severity: string;
  region: string;
  ended: boolean;
}

interface IncidentState {
  office: Record<string, string>;
  incidents: Record<string, Incident>;
}

export interface IncidentStep {
  label: string;
  description: string;
  rows: IncidentRow[];
  changes: IncidentChange[];
  previous: number;
}

const manager = 'Allen';
const team = ['Allen', 'Bob', 'Claire'];
const regions: Record<string, string> = { 'Los Angeles': 'Southern California', Seattle: 'Pacific Northwest' };

export const incidentQuery = `MATCH
  (e:Employee)-[:ASSIGNED_TO]->(t:Team),
  (m:Employee)-[:MANAGES]->(t:Team),
  (e:Employee)-[:LOCATED_IN]->(:Building)-[:LOCATED_IN]->(r:Region),
  (i:Incident {type:'environmental'})-[:OCCURS_IN]->(r:Region)
WHERE
  elementId(e) <> elementId(m) AND i.severity IN ['critical', 'extreme'] AND i.endTimeMs IS NULL
RETURN
  m.name AS ManagerName, e.name AS EmployeeName,
  r.name AS RegionName, i.severity AS IncidentSeverity`;

export function employeesAtRisk(state: IncidentState): IncidentRow[] {
  const rows: IncidentRow[] = [];
  for (const employee of team) {
    if (employee === manager) continue;
    const region = regions[state.office[employee]];
    for (const [id, incident] of Object.entries(state.incidents)) {
      if (incident.type !== 'environmental' || incident.ended || incident.region !== region) continue;
      if (!['critical', 'extreme'].includes(incident.severity)) continue;
      rows.push({ key: `${employee}:${id}`, employee, manager, region, severity: incident.severity });
    }
  }
  return rows;
}

export function incidentChanges(before: IncidentRow[], after: IncidentRow[]): IncidentChange[] {
  const previous = new Map(before.map((row) => [row.key, row]));
  const next = new Set(after.map((row) => row.key));
  const changes: IncidentChange[] = [];
  for (const row of after) {
    const old = previous.get(row.key);
    if (!old) {
      changes.push({ kind: 'added', row });
      continue;
    }
    const names: Array<keyof IncidentRow> = ['manager', 'region', 'severity'];
    const fields = names.filter((name) => old[name] !== row[name]).map((name) => ({ name, from: old[name], to: row[name] }));
    if (fields.length) changes.push({ kind: 'updated', row, fields });
  }
  for (const row of before) if (!next.has(row.key)) changes.push({ kind: 'removed', row });
  return changes;
}

const story: Array<{ label: string; description: string; apply: (state: IncidentState) => IncidentState }> = [
  {
    label: 'Start the query',
    description: 'No environmental incidents are active, so no one is at risk.',
    apply: (state) => state,
  },
  {
    label: 'A fire is reported',
    description: 'An extreme forest fire is reported in Southern California, where Bob and Claire work.',
    apply: (state) => ({ ...state, incidents: { ...state.incidents,
      in1000: { type: 'environmental', severity: 'extreme', region: 'Southern California', ended: false } } }),
  },
  {
    label: 'A storm is reported',
    description: 'A moderate storm is reported in the Pacific Northwest. Its severity is below the threshold.',
    apply: (state) => ({ ...state, incidents: { ...state.incidents,
      in1001: { type: 'environmental', severity: 'moderate', region: 'Pacific Northwest', ended: false } } }),
  },
  {
    label: 'Bob relocates',
    description: 'Bob moves to the Seattle office, away from the fire.',
    apply: (state) => ({ ...state, office: { ...state.office, Bob: 'Seattle' } }),
  },
  {
    label: 'The fire weakens',
    description: 'The fire’s severity drops from extreme to critical. Claire is still at risk.',
    apply: (state) => ({ ...state, incidents: { ...state.incidents,
      in1000: { ...state.incidents.in1000, severity: 'critical' } } }),
  },
  {
    label: 'The fire is contained',
    description: 'The fire ends, so no one is at risk any longer.',
    apply: (state) => ({ ...state, incidents: { ...state.incidents,
      in1000: { ...state.incidents.in1000, ended: true } } }),
  },
];

export function incidentSteps(): IncidentStep[] {
  let state: IncidentState = { office: { Allen: 'Los Angeles', Bob: 'Los Angeles', Claire: 'Los Angeles' }, incidents: {} };
  let rows: IncidentRow[] = [];
  return story.map((step) => {
    state = step.apply(state);
    const next = employeesAtRisk(state);
    const result = { label: step.label, description: step.description, rows: next,
      changes: incidentChanges(rows, next), previous: rows.length };
    rows = next;
    return result;
  });
}
