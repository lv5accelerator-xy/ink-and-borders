import { describe, expect, it } from 'vitest';
import { AudioEvents } from '../src/audio';
import type { State } from '../src/sim';

function game(): State {
  return {
    player: 'p', scenario: 'warring', wars: [], attacks: [], ended: null,
    provs: [{ owner: 'p', controller: 'p' }, { owner: 'e', controller: 'e' }],
  } as unknown as State;
}

describe('scenario audio cues', () => {
  it('primes loaded state and ignores unrelated AI action', () => {
    const s = game(), a = new AudioEvents();
    s.attacks.push({ id: 3, by: 'e', target: 0, troops: 20, progress: 0 });
    a.reset(s);
    expect(a.update(s)).toEqual({ cue: undefined, ended: false, pressured: true });
    s.wars.push({ id: 1, name: 'NPC war', att: ['x'], def: ['y'], start: 0 });
    expect(a.update(s).cue).toBeUndefined();
  });
  it('emits declaration, new threat and ownership changes once', () => {
    const s = game(), a = new AudioEvents();
    a.reset(s);
    s.wars.push({ id: 1, name: 'Declaration', att: ['p'], def: ['e'], start: 0 });
    expect(a.update(s).cue).toBe('war');
    s.attacks.push({ id: 2, by: 'e', target: 0, troops: 20, progress: 0 });
    expect(a.update(s).cue).toBe('alert');
    expect(a.update(s).cue).toBeUndefined();
    s.provs[1].controller = 'p';
    expect(a.update(s).cue).toBe('capture');
    s.provs[0].controller = 'e';
    expect(a.update(s).cue).toBe('loss');
    expect(a.update(s).cue).toBeUndefined();
  });
  it('handles victory, continue campaign, and final defeat as distinct edges', () => {
    const s = game(), a = new AudioEvents();
    a.reset(s);
    s.ended = { win: true, text: 'win' };
    expect(a.update(s)).toMatchObject({ cue: 'victory', ended: true });
    expect(a.update(s).cue).toBeUndefined();
    s.ended = null;
    expect(a.update(s)).toMatchObject({ cue: undefined, ended: false });
    s.ended = { win: false, text: 'loss' };
    expect(a.update(s)).toMatchObject({ cue: 'defeat', ended: true });
    a.reset();
    expect(a.update(s).cue).toBeUndefined();
  });
});
