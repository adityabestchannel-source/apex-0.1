export class RacingAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private screechSource: AudioBufferSourceNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;

  private rumbleGain: GainNode | null = null;
  private rumbleOsc: OscillatorNode | null = null;

  private muted = false;
  private initialized = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.36, this.ctx.currentTime, 0.04);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.36;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Engine harmonic synth (V8/V10 growl)
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 340;
      engFilter.Q.value = 2.4;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.0;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 65;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 130;

      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.value = 32.5;

      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.45;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.55;

      osc1.connect(engFilter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(engFilter);
      subOsc.connect(subGain);
      subGain.connect(engFilter);

      engFilter.connect(engGain);
      engGain.connect(master);

      osc1.start();
      osc2.start();
      subOsc.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineSubOsc = subOsc;
      this.engineFilter = engFilter;
      this.engineGain = engGain;

      // Tire screech (bandpass filtered white noise loop)
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1450;
      screechFilter.Q.value = 5.5;

      const screechGain = ctx.createGain();
      screechGain.gain.value = 0;

      noise.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(master);
      noise.start();

      this.screechSource = noise;
      this.screechFilter = screechFilter;
      this.screechGain = screechGain;

      // Kerb rumble oscillator
      const rOsc = ctx.createOscillator();
      rOsc.type = 'square';
      rOsc.frequency.value = 28;
      const rFilter = ctx.createBiquadFilter();
      rFilter.type = 'lowpass';
      rFilter.frequency.value = 140;
      const rGain = ctx.createGain();
      rGain.gain.value = 0;

      rOsc.connect(rFilter);
      rFilter.connect(rGain);
      rGain.connect(master);
      rOsc.start();

      this.rumbleOsc = rOsc;
      this.rumbleGain = rGain;
      this.initialized = true;
    } catch {
      // Ignore if AudioContext blocked
    }
  }

  public updateDriving(
    rpm: number,
    throttleActive: boolean,
    isBoosting: boolean,
    driftSlip: number,
    speedMs: number,
    surface: 'asphalt' | 'kerb' | 'gravel',
    active: boolean,
  ): void {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (!active) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain?.gain.setTargetAtTime(0, now, 0.05);
      this.rumbleGain?.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    // Map RPM (1200..8800) to base frequency (46..210 Hz)
    const normRpm = Math.max(0, Math.min(1, (rpm - 1100) / 7700));
    const baseFreq = 44 + normRpm * 145 + (isBoosting ? 24 : 0);

    this.engineOsc1?.frequency.setTargetAtTime(baseFreq, now, 0.03);
    this.engineOsc2?.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.03);
    this.engineSubOsc?.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.03);

    const filterCutoff = 260 + normRpm * 1450 + (throttleActive ? 520 : 0) + (isBoosting ? 600 : 0);
    this.engineFilter?.frequency.setTargetAtTime(filterCutoff, now, 0.04);

    const engLevel = 0.14 + (throttleActive ? 0.12 : 0.02) + normRpm * 0.09 + (isBoosting ? 0.06 : 0);
    this.engineGain?.gain.setTargetAtTime(engLevel, now, 0.04);

    // Tire screech when drifting on asphalt/kerb
    const screechAmt =
      surface !== 'gravel' && driftSlip > 0.18 && speedMs > 8
        ? Math.min(0.18, (driftSlip - 0.18) * 0.25)
        : 0;
    this.screechGain?.gain.setTargetAtTime(screechAmt, now, 0.03);
    this.screechFilter?.frequency.setTargetAtTime(1200 + Math.min(900, speedMs * 16), now, 0.05);

    // Kerb / gravel rumble
    const rumbleAmt =
      surface === 'kerb' && speedMs > 5
        ? Math.min(0.22, speedMs * 0.004)
        : surface === 'gravel' && speedMs > 4
          ? Math.min(0.16, speedMs * 0.003)
          : 0;
    this.rumbleGain?.gain.setTargetAtTime(rumbleAmt, now, 0.03);
    this.rumbleOsc?.frequency.setTargetAtTime(surface === 'kerb' ? 32 : 20, now, 0.04);
  }

  public playCountdownBeep(isGo: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isGo ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    gain.gain.setValueAtTime(0.26, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.42 : 0.18));
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.45 : 0.2));
  }

  public playCollision(intensity: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    const amp = Math.min(0.45, 0.12 + intensity * 0.35);
    gain.gain.setValueAtTime(amp, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playLapChime(isFinish: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const notes = isFinish ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = this.ctx.currentTime + i * 0.09;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.2, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.38);
    });
  }

  public dispose(): void {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.engineSubOsc?.stop();
      this.screechSource?.stop();
      this.rumbleOsc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
  }
}
