import assert from 'node:assert/strict';
import test from 'node:test';
import { moment, narration, places, play, resultChanges, scenes, screenLimits } from '../src/lib/change-stories.ts';
import { wrap } from '../src/lib/sketch.ts';
import { incidentSteps } from '../src/lib/incidents.ts';

const kinds = (step) => step.changes.map((change) => `${change.kind}:${change.key}`);

test('each home-page story ignores unaffected changes, then adds and removes the result it describes', () => {
  const expected = {
    curbside: [[], [], ['added:1042'], ['removed:1042']],
    stock: [[], ['added:LAMP-7'], ['updated:LAMP-7'], ['removed:LAMP-7']],
    shipment: [[], [], ['added:S-9'], ['removed:S-9']],
  };
  for (const scene of scenes) {
    assert.deepEqual(play(scene).map(kinds), expected[scene.id], scene.id);
    assert.equal(narration(scene).length, 6);
    assert.ok(moment(scene).action, `${scene.id} acts on its first result`);
    for (const system of places(scene)) assert.ok(scene.status(scene.initial)[system.id], `${scene.id} shows ${system.id}`);
  }
});

test('a correlated result needs both systems, and time alone can change a result', () => {
  const curbside = scenes.find((scene) => scene.id === 'curbside');
  const [, curb] = play(curbside);
  assert.equal(curb.state.location, 'Curbside');
  assert.deepEqual(curb.rows, [], 'a vehicle at the curb is not enough while the order is not ready');
  const shipment = scenes.find((scene) => scene.id === 'shipment');
  const [accepted, , due] = play(shipment);
  assert.equal(shipment.scheduled(accepted.state), 'check at 10:20');
  assert.equal(due.change.system, 'clock');
  assert.deepEqual(kinds(due), ['added:S-9']);
});

test('result changes report additions, updates, and removals by row identity', () => {
  assert.deepEqual(resultChanges([{ key: 'a', text: '1' }, { key: 'b', text: '2' }], [{ key: 'a', text: '3' }, { key: 'c', text: '4' }]), [
    { kind: 'updated', key: 'a', text: '3', previous: '1' },
    { kind: 'added', key: 'c', text: '4' },
    { kind: 'removed', key: 'b', text: '2' },
  ]);
});

test('the incident explorer matches the documented result changes', () => {
  const steps = incidentSteps();
  const summary = steps.map((step) => step.changes.map((change) =>
    `${change.kind}:${change.row.employee}${change.fields ? `:${change.fields.map(({ name, from, to }) => `${name}=${from}>${to}`).join(',')}` : ''}`));
  assert.deepEqual(summary, [
    [],
    ['added:Bob', 'added:Claire'],
    [],
    ['removed:Bob'],
    ['updated:Claire:severity=extreme>critical'],
    ['removed:Claire'],
  ]);
  assert.deepEqual(steps.map((step) => step.rows.length), [0, 2, 2, 1, 1, 0]);
  assert.ok(steps.every((step) => step.rows.every((row) => row.employee !== row.manager)), 'the manager is never at risk');
});

test('every story message fits the card and its Reaction screen', () => {
  for (const scene of scenes) {
    assert.ok(wrap(scene.ask, 20).length <= 3, `${scene.id} question fits the card`);
    const limit = screenLimits[scene.reaction.kind];
    const messages = [scene.reaction.idle, ...play(scene).flatMap((step) => step.changes.map((change) => scene.act(change, step.state)))];
    for (const message of messages) {
      const lines = wrap(message, limit);
      assert.ok(lines.length <= 2 && lines.every((line) => line.length <= limit), `${scene.id}: "${message}" fits its screen`);
    }
    for (const step of play(scene)) for (const row of step.rows) assert.ok(row.text.length <= 21, `${row.text} fits a result row`);
  }
});
