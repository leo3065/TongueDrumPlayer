/**
 * AeroDrum - Physical Modeling Steel Tongue Drum Synthesizer
 */

export class DrumSynth {
  constructor() {
    this.ctx = null;
    this.masterVolume = null;
    
    // Stereo Feedback Delay Network (Ambient Reverb) nodes
    this.delayL = null;
    this.delayR = null;
    this.delayLFilter = null;
    this.delayRFilter = null;
    this.feedbackL = null;
    this.feedbackR = null;
    this.crossFeedbackL = null;
    this.crossFeedbackR = null;
    
    this.isEnabled = true;
  }

  // Lazy initialize AudioContext on first user interaction to satisfy browser security
  init() {
    if (this.ctx) return;
    
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioContextClass();
    
    // 1. Master Volume & Dynamics Compressor (prevents clipping)
    this.masterVolume = this.ctx.createGain();
    this.masterVolume.gain.setValueAtTime(0.35, this.ctx.currentTime);
    
    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-20, this.ctx.currentTime);
    compressor.knee.setValueAtTime(30, this.ctx.currentTime);
    compressor.ratio.setValueAtTime(4, this.ctx.currentTime);
    compressor.attack.setValueAtTime(0.005, this.ctx.currentTime);
    compressor.release.setValueAtTime(0.05, this.ctx.currentTime);
    
    // Connect volume -> compressor -> destination
    this.masterVolume.connect(compressor);
    compressor.connect(this.ctx.destination);
    
