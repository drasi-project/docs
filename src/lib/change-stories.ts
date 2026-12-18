// Small models of the stories that the home page animates. Each scene evaluates a tiny version of its query
// over its own state, so the animation shows exactly the result changes the tests expect.

export type State = Record<string, string | number>;
export type SystemKind = 'database' | 'clock';
export type ReactionKind = 'dashboard' | 'webhook' | 'pager';
export type SceneId = 'curbside' | 'stock' | 'shipment';

export interface StorySystem {
  id: string;
  kind: SystemKind;
  label: string;
  detail: string;
}

export interface StoryRow {
  key: string;
  text: string;
}

export interface ResultChange {
  kind: 'added' | 'updated' | 'removed';
  key: string;
  text: string;
  previous?: string;
}

export interface StoryChange {
  system: string;
  slip: string;
  apply: (state: State) => State;
}

export interface StoryScene {
  id: SceneId;
  label: string;
  hint: string;
  ask: string;
  query: string;
  quiet: string;
  moment: string;
  systems: StorySystem[];
  reaction: { kind: ReactionKind; label: string; title: string; detail: string; idle: string };
  initial: State;
  changes: StoryChange[];
  rows: (state: State) => StoryRow[];
  status: (state: State) => Record<string, string>;
  scheduled?: (state: State) => string | null;
  act: (change: ResultChange, state: State) => string;
}

const clock = (minutes: number) => `10:${String(minutes).padStart(2, '0')}`;

export const scenes: StoryScene[] = [
  {
    id: 'curbside',
    label: 'A customer at the curb',
    hint: 'Correlate two systems',
    ask: 'Ready orders whose driver is at the curb',
    query: `MATCH (o:orders)-[:PICKUP_BY]->(v:vehicles)
WHERE o.status = 'ready' AND v.location = 'Curbside'
RETURN o.id AS orderId, o.customer_name AS customer, v.plate AS plate`,
    quiet: 'A note is added and the driver pulls up, but the order isn’t ready. The answer stays the same.',
    moment: 'Order 1042 is ready while its driver waits at the curb',
    systems: [
      { id: 'orders', kind: 'database', label: 'Orders', detail: 'PostgreSQL' },
      { id: 'vehicles', kind: 'database', label: 'Vehicles', detail: 'MySQL' },
    ],
    reaction: { kind: 'dashboard', label: 'Pickup dashboard', title: 'PICKUPS', detail: 'SSE Reaction', idle: 'No one waiting' },
    initial: { status: 'preparing', note: '', location: 'Parking' },
    changes: [
      { system: 'orders', slip: '1042: gift note added', apply: (s) => ({ ...s, note: 'gift' }) },
      { system: 'vehicles', slip: 'KW-218 at the curb', apply: (s) => ({ ...s, location: 'Curbside' }) },
      { system: 'orders', slip: '1042: ready', apply: (s) => ({ ...s, status: 'ready' }) },
      { system: 'vehicles', slip: 'KW-218 drives away', apply: (s) => ({ ...s, location: 'Gone' }) },
    ],
    rows: (s) => s.status === 'ready' && s.location === 'Curbside' ?
      [{ key: '1042', text: '1042 · Maria · KW-218' }] : [],
    status: (s) => ({
      orders: `1042 ${s.status}`,
      vehicles: s.location === 'Gone' ? 'KW-218 left' : `KW-218 ${String(s.location).toLowerCase()}`,
    }),
    act: (change) => change.kind === 'removed' ? 'Order 1042 handed over' : 'Bring 1042 to KW-218',
  },
  {
    id: 'stock',
    label: 'Stock below its reorder level',
    hint: 'Watch for a condition',
    ask: 'Products below their reorder level',
    query: `MATCH (p:Product)
WHERE p.onHand < p.reorderLevel
RETURN p.sku AS sku, p.name AS name, p.onHand AS onHand`,
    quiet: 'A sale leaves 31 lamps, still above the reorder level. The answer stays the same.',
    moment: 'A sale takes LAMP-7 below its reorder level of 25',
    systems: [{ id: 'inventory', kind: 'database', label: 'Inventory', detail: 'SQL Server' }],
    reaction: { kind: 'webhook', label: 'Purchasing service', title: 'PURCHASING', detail: 'HTTP Reaction', idle: 'Nothing to order' },
    initial: { onHand: 40, reorderLevel: 25 },
    changes: [
      { system: 'inventory', slip: 'LAMP-7: 40 → 31', apply: (s) => ({ ...s, onHand: 31 }) },
      { system: 'inventory', slip: 'LAMP-7: 31 → 18', apply: (s) => ({ ...s, onHand: 18 }) },
      { system: 'inventory', slip: 'LAMP-7: 18 → 12', apply: (s) => ({ ...s, onHand: 12 }) },
      { system: 'inventory', slip: 'LAMP-7 restocked: 60', apply: (s) => ({ ...s, onHand: 60 }) },
    ],
    rows: (s) => Number(s.onHand) < Number(s.reorderLevel) ?
      [{ key: 'LAMP-7', text: `LAMP-7 · ${s.onHand} left` }] : [],
    status: (s) => ({ inventory: `LAMP-7: ${s.onHand}` }),
    act: (change, s) => change.kind === 'removed' ? 'Reorder closed' :
      change.kind === 'updated' ? `Reorder updated: ${s.onHand} left` : 'POST /reorders LAMP-7',
  },
  {
    id: 'shipment',
    label: 'A shipment that goes quiet',
    hint: 'Notice the absence of change',
    ask: 'Accepted shipments with no scan for 20 minutes',
    query: `MATCH (s:Shipment)
WHERE drasi.trueFor(s.status = 'accepted', duration({ minutes: 20 }))
RETURN s.id AS shipment, s.carrier AS carrier`,
    quiet: 'S-9 is accepted. The answer doesn’t change yet, so Drasi schedules a check for 10:20.',
    moment: 'Twenty minutes pass without a scan',
    systems: [
      { id: 'shipments', kind: 'database', label: 'Shipments', detail: 'MySQL' },
      { id: 'clock', kind: 'clock', label: 'Time', detail: 'Drasi schedules a check' },
    ],
    reaction: { kind: 'pager', label: 'Operations on call', title: 'ON CALL', detail: 'HTTP Reaction', idle: 'All quiet' },
    initial: { status: 'created', minute: 0, acceptedAt: -1 },
    changes: [
      { system: 'shipments', slip: 'S-9 accepted at 10:00', apply: (s) => ({ ...s, status: 'accepted', acceptedAt: s.minute }) },
      { system: 'clock', slip: '10:10, no scan', apply: (s) => ({ ...s, minute: 10 }) },
      { system: 'clock', slip: '10:20, still no scan', apply: (s) => ({ ...s, minute: 20 }) },
      { system: 'shipments', slip: 'S-9 scanned at 10:24', apply: (s) => ({ ...s, status: 'in transit', minute: 24 }) },
    ],
    rows: (s) => s.status === 'accepted' && Number(s.minute) - Number(s.acceptedAt) >= 20 ?
      [{ key: 'S-9', text: 'S-9 · Northline' }] : [],
    status: (s) => ({ shipments: `S-9 ${s.status}`, clock: clock(Number(s.minute)) }),
    scheduled: (s) => s.status === 'accepted' && Number(s.minute) - Number(s.acceptedAt) < 20 ?
      `check at ${clock(Number(s.acceptedAt) + 20)}` : null,
    act: (change) => change.kind === 'removed' ? 'Resolved: S-9 scanned' : 'Call Northline about S-9',
  },
];

