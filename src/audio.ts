import type { State } from './sim';

export type Cue = 'war' | 'alert' | 'capture' | 'loss' | 'victory' | 'defeat';
type Scenario = 'warring' | 'chuhan' | 'sanguo' | 'suimo';
type MusicTrack = Scenario | 'menu';
const scenarios = new Set<string>(['warring', 'chuhan', 'sanguo', 'suimo']);
const prefix = import.meta.env.BASE_URL;
const prefKey = 'ink-audio-v1';
const cooldown = 1.6;
type Snapshot = { war: Set<number>; incoming: Set<number>; land: boolean[]; end: string };
const snapshot = (s: State): Snapshot => ({
  war: new Set(s.wars.filter(w => w.att.includes(s.player)).map(w => w.id)),
  incoming: new Set(s.attacks.filter(a => a.by !== s.player && (s.provs[a.target]?.controller ?? s.provs[a.target]?.owner) === s.player).map(a => a.id)),
  land: s.provs.map(p => (p.controller ?? p.owner) === s.player),
  end: s.ended ? (s.ended.win ? 'victory' : 'defeat') : '',
});

export class AudioEvents {
  private previous?: Snapshot;
  reset(s?: State) { this.previous = s && snapshot(s); }
  update(s: State): { cue?: Cue; ended: boolean; pressured: boolean } {
    const next = snapshot(s), old = this.previous;
    this.previous = next;
    let cue: Cue | undefined;
    if (old) {
      if (next.end && !old.end) cue = next.end as Cue;
      else if (!next.end && next.land.some((v, i) => !v && old.land[i])) cue = 'loss';
      else if (!next.end && [...next.incoming].some(id => !old.incoming.has(id))) cue = 'alert';
      else if (!next.end && [...next.war].some(id => !old.war.has(id))) cue = 'war';
      else if (!next.end && next.land.some((v, i) => v && !old.land[i])) cue = 'capture';
    }
    return { cue, ended: !!next.end, pressured: next.incoming.size > 0 || s.attacks.some(a => a.by === s.player) };
  }
}

export class GameAudio {
  private ctx?: AudioContext;
  private musicBus?: GainNode;
  private effectsBus?: GainNode;
  private loop?: { source: AudioBufferSourceNode; gain: GainNode };
  private desired?: MusicTrack;
  private current?: MusicTrack;
  private request = 0;
  private pausedByEnd = false;
  private music = true;
  private effects = true;
  private cache = new Map<string, Promise<AudioBuffer | undefined>>();
  private lastCue = new Map<Cue, number>();
  private lastEffect = -Infinity;
  private cues = new Set<AudioBufferSourceNode>();
  private pressure = false;
  private pressureSince = 0;
  private lastPressure = false;
  private painters: (() => void)[] = [];

  constructor() {
    try {
      const p = JSON.parse(localStorage.getItem(prefKey) ?? '{}');
      if (typeof p.music === 'boolean') this.music = p.music;
      if (typeof p.effects === 'boolean') this.effects = p.effects;
    } catch { /* storage can be disabled */ }
  }

  mount(parent: HTMLElement) {
    const make = (label: string, key: 'music' | 'effects') => {
      const el = document.createElement('button');
      el.type = 'button';
      const paint = () => { el.textContent = label + (this[key] ? ' 开' : ' 关'); el.setAttribute('aria-pressed', String(this[key])); };
      paint();
      this.painters.push(paint);
      el.addEventListener('click', () => {
        this[key] = !this[key]; paint();
        try { localStorage.setItem(prefKey, JSON.stringify({ music: this.music, effects: this.effects })); } catch {}
        void this.unlock();
        this.mix();
      });
      parent.append(el);
    };
    make('音乐', 'music'); make('音效', 'effects');
  }

  /** 读或切换一项设置（音乐、音效），角落的按钮会跟着刷新。 */
  pref(key: 'music' | 'effects', toggle = false) {
    if (toggle) {
      this[key] = !this[key];
      try { localStorage.setItem(prefKey, JSON.stringify({ music: this.music, effects: this.effects })); } catch {}
      for (const p of this.painters) p();
      void this.unlock();
      this.mix();
    }
    return this[key];
  }

