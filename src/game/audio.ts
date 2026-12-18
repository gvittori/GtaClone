import { clamp } from './math';

export class SoundFX {
  ctx: AudioContext | null = null;
  enabled = true;
  private soundBuffers = new Map<string, AudioBuffer>();
  private loadedFiles = new Set<string>();

  // Continuous sound nodes (engine hum, tire skid, police siren)
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private skidSource: AudioBufferSourceNode | null = null;
  private skidGain: GainNode | null = null;

  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;

  private nextPhoneRingTime = 0;

  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this._initContinuousNodes();
      this._preloadWavFiles();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled && this.ctx) {
      const t = this.ctx.currentTime;
      this.engineGain?.gain.setTargetAtTime(0, t, 0.04);
      this.skidGain?.gain.setTargetAtTime(0, t, 0.04);
      this.sirenGain?.gain.setTargetAtTime(0, t, 0.04);
    }
  }

  private _preloadWavFiles() {
    if (!this.ctx) return;
    const subdirs = ['', 'voices/'];
    const wavFiles = [
      'Ambulance siren.wav',
      'Bank robbery alarm.wav',
      'Beetle car revs.wav',
      'Bike horn.wav',
      'Boat engine revs.wav',
      'Bomb ticking.wav',
      'Bonus 1.wav',
      'Bonus 2.wav',
      'Bonus 3.wav',
      'Bullet ricochet.wav',
      'Burning car.wav',
      'Bus horn.wav',
      'Car door open.wav',
      'Car door shut.wav',
      'Car horn 1.wav',
      'Car horn 2.wav',
      'Car landing after jump-fall.wav',
      'Car respray sound.wav',
      'Car splash as it hits river.wav',
      'Complete write-off car crash.wav',
      'Corner skid noise.wav',
      'Crane motor for arm on truck or transport on dockside crane.wav',
      'Crowd in panic 1.wav',
      'Crowd in panic 2.wav',
      'Crowd in panic 3.wav',
      'Damaged car revs.wav',
      'Dance loop.wav',
      'Death cry of person.wav',
      'Diesel engine revs 1.wav',
      'Electric shock.wav',
      'Electronic car alarm.wav',
      'Explosion sound for mines or missile impact.wav',
      'Fall cry.wav',
      'Flame thrower sound.wav',
      'Grunt and roll as driver hits ground.wav',
      'Gunshot.wav',
      'Handcuffs chinking.wav',
      'Hare Krishna chant.wav',
      'Helicopter.wav',
      'Hip Hop loop.wav',
      'Hitting cone.wav',
      'Hitting trash.wav',
      'Hitting wooden barricade.wav',
      'Motorcycle revs.wav',
      'Normal car revs 1.wav',
      'Normal car revs 2.wav',
      'Normal loop.wav',
      'On fire scream.wav',
      'Pager beeping.wav',
      'Pause.wav',
      'Player running (single footstep).wav',
      'Player sound effect 1.wav',
      'Player sound effect 2.wav',
      'Player walking (single footstep).wav',
      'Police or fire siren.wav',
      'Porsche car revs.wav',
      'Porsche horn.wav',
      'Punch to body.wav',
      'Radio static.wav',
      'Radio tuning between stations 1.wav',
      'Radio tuning between stations 2.wav',
      'Radio tuning between stations 3.wav',
      'Radio tuning between stations 4.wav',
      'Raver loop 2.wav',
      'Raver loop 3.wav',
      'Raver loop.wav',
      'Reversing warning signal for lorries, etc..wav',
      'Rock loop 2.wav',
      'Rock loop.wav',
      'Rocket launch sound.wav',
      'Roller door slapping to a halt.wav',
      'Shhhh sound of air brakes.wav',
      'Singe machine gunshot.wav',
      'Sports car revs 1.wav',
      'Sports car revs 2.wav',
      'Squashed pedestrian.wav',
      'Start engine.wav',
      'Tank tracks.wav',
      'Telephone ring.wav',
      'Tram track noise.wav',
      'Truck horn.wav',
      'Vehicle - building smash sound.wav',
      'Vehicle - vehicle smash sound (fast).wav',
      'Vehicle - vehicle smash sound (med).wav',
      'Vehicle - vehicle smash sound (slow).wav',
      // Voices subfolder
      'Asshole 1.wav',
      'Asshole 2.wav',
      'Bite me twice.wav',
      'Bonus lost or player killed.wav',
      'Checkpoint follower.wav',
      'Checkpoint leader.wav',
      'Crowd cheer.wav',
      'Dick wad 1.wav',
      'Dick wad 2.wav',
      'Drop it 1.wav',
      'Drop it 2.wav',
      'Drop it 3.wav',
      'Extra life bonus.wav',
      'Fall in water or lose race.wav',
      'Freeze 1.wav',
      'Freeze 2.wav',
      'Freeze 3.wav',
      'Frenzy failed.wav',
      'Frenzy succeed or win race.wav',
      'Grand Theft Auto.wav',
      'He\'s got a gun 1.wav',
      'He\'s got a gun 2.wav',
      'He\'s got a gun 3.wav',
      'Hey 1.wav',
      'Hey 2.wav',
      'Hey 3.wav',
      'Hey bite me twice 1.wav',
      'Hey bite me twice 2.wav',
      'Hey screw you asshole 1.wav',
      'Hey screw you asshole 2.wav',
      'Hey watch it buddy 1.wav',
      'Hey watch it buddy 2.wav',
      'Hold it 1.wav',
      'Hold it 2.wav',
      'Hold it 3.wav',
      'Jerkoff 1.wav',
      'Jerkoff 2.wav',
      'Jesus.wav',
      'Kill frenzy laugh 1.wav',
      'Kill frenzy laugh 2.wav',
      'Kill frenzy laugh 3.wav',
      'Kill frenzy laugh 4.wav',
      'Kill frenzy.wav',
      'Kiss my ass.wav',
      'Mission complete.wav',
      'Mission failed.wav',
      'Oh Jesus.wav',
      'Oh my god 1.wav',
      'Oh my god 2.wav',
      'Oh my god 3.wav',
      'Oh my god 4.wav',
      'Oi 1.wav',
      'Oi 2.wav',
      'Piece of shit 1.wav',
      'Piece of shit 2.wav',
      'Race go.wav',
      'Run for your lives.wav',
      'Son of a bitch 1.wav',
      'Son of a bitch 2.wav',
      'Spread em 1.wav',
      'Spread em 2.wav',
      'Spread em 3.wav',
      'Watch it.wav',
      'What the fu.wav',
      'What the hell.wav',
      'What\'s the idea 1.wav',
      'What\'s the idea 2.wav',
      'Wo ho.wav',
      'Woaw Jesus.wav',
      'Woaw.wav',
    ];

    for (const filename of wavFiles) {
      if (this.loadedFiles.has(filename)) continue;
      this.loadedFiles.add(filename);
      // Try voices/ subfolder if not in root
      const paths = [`/assets/audio/${encodeURIComponent(filename)}`, `/assets/audio/voices/${encodeURIComponent(filename)}`];
      for (const url of paths) {
        fetch(url)
          .then((res) => {
            if (!res.ok) throw new Error();
            return res.arrayBuffer();
          })
          .then((buf) => this.ctx!.decodeAudioData(buf))
          .then((decoded) => {
            this.soundBuffers.set(filename, decoded);
          })
          .catch(() => {});
      }
    }
  }

  private playWav(filename: string, volume = 1.0, playbackRate = 1.0) {
    if (!this.enabled || !this.ctx) return;
    const buf = this.soundBuffers.get(filename);
    if (!buf) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = playbackRate;
      const gain = this.ctx.createGain();
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(0);
    } catch {}
  }

  private _initContinuousNodes() {
    const ctx = this.ctx;
    if (!ctx) return;

    // 1. Engine Hum/Revving Synth
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 52;

    this.engineSubOsc = ctx.createOscillator();
    this.engineSubOsc.type = 'triangle';
    this.engineSubOsc.frequency.value = 26;

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 240;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc.connect(this.engineFilter);
    this.engineSubOsc.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(ctx.destination);
    this.engineOsc.start();
    this.engineSubOsc.start();

    // 2. Continuous Tire Screech
    const bufLen = ctx.sampleRate * 1.5;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.skidSource = ctx.createBufferSource();
    this.skidSource.buffer = noiseBuf;
    this.skidSource.loop = true;

    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 1480;
    skidFilter.Q.value = 5.5;

    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;

    this.skidSource.connect(skidFilter);
    skidFilter.connect(this.skidGain);
    this.skidGain.connect(ctx.destination);
    this.skidSource.start();

    // 3. Continuous Alternating Two-Tone Police Siren
    this.sirenOsc = ctx.createOscillator();
    this.sirenOsc.type = 'triangle';
    this.sirenOsc.frequency.value = 660;

    this.sirenGain = ctx.createGain();
    this.sirenGain.gain.value = 0;

    this.sirenOsc.connect(this.sirenGain);
    this.sirenGain.connect(ctx.destination);
    this.sirenOsc.start();
  }

  updateContinuous(opts: {
    inVehicle: boolean;
    speed: number;
    maxSpeed: number;
    isSkidding: boolean;
    wantedLevel: number;
    nearPayphone: boolean;
    paused: boolean;
    elapsedSec: number;
  }) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;

    if (!this.enabled || opts.paused) {
      this.engineGain?.gain.setTargetAtTime(0, t, 0.04);
      this.skidGain?.gain.setTargetAtTime(0, t, 0.04);
      this.sirenGain?.gain.setTargetAtTime(0, t, 0.04);
      return;
    }

    if (this.engineOsc && this.engineSubOsc && this.engineFilter && this.engineGain) {
      if (opts.inVehicle) {
        const ratio = clamp(opts.speed / Math.max(200, opts.maxSpeed), 0, 1.2);
        const rpmFreq = 46 + ratio * 128;
        this.engineOsc.frequency.setTargetAtTime(rpmFreq, t, 0.05);
        this.engineSubOsc.frequency.setTargetAtTime(rpmFreq * 0.5, t, 0.05);
        this.engineFilter.frequency.setTargetAtTime(210 + ratio * 520, t, 0.05);
        this.engineGain.gain.setTargetAtTime(0.032 + ratio * 0.038, t, 0.05);
      } else {
        this.engineGain.gain.setTargetAtTime(0, t, 0.06);
      }
    }

    if (this.skidGain) {
      const targetSkid = opts.inVehicle && opts.isSkidding && opts.speed > 95 ? 0.055 : 0;
      this.skidGain.gain.setTargetAtTime(targetSkid, t, 0.035);
    }

    if (this.sirenGain && this.sirenOsc) {
      if (opts.wantedLevel >= 1) {
        const phase = Math.floor(opts.elapsedSec * 2.8) % 2;
        this.sirenOsc.frequency.setTargetAtTime(phase === 0 ? 640 : 880, t, 0.03);
        this.sirenGain.gain.setTargetAtTime(0.028 + opts.wantedLevel * 0.005, t, 0.05);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, t, 0.05);
      }
    }

    if (opts.nearPayphone && opts.elapsedSec >= this.nextPhoneRingTime) {
      this.nextPhoneRingTime = opts.elapsedSec + 1.8;
      this.playPhoneRing();
    }
  }

  playHorn(volume = 0.8, vehicleType = 'car') {
    if (!this.enabled) return;
    if (vehicleType === 'bike') {
      this.playWav('Bike horn.wav', volume);
    } else if (vehicleType === 'bus') {
      this.playWav('Bus horn.wav', volume);
    } else if (vehicleType === 'truck') {
      this.playWav('Truck horn.wav', volume);
    } else if (vehicleType === 'porsche') {
      this.playWav('Porsche horn.wav', volume);
    } else {
      this.playWav('Car horn 1.wav', volume);
    }
  }

  playImpact() {
    if (!this.enabled) return;
    this.playWav('Vehicle - vehicle smash sound (med).wav', 0.85);
  }

  playScore(isBonus = false) {
    if (!this.enabled) return;
    this.playWav(isBonus ? 'Bonus 3.wav' : 'Bonus 1.wav', 0.9);
  }

  playPunch() {
    if (!this.enabled) return;
    this.playWav('Punch to body.wav', 0.9);
  }

  playShot(rapid = false) {
    if (!this.enabled) return;
    this.playWav(rapid ? 'Singe machine gunshot.wav' : 'Gunshot.wav', 0.85);
  }

  playExplosion() {
    if (!this.enabled) return;
    this.playWav('Explosion sound for mines or missile impact.wav', 1.0);
  }

  playRocket() {
    if (!this.enabled) return;
    this.playWav('Rocket launch sound.wav', 1.0);
  }

  playMissionComplete() {
    if (!this.enabled) return;
    this.playWav('Mission complete.wav', 1.0);
  }

  playMissionFailed() {
    if (!this.enabled) return;
    this.playWav('Mission failed.wav', 1.0);
  }

  playSiren(type = 'police') {
    if (!this.enabled) return;
    this.playWav(type === 'ambulance' ? 'Ambulance siren.wav' : 'Police or fire siren.wav', 0.85);
  }

  playPhoneRing() {
    if (!this.enabled) return;
    this.playWav('Telephone ring.wav', 0.8);
  }

  playRespray() {
    if (!this.enabled) return;
    this.playWav('Car respray sound.wav', 1.0);
  }

  playCrash() {
    if (!this.enabled) return;
    this.playWav('Complete write-off car crash.wav', 0.95);
  }

  playBusted() {
    if (!this.enabled) return;
    this.playWav('Handcuffs chinking.wav', 1.0);
  }

  playDoorOpen() {
    if (!this.enabled) return;
    this.playWav('Car door open.wav', 0.9);
  }

  playDoorClose() {
    if (!this.enabled) return;
    this.playWav('Car door shut.wav', 0.9);
  }

  playVoice(name: string, volume = 0.95) {
    if (!this.enabled) return;
    const clean = name.endsWith('.wav') ? name : `${name}.wav`;
    this.playWav(clean, volume);
  }

  playCopBark() {
    const list = [
      'Freeze 1', 'Freeze 2', 'Freeze 3',
      'Hold it 1', 'Hold it 2', 'Hold it 3',
      'Drop it 1', 'Drop it 2', 'Drop it 3',
      'Spread em 1', 'Spread em 2', 'Spread em 3',
    ];
    this.playVoice(list[Math.floor(Math.random() * list.length)], 0.95);
  }

  playPanicBark() {
    const list = [
      "He's got a gun 1", "He's got a gun 2", "He's got a gun 3",
      'Run for your lives',
      'Oh my god 1', 'Oh my god 2', 'Oh my god 3', 'Oh my god 4',
      'Jesus', 'Oh Jesus', 'Woaw Jesus',
      'What the hell', 'What the fu',
    ];
    this.playVoice(list[Math.floor(Math.random() * list.length)], 0.92);
  }

  playCarjackBark() {
    const list = [
      'Hey screw you asshole 1', 'Hey screw you asshole 2',
      'Son of a bitch 1', 'Son of a bitch 2',
      'Piece of shit 1', 'Piece of shit 2',
      'Bite me twice', 'Hey bite me twice 1', 'Hey bite me twice 2',
      'Kiss my ass',
      'Jerkoff 1', 'Jerkoff 2',
      'Asshole 1', 'Asshole 2',
      'Dick wad 1', 'Dick wad 2',
      'What the fu',
    ];
    this.playVoice(list[Math.floor(Math.random() * list.length)], 0.95);
    this.playWav('Grunt and roll as driver hits ground.wav', 0.9);
  }

  playBumpBark() {
    const list = [
      'Hey watch it buddy 1', 'Hey watch it buddy 2',
      'Watch it',
      "What's the idea 1", "What's the idea 2",
      'Oi 1', 'Oi 2',
      'Hey 1', 'Hey 2', 'Hey 3',
    ];
    this.playVoice(list[Math.floor(Math.random() * list.length)], 0.88);
  }

  playAmbientBark() {
    const list = [
      'Hey 1', 'Hey 2', 'Hey 3',
      'Oi 1', 'Oi 2',
      'Wo ho', 'Woaw',
      'What the hell',
    ];
    this.playVoice(list[Math.floor(Math.random() * list.length)], 0.85);
  }

  playDeathCry() {
    if (!this.enabled) return;
    this.playWav('Death cry of person.wav', 0.95);
  }

  playSquashed() {
    if (!this.enabled) return;
    this.playWav('Squashed pedestrian.wav', 0.95);
  }

  playFallCry() {
    if (!this.enabled) return;
    this.playWav('Fall cry.wav', 0.95);
  }

  playOnFire() {
    if (!this.enabled) return;
    this.playWav('On fire scream.wav', 0.95);
  }

  playHareKrishna() {
    if (!this.enabled) return;
    this.playWav('Hare Krishna chant.wav', 0.9);
  }

  playPlayerWasted() {
    if (!this.enabled) return;
    this.playWav('Bonus lost or player killed.wav', 1.0);
  }

  playFrenzyLaugh() {
    if (!this.enabled) return;
    const list = [
      'Kill frenzy laugh 1.wav',
      'Kill frenzy laugh 2.wav',
      'Kill frenzy laugh 3.wav',
      'Kill frenzy laugh 4.wav',
      'Kill frenzy.wav',
    ];
    this.playWav(list[Math.floor(Math.random() * list.length)], 1.0);
  }
}