export const defaultScene: SceneId = 'curbside';

// How many characters fit on one line of each Reaction's screen, which shows at most two lines.
export const screenLimits: Record<ReactionKind, number> = { dashboard: 16, webhook: 16, pager: 14 };

// Where each system sits on the board: one in the middle of its column, or two one above the other.
export function places(scene: StoryScene) {
  const ys = scene.systems.length > 1 ? [112, 220] : [166];
  return scene.systems.map((system, index) => ({ ...system, x: 58, y: ys[index] }));
}

// The first change that adds a result row: what a still picture of the story shows.
export function moment(scene: StoryScene) {
  const steps = play(scene);
  const index = steps.findIndex((step) => step.changes.some((change) => change.kind === 'added'));
  if (index < 0) throw new Error(`${scene.id} never changes its result`);
  const step = steps[index];
  const added = step.changes.find((change) => change.kind === 'added');
  if (!added) throw new Error(`${scene.id} has no added row`);
  return { index, step, action: scene.act(added, step.state) };
}

export function sceneById(id: string): StoryScene {
  const scene = scenes.find((candidate) => candidate.id === id);
  if (!scene) throw new Error(`No story scene ${id}`);
  return scene;
}

// The changes a Continuous Query reports between two results, keyed by row identity.
export function resultChanges(before: StoryRow[], after: StoryRow[]): ResultChange[] {
  const previous = new Map(before.map((row) => [row.key, row]));
  const next = new Map(after.map((row) => [row.key, row]));
  const changes: ResultChange[] = [];
  for (const row of after) {
    const old = previous.get(row.key);
    if (!old) changes.push({ kind: 'added', key: row.key, text: row.text });
    else if (old.text !== row.text) changes.push({ kind: 'updated', key: row.key, text: row.text, previous: old.text });
  }
  for (const row of before) {
    if (!next.has(row.key)) changes.push({ kind: 'removed', key: row.key, text: row.text });
  }
  return changes;
}

export interface StoryStep {
  change: StoryChange;
  state: State;
  rows: StoryRow[];
  changes: ResultChange[];
}

export function play(scene: StoryScene): StoryStep[] {
  let state = scene.initial;
  let rows = scene.rows(state);
  return scene.changes.map((change) => {
    state = change.apply(state);
    const next = scene.rows(state);
    const step = { change, state, rows: next, changes: resultChanges(rows, next) };
    rows = next;
    return step;
  });
}

// The numbered narration under the animation.
export function narration(scene: StoryScene): string[] {
  return [
    `You describe what matters: ${scene.ask.toLowerCase()}.`,
    'Drasi loads the current answer, then watches your systems for changes.',
    scene.quiet,
    `${scene.moment}. The answer changes.`,
    'Drasi sends exactly what changed, and your Reaction acts.',
    'When it stops being true, Drasi reports that too.',
  ];
}
