import type { ControlMode, VehicleId } from "@/types/navicity";

/**
 * 100% Procedural WebAudio Saigon Soundscape Engine (Zero copyrighted audio files).
 * Synthesizes real-time vehicle engine pitch, Nitro boost whoosh, Saigon horn (`H`),
 * tropical monsoon rain ambience, and clean gameplay UI chimes.
 */
export class SaigonAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private enabled = false;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public toggle(): boolean {
    if (!this.enabled) {
      this.init();
      this.enabled = true;
      if (this.ctx?.state === "suspended") {
        void this.ctx.resume();
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.32, this.ctx.currentTime, 0.08);
      }
    } else {
      this.enabled = false;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.08);
      }
    }
    return this.enabled;
  }

  private init(): void {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = 0.0;
    master.connect(ctx.destination);

    // 1. Engine Synth (Sawtooth + Sub Triangle through Lowpass Filter)
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 260;

    const engineGain = ctx.createGain();
    engineGain.gain.value = 0.0;

    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = 55;

    const sub = ctx.createOscillator();
    sub.type = "triangle";
    sub.frequency.value = 27.5;

    osc.connect(engineFilter);
    sub.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(master);
    osc.start();
    sub.start();

    // 2. Tropical Monsoon Rain Noise Buffer (2s looped bandpass pink-ish noise)
    const sampleRate = ctx.sampleRate;
    const noiseBuf = ctx.createBuffer(1, sampleRate * 2, sampleRate);
    const data = noiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.06) * 1.4;
    }

    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuf;
    rainSrc.loop = true;

    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = "bandpass";
    rainFilter.frequency.value = 1150;
    rainFilter.Q.value = 0.6;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.0;

    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(master);
    rainSrc.start();

    // 3. GTA V Tire Drift Screech Synth (high-Q resonant bandpass over noise buffer)
    const screechSrc = ctx.createBufferSource();
    screechSrc.buffer = noiseBuf;
    screechSrc.loop = true;

    const screechFilter = ctx.createBiquadFilter();
    screechFilter.type = "bandpass";
    screechFilter.frequency.value = 1850;
    screechFilter.Q.value = 7.5;

    const screechGain = ctx.createGain();
    screechGain.gain.value = 0.0;

    screechSrc.connect(screechFilter);
    screechFilter.connect(screechGain);
    screechGain.connect(master);
    screechSrc.start();

    this.ctx = ctx;
    this.masterGain = master;
    this.engineOsc = osc;
    this.engineSubOsc = sub;
    this.engineGain = engineGain;
    this.engineFilter = engineFilter;
    this.rainGain = rainGain;
    this.screechGain = screechGain;
  }

  public update(
    mode: ControlMode,
    vehicleId: VehicleId,
    speedKmh: number,
    nitroActive: boolean,
    rainIntensity: number,
    rpm = 0.2,
    driftIntensity = 0
  ): void {
    if (
      !this.enabled ||
      !this.ctx ||
      !this.engineOsc ||
      !this.engineSubOsc ||
      !this.engineGain ||
      !this.engineFilter ||
      !this.rainGain ||
      !this.screechGain
    ) {
      return;
    }
    const t = this.ctx.currentTime;

    // Rain patter scales smoothly with tropical monsoon intensity
    this.rainGain.gain.setTargetAtTime(rainIntensity * 0.45, t, 0.25);

    if (mode !== "vehicle") {
      this.engineGain.gain.setTargetAtTime(0.0, t, 0.12);
      this.screechGain.gain.setTargetAtTime(0.0, t, 0.08);
      return;
    }

    // Authentic gearbox RPM engine pitch + tire drift screech!
    const rpmClamped = Math.max(0.14, Math.min(1, rpm));
    const speedRatio = Math.min(1, speedKmh / 180);
    let baseFreq = 52;
    let maxFreq = 185;
    let targetVol = 0.16;

    if (vehicleId === "motorbike") {
      baseFreq = 78;
      maxFreq = 250;
      targetVol = 0.14;
    } else if (vehicleId === "supercar") {
      baseFreq = 66;
      maxFreq = 325;
      targetVol = 0.22;
    } else if (vehicleId === "sedan") {
      baseFreq = 48;
      maxFreq = 175;
      targetVol = 0.13;
    } else {
      baseFreq = 56;
      maxFreq = 225;
      targetVol = 0.18;
    }

    const freq = baseFreq + rpmClamped * (maxFreq - baseFreq) + (nitroActive ? 45 : 0);
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.engineSubOsc.frequency.setTargetAtTime(freq * 0.5, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(
      240 + rpmClamped * 1250 + (nitroActive ? 900 : 0),
      t,
      0.07
    );
    this.engineGain.gain.setTargetAtTime(
      targetVol * (0.45 + speedRatio * 0.35 + rpmClamped * 0.25) * (nitroActive ? 1.35 : 1.0),
      t,
      0.07
    );

    // Tire screech when drifting on Saigon asphalt!
    this.screechGain.gain.setTargetAtTime(driftIntensity * 0.28, t, 0.05);
  }

  /** Classic Vietnamese Saigon horn (`H` key): crisp motorbike beep-beep or dual-tone car horn! */
  public playHorn(vehicleId: VehicleId): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;

    const triggerTone = (freq: number, startOffset: number, dur: number, vol: number) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = vehicleId === "motorbike" ? "square" : "sawtooth";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, t + startOffset);
      gain.gain.linearRampToValueAtTime(vol, t + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + startOffset + dur);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t + startOffset);
      osc.stop(t + startOffset + dur + 0.02);
    };

    if (vehicleId === "motorbike") {
      // Classic Saigon "bíp-bíp!"
      triggerTone(520, 0, 0.11, 0.16);
      triggerTone(520, 0.15, 0.13, 0.16);
    } else {
      // Dual-tone car horn (400 Hz + 500 Hz)
      triggerTone(400, 0, 0.28, 0.14);
      triggerTone(500, 0, 0.28, 0.12);
    }
  }

  public playChime(kind: "success" | "alert"): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const notes = kind === "success" ? [523.25, 659.25, 783.99] : [330, 261.6];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const st = t + idx * 0.09;
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.2, st + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.24);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