    // 2. Setup Lush Feedback Delay Network (Ambient Reverb Space)
    this.initAmbientDelay();
  }

  initAmbientDelay() {
    const ctx = this.ctx;
    
    // Create stereo delays
    this.delayL = ctx.createDelay(1.0);
    this.delayR = ctx.createDelay(1.0);
    
    // Lush delay timings (non-harmonic numbers to avoid flutter echoes)
    this.delayL.delayTime.setValueAtTime(0.38, ctx.currentTime);
    this.delayR.delayTime.setValueAtTime(0.53, ctx.currentTime);
    
    // Dampening filters inside delay loop (makes echoes warmer over time)
    this.delayLFilter = ctx.createBiquadFilter();
    this.delayRFilter = ctx.createBiquadFilter();
    this.delayLFilter.type = 'lowpass';
    this.delayRFilter.type = 'lowpass';
    this.delayLFilter.frequency.setValueAtTime(1400, ctx.currentTime);
    this.delayRFilter.frequency.setValueAtTime(1200, ctx.currentTime);
    
    // Feedback nodes
    this.feedbackL = ctx.createGain();
    this.feedbackR = ctx.createGain();
    this.feedbackL.gain.setValueAtTime(0.35, ctx.currentTime);
    this.feedbackR.gain.setValueAtTime(0.30, ctx.currentTime);
    
    // Cross feedback gain (mixes left echo into right and vice versa for stereo width)
    this.crossFeedbackL = ctx.createGain();
    this.crossFeedbackR = ctx.createGain();
    this.crossFeedbackL.gain.setValueAtTime(0.15, ctx.currentTime);
    this.crossFeedbackR.gain.setValueAtTime(0.20, ctx.currentTime);
    
    // Create stereo splitter/merger to route echos left and right
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    
    // Connections for Left Delay Loop
    this.masterVolume.connect(this.delayL);
    this.delayL.connect(this.delayLFilter);
    this.delayLFilter.connect(this.feedbackL);
    this.feedbackL.connect(this.delayL); // direct feedback
    
    // Connections for Right Delay Loop
    this.masterVolume.connect(this.delayR);
    this.delayR.connect(this.delayRFilter);
    this.delayRFilter.connect(this.feedbackR);
    this.feedbackR.connect(this.delayR); // direct feedback
    
    // Cross routing for space expansion
    this.feedbackL.connect(this.crossFeedbackL);
    this.crossFeedbackL.connect(this.delayR);
    
    this.feedbackR.connect(this.crossFeedbackR);
    this.crossFeedbackR.connect(this.delayL);
    
    // Output delays to stereo channels
    this.delayLFilter.connect(merger, 0, 0);
    this.delayRFilter.connect(merger, 0, 1);
    
    // Reverb gain node
    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(0.22, ctx.currentTime); // Subtle reverb level
    merger.connect(wetGain);
    wetGain.connect(ctx.destination);
  }

  // Play a metallic tongue sound physically synthesized using the Web Audio API
  playNote(midi, velocity = 1.0) {
    this.init(); // Auto-ensure AudioContext
    
    if (!this.isEnabled) return;
    
    // Resume context if paused by browser autoplay security
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    
    const now = this.ctx.currentTime;
    const f0 = 440.0 * Math.pow(2.0, (midi - 69.0) / 12.0); // Convert MIDI to Hz
    
    // ----------------------------------------------------
    // 1. ADDITIVE RESONANT PARTIALS (Steel Drum Timbre)
    // ----------------------------------------------------
    // Ratios representing physical overtones of a steel tongue:
    // f0 (fundamental), 2.0x (octave), 3.0x (octave + fifth), 4.0x (double octave)
    const partials = [
      { ratio: 1.0,  gain: 0.60, decay: 2.2, type: 'triangle' }, // Warm foundation
      { ratio: 2.00, gain: 0.25, decay: 1.2, type: 'sine' },     // Pure octave
      { ratio: 2.98, gain: 0.18, decay: 0.6, type: 'sine' },     // Slight metallic detuning
      { ratio: 4.00, gain: 0.08, decay: 0.3, type: 'sine' }      // Bright ring
    ];
    
    partials.forEach(p => {
      const osc = this.ctx.createOscillator();
      const gainNode = this.ctx.createGain();
      
      osc.type = p.type;
      osc.frequency.setValueAtTime(f0 * p.ratio, now);
      
      // Volume Envelope: rapid fade-in, exponential decay
      gainNode.gain.setValueAtTime(0, now);
      gainNode.gain.linearRampToValueAtTime(p.gain * velocity * 0.4, now + 0.006);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);
      
      osc.connect(gainNode);
      gainNode.connect(this.masterVolume);
      
      osc.start(now);
      osc.stop(now + p.decay + 0.1);
    });
    
    // ----------------------------------------------------
    // 2. MALLET STRIKE TRANSIENT (The mallet/finger tap)
    // ----------------------------------------------------
    // A. High-pass filter noise burst
    const noiseDuration = 0.015; // 15ms burst
    const bufferSize = this.ctx.sampleRate * noiseDuration;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    
    const noiseSource = this.ctx.createBufferSource();
    noiseSource.buffer = buffer;
    
    const noiseFilter = this.ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(1000, now);
    noiseFilter.Q.setValueAtTime(3.0, now);
    
    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.12 * velocity, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + noiseDuration);
    
    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(this.masterVolume);
    
    noiseSource.start(now);
    noiseSource.stop(now + noiseDuration + 0.05);

    // B. High-pitch strike oscillator (simulates the sharp metallic attack ping)
    const strikeOsc = this.ctx.createOscillator();
    const strikeGain = this.ctx.createGain();
    
    strikeOsc.type = 'sine';
    strikeOsc.frequency.setValueAtTime(f0 * 3.4, now); // high metallic partial
    
    strikeGain.gain.setValueAtTime(0.15 * velocity, now);
    strikeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02); // very fast decay
    
    strikeOsc.connect(strikeGain);
    strikeGain.connect(this.masterVolume);
    
    strikeOsc.start(now);
    strikeOsc.stop(now + 0.05);
  }

  // Toggles audio on/off
  toggle(state) {
    this.isEnabled = state;
    if (!state && this.ctx && this.ctx.state === 'running') {
      // Clean mute delays if disabled mid-resonance
      this.masterVolume.gain.setValueAtTime(0, this.ctx.currentTime);
    } else if (state && this.ctx) {
      this.masterVolume.gain.setValueAtTime(0.35, this.ctx.currentTime);
    }
  }
}