  async unlock() {
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') return;
      try {
        this.ctx = new AudioContext();
        this.musicBus = this.ctx.createGain(); this.effectsBus = this.ctx.createGain();
        this.musicBus.connect(this.ctx.destination); this.effectsBus.connect(this.ctx.destination);
        this.mix();
      } catch { this.ctx = undefined; return; }
    }
    try { if (this.ctx.state === 'suspended') await this.ctx.resume(); } catch { return; }
    void this.sync();
  }

  private mix() {
    if (!this.ctx || !this.musicBus || !this.effectsBus) return;
    const t = this.ctx.currentTime;
    this.musicBus.gain.setTargetAtTime(this.music ? (this.desired === 'menu' ? 0.25 : this.pressure ? 0.39 : 0.32) : 0, t, 0.24);
    this.effectsBus.gain.setTargetAtTime(this.effects ? 0.46 : 0, t, 0.04);
    if (!this.effects) this.stopEffects();
  }

  enter(id: string) {
    this.stopEffects(); this.lastCue.clear(); this.lastEffect = -Infinity;
    this.pressure = this.lastPressure = false;
    this.pausedByEnd = false;
    this.desired = scenarios.has(id) ? id as Scenario : 'warring';
    this.request++;
    this.mix();
    void this.sync();
  }

  showMenu() {
    if (this.desired === 'menu') return;
    this.stopEffects();
    this.pressure = this.lastPressure = this.pausedByEnd = false;
    this.desired = 'menu';
    this.request++;
    this.mix();
    void this.sync();
  }

  update(ended: boolean, pressure: boolean, cue?: Cue) {
    if (ended !== this.pausedByEnd) {
      this.pausedByEnd = ended; this.request++;
      if (ended) { this.current = undefined; this.fadeOut(0.8); this.stopEffects(); void this.playEnding(); }
      else { this.stopEffects(); void this.sync(); }
    }
    const now = performance.now();
    if (pressure !== this.lastPressure) { this.lastPressure = pressure; this.pressureSince = now; }
    if (pressure !== this.pressure && now - this.pressureSince >= (pressure ? 2000 : 4500)) { this.pressure = pressure; this.mix(); }
    if (cue) void this.play(cue);
  }

  private async get(path: string) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.cache.has(path)) this.cache.set(path, (async () => {
      try {
        const res = await fetch(prefix + 'audio/' + path + '.ogg');
        if (res.ok) return await ctx.decodeAudioData(await res.arrayBuffer());
      } catch { /* optional audio: game remains playable */ }
      return undefined;
    })());
    return this.cache.get(path);
  }

  private async sync() {
    const ctx = this.ctx, target = this.desired, token = this.request;
    if (!ctx || ctx.state !== 'running' || !target || this.pausedByEnd || this.current === target) return;
    const buffer = await this.get('bgm/' + target);
    if (!buffer || token !== this.request || this.current === target || !this.musicBus || this.pausedByEnd) return;
    const now = ctx.currentTime;
    this.fadeOut(1.25);
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer; source.loop = true;
    gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(1, now + 1.25);
    source.connect(gain).connect(this.musicBus);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start(now);
    this.loop = { source, gain }; this.current = target;
  }

  /** 结局音乐：胜负音效之后淡入，只放一遍。 */
  private async playEnding() {
    const ctx = this.ctx, token = this.request;
    if (!ctx || ctx.state !== 'running') return;
    const buffer = await this.get('bgm/ending');
    if (!buffer || token !== this.request || !this.pausedByEnd || !this.musicBus) return;
    const t = ctx.currentTime + 2.2;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer; source.loop = false;
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(1, t + 2.5);
    source.connect(gain).connect(this.musicBus);
    source.onended = () => { source.disconnect(); gain.disconnect(); if (this.loop?.source === source) this.loop = undefined; };
    source.start(t);
    this.loop = { source, gain };
  }

  private fadeOut(seconds: number) {
    if (!this.ctx || !this.loop) return;
    const { source, gain } = this.loop, t = this.ctx.currentTime;
    if (typeof gain.gain.cancelAndHoldAtTime === 'function') gain.gain.cancelAndHoldAtTime(t);
    else { const value = gain.gain.value; gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(value, t); }
    gain.gain.linearRampToValueAtTime(0, t + seconds);
    source.stop(t + seconds + 0.01);
    this.loop = undefined;
  }

  private stopEffects() {
    for (const s of this.cues) { try { s.stop(); } catch {} }
    this.cues.clear();
  }

  private async play(cue: Cue) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.desired || this.desired === 'menu' || !this.effects) return;
    const t = ctx.currentTime, terminal = cue === 'victory' || cue === 'defeat';
    if (!terminal && (t - (this.lastCue.get(cue) ?? -Infinity) < cooldown || t - this.lastEffect < 0.45)) return;
    this.lastCue.set(cue, t); this.lastEffect = t;
    const token = this.request, buffer = await this.get('sfx/' + cue);
    if (!buffer || token !== this.request || !this.effectsBus || !this.effects || (!terminal && this.pausedByEnd) || (terminal && !this.pausedByEnd)) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer; source.connect(this.effectsBus);
    this.cues.add(source);
    source.onended = () => { this.cues.delete(source); source.disconnect(); };
    source.start();
  }
}
