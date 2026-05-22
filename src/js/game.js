/**
 * AeroDrum - Canvas Animation & Radial Highway Engine
 */

import { getNoteLabel, getNumberedNoteStruct } from './drum.js';

export class GameEngine {
  constructor(canvasElement, tongueDrum, onSongEndCallback = null) {
    this.canvas = canvasElement;
    this.ctx = canvasElement.getContext('2d');
    this.drum = tongueDrum;
    this.onSongEnd = onSongEndCallback;
    
    // Playback state
    this.song = null;
    this.isPlaying = false;
    this.currentTime = 0; // Current time in seconds
    this.speed = 1.0;
    this.transpose = 0;
    this.mode = 'auto';
    this.notationType = tongueDrum.notationType || 'standard';
    
    // Foresight beats relative to tempo
    this.foresightBeats = 2;
    
    // Look-ahead window (how long notes are visible before hit, in seconds)
    this.lookAhead = 2.0; 
    
    // Particle and visual effect arrays
    this.particles = [];
    this.ripples = [];
    
    // Timing and animation frame ID
    this.lastTime = 0;
    this.animationId = null;
    
    // Track note hits to avoid double triggers in auto mode
    this.triggeredNoteIndexes = new Set();
    
    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());
    
    // Start drawing loop even when idle (to render drum shell background guides)
    this.startLoop();
  }

  // Set the current active song
  setSong(parsedSong) {
    this.song = parsedSong;
    this.reset();
  }



  // Set playback speed rate
  setSpeed(rate) {
    this.speed = parseFloat(rate) || 1.0;
  }

  // Set transposition offset
  setTranspose(offset) {
    this.transpose = parseInt(offset) || 0;
  }

  // Find target tongue matching pitch class of (midi + transpose) on the drum
  getTargetTongue(midi) {
    if (midi === null) return null;
    const tongues = this.drum.getTongues();
    const target = midi + this.transpose;
    
    // 1. Try exact match first
    const exact = tongues.find(t => t.midi === target);
    if (exact) return exact;
    
    // 2. Try octave-shifted match (same pitch class)
    const candidates = tongues.filter(t => (t.midi - target) % 12 === 0);
    if (candidates.length > 0) {
      // Find the one closest in pitch
      candidates.sort((a, b) => Math.abs(a.midi - target) - Math.abs(b.midi - target));
      return candidates[0];
    }
    
    return null;
  }

  // Canvas scaling to match DOM square container
  resizeCanvas() {
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = rect.width * window.devicePixelRatio;
    this.canvas.height = rect.height * window.devicePixelRatio;
    this.ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
  }

  start() {
    if (this.isPlaying) return;
    
    // Restart from the beginning if the song has ended or is near the end
    if (this.song && this.currentTime >= (this.song.durationSeconds || 0) - 0.01) {
      this.seek(0);
    }
    
    this.isPlaying = true;
    this.lastTime = performance.now();
  }

  pause() {
    this.isPlaying = false;
  }

  stop() {
    this.pause();
    this.reset();
  }

  reset() {
    this.currentTime = 0;
    this.triggeredNoteIndexes.clear();
    
    // Clear visual effects
    this.particles = [];
    this.ripples = [];
    
    // Trigger timeline seek updates in UI
    this.updateTimelineUI();
  }

  seek(seconds) {
    if (!this.song || isNaN(seconds) || !isFinite(seconds)) return;
    this.currentTime = Math.max(0, Math.min(seconds, this.song.durationSeconds || 0));
    
    // Clear notes triggered after the seek time
    this.triggeredNoteIndexes.clear();
    this.song.notes.forEach((note, index) => {
      if (note.time < this.currentTime) {
        this.triggeredNoteIndexes.add(index);
      }
    });
    

    
    this.updateTimelineUI();
  }

  // Main animation / update loop
  startLoop() {
    const loop = (timestamp) => {
      this.update(timestamp);
      this.draw();
      this.animationId = requestAnimationFrame(loop);
    };
    this.animationId = requestAnimationFrame(loop);
  }

  stopLoop() {
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
    }
  }

  // State calculations per frame
  update(timestamp) {
    if (!this.lastTime) this.lastTime = timestamp;
    const dt = (timestamp - this.lastTime) / 1000.0; // Seconds elapsed since last frame
    this.lastTime = timestamp;

    // Dynamically calculate look-ahead seconds relative to tempo and foresight beats
    const tempo = this.song ? this.song.tempo : 90;
    this.lookAhead = this.foresightBeats * (60.0 / tempo);

    if (!this.isPlaying || !this.song) {
      this.updateEffects(dt);
      return;
    }

    // Auto Play Mode logic
    this.currentTime += dt * this.speed;
    
    // Auto-trigger notes reaching strike threshold
    this.song.notes.forEach((note, index) => {
      if (note.midi === null) return; // Skip rests
      
      if (note.time <= this.currentTime && !this.triggeredNoteIndexes.has(index)) {
        this.triggeredNoteIndexes.add(index);
        
        // Trigger visual strike on target drum
        const targetTongue = this.getTargetTongue(note.midi);
        if (targetTongue) {
          const matchedMidi = targetTongue.midi;
          this.drum.triggerTongueVisual(matchedMidi);
          
          // Spawn beautiful resonance effects
          this.spawnHitEffects(matchedMidi, note.isChord);

          // Play high-fidelity preview sound if enabled
          if (window.app && window.app.synth) {
            window.app.synth.playNote(matchedMidi);
          }
        }
      }
    });
    
    // Song finished check
    if (this.currentTime >= this.song.durationSeconds) {
      this.pause();
      this.currentTime = this.song.durationSeconds;
      if (this.onSongEnd) this.onSongEnd();
    }

    // Process particles & rings
    this.updateEffects(dt);
    
    // Dispatch seek value to UI slider
    this.updateTimelineUI();
  }


  updateEffects(dt) {
    // 1. Update shockwaves
    this.ripples.forEach(rip => {
      rip.radius += rip.speed * dt;
      rip.alpha -= rip.fadeSpeed * dt;
    });
    this.ripples = this.ripples.filter(rip => rip.alpha > 0);

    // 2. Update particles
    this.particles.forEach(p => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt; // Simple gravity pull
      p.alpha -= p.fadeSpeed * dt;
      p.size = Math.max(0.5, p.size - dt * 2.0);
    });
    this.particles = this.particles.filter(p => p.alpha > 0 && p.size > 0);
  }

  // Triggers beautiful shockwaves and particle explosions
  spawnHitEffects(transposedMidi, isChord = false) {
    const tongues = this.drum.getTongues();
    const target = tongues.find(t => t.midi === transposedMidi);
    if (!target) return;

    // Coordinate mapping to Canvas space
    const width = this.canvas.width / window.devicePixelRatio;
    const height = this.canvas.height / window.devicePixelRatio;
    const R_drum = (Math.min(width, height) / 2) / 1.03;
    const cx = width / 2 + target.cx * R_drum;
    const cy = height / 2 + target.cy * R_drum;
    const pxRadius = target.r * R_drum;

    // Determine colors: chord notes get glowing yellow
    let colorAccent = transposedMidi % 2 === 0 ? '#00f2fe' : '#9d4edd';
    let colorRipple = transposedMidi % 2 === 0 ? 'rgba(0, 242, 254, 0.6)' : 'rgba(157, 78, 221, 0.6)';
    if (isChord) {
      colorAccent = '#ffea00';
      colorRipple = 'rgba(255, 234, 0, 0.6)';
    }

    // A. Spawn expanding shockwave ring
    this.ripples.push({
      cx: cx,
      cy: cy,
      radius: pxRadius * 0.6,
      maxRadius: pxRadius * 2.5,
      speed: pxRadius * 4.0, // Expansion speed
      alpha: 1.0,
      fadeSpeed: 2.2, // Fade rate
      color: colorRipple
    });

    // B. Spawn scatter particles
    const particleCount = 12 + Math.floor(Math.random() * 8);
    for (let i = 0; i < particleCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 80;
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 30, // downward drift
        size: 2.5 + Math.random() * 3,
        alpha: 1.0,
        fadeSpeed: 1.0 + Math.random() * 1.5,
        color: colorAccent
      });
    }
  }

  // Draw visualizer
  draw() {
    const width = this.canvas.width / window.devicePixelRatio;
    const height = this.canvas.height / window.devicePixelRatio;
    this.ctx.clearRect(0, 0, width, height);

    const R_drum = (Math.min(width, height) / 2) / 1.03;
    const centerX = width / 2;
    const centerY = height / 2;

    const tongues = this.drum.getTongues();

    // 1. Draw Radial Highways (Guides)
    tongues.forEach(tongue => {
      if (tongue.type === 'single') {
        // Single tongues (Osu-style) do NOT have guide lanes
        return;
      }

      // Otherwise it is a ring tongue. Lane starts at noteStartRadius offset from ring center and goes to tongue center.
      const rcx = tongue.ringCenter ? tongue.ringCenter[0] : 0;
      const rcy = tongue.ringCenter ? tongue.ringCenter[1] : 0;
      const dist = Math.hypot(tongue.cx - rcx, tongue.cy - rcy);
      const startRatio = dist > 0 ? Math.min(1.0, (tongue.noteStartRadius || 0.0) / dist) : 0.0;
      const startX = centerX + (rcx + (tongue.cx - rcx) * startRatio) * R_drum;
      const startY = centerY + (rcy + (tongue.cy - rcy) * startRatio) * R_drum;
      const endX = centerX + tongue.cx * R_drum;
      const endY = centerY + tongue.cy * R_drum;
      
      // Lane color based on state
      const isActive = false;

      if (isActive) {
        this.ctx.strokeStyle = 'rgba(157, 78, 221, 0.5)';
        this.ctx.shadowColor = '#9d4edd';
        this.ctx.shadowBlur = 8;
      } else {
        this.ctx.strokeStyle = 'rgba(0, 242, 254, 0.12)';
        this.ctx.shadowBlur = 0;
      }

      this.ctx.lineWidth = 1.5;
      this.ctx.setLineDash([4, 6]);
      this.ctx.beginPath();
      this.ctx.moveTo(startX, startY);
      this.ctx.lineTo(endX, endY);
      this.ctx.stroke();
      this.ctx.setLineDash([]);
      this.ctx.shadowBlur = 0; // Reset shadow
    });

    // Draw concentric emerge ring guide (Maimai-style starting boundary)
    this.ctx.beginPath();
    this.ctx.arc(centerX, centerY, 0.3 * R_drum, 0, Math.PI * 2);
    this.ctx.strokeStyle = 'rgba(0, 242, 254, 0.1)';
    this.ctx.lineWidth = 1.5;
    this.ctx.setLineDash([2, 4]);
    this.ctx.stroke();
    this.ctx.setLineDash([]);

    // 2. Draw active incoming visual notes (only if song is loaded)
    if (this.song) {
      const activeNotes = this.song.notes.filter(note => {
        // Display notes in look-ahead window
        return note.midi !== null && 
               note.time >= this.currentTime && 
               note.time <= this.currentTime + this.lookAhead;
      });

      activeNotes.forEach(note => {
        const targetTongue = this.getTargetTongue(note.midi);
        if (!targetTongue) return;
        const transposedMidi = targetTongue.midi;

        // Calculate progress from 0.0 (entering) to 1.0 (hitting)
        const progress = 1.0 - (note.time - this.currentTime) / this.lookAhead;
        const clampedProgress = Math.max(0, Math.min(1, progress));

        const targetX = centerX + targetTongue.cx * R_drum;
        const targetY = centerY + targetTongue.cy * R_drum;
        const pxRadius = targetTongue.r * R_drum;

        if (targetTongue.type === 'single') {
          // --- OSU-STYLE: Shrinking approach circle centered on the tongue ---
          const approachScale = 3.0 - clampedProgress * 2.0; // 3.0 down to 1.0
          const approachRadius = pxRadius * approachScale;
          let colorAccent = transposedMidi % 2 === 0 ? '#00f2fe' : '#9d4edd';
          if (note.isChord) {
            colorAccent = '#ffea00';
          }

          this.ctx.save();
          
          // Draw the approach circle
          this.ctx.beginPath();
          this.ctx.arc(targetX, targetY, approachRadius, 0, Math.PI * 2);
          this.ctx.strokeStyle = colorAccent;
          this.ctx.lineWidth = 2 + (1.0 - clampedProgress) * 2;
          this.ctx.shadowColor = colorAccent;
          this.ctx.shadowBlur = 8;
          this.ctx.stroke();

          // Draw an inner core pulse cue on the tongue itself
          this.ctx.beginPath();
          this.ctx.arc(targetX, targetY, pxRadius * 0.45, 0, Math.PI * 2);
          this.ctx.fillStyle = colorAccent;
          this.ctx.globalAlpha = clampedProgress * 0.7;
          this.ctx.fill();

          this.ctx.restore();
        } else {
          // --- MAIMAI-STYLE: Note emerging from ring center and traveling outwards to the tongue ---
          // Fade in during the first 30% of its travel.
          const rcx = targetTongue.ringCenter ? targetTongue.ringCenter[0] : 0;
          const rcy = targetTongue.ringCenter ? targetTongue.ringCenter[1] : 0;
          const dist = Math.hypot(targetTongue.cx - rcx, targetTongue.cy - rcy);
          const startRatio = dist > 0 ? Math.min(1.0, (targetTongue.noteStartRadius || 0.0) / dist) : 0.0;
          const startX = centerX + (rcx + (targetTongue.cx - rcx) * startRatio) * R_drum;
          const startY = centerY + (rcy + (targetTongue.cy - rcy) * startRatio) * R_drum;

          // Note Coordinate Interpolation (from offset outwards to target tongue)
          const noteX = startX + (targetX - startX) * clampedProgress;
          const noteY = startY + (targetY - startY) * clampedProgress;

          // Fade in during the first 30% of progress (progress / 0.3)
          let opacity = 1.0;
          if (clampedProgress < 0.3) {
            opacity = clampedProgress / 0.3;
          }

          this.ctx.save();
          this.ctx.globalAlpha = opacity;

          // Draw note circle with glow
          this.ctx.beginPath();
          const noteSize = 12;
          this.ctx.arc(noteX, noteY, noteSize, 0, Math.PI * 2);
          
          // Dynamic styling: alternate colors, neon yellow for chords
          let colorAccent = transposedMidi % 2 === 0 ? '#00f2fe' : '#9d4edd';
          if (note.isChord) {
            colorAccent = '#ffea00';
          }
          this.ctx.fillStyle = colorAccent;
          
          this.ctx.shadowColor = colorAccent;
          this.ctx.shadowBlur = 12;
          this.ctx.fill();
          this.ctx.shadowBlur = 0; // reset glow

          if (this.notationType === 'numbered') {
            const struct = getNumberedNoteStruct(transposedMidi);
            const textToDraw = (struct.isSharp ? '♯' : '') + struct.digit;
            
            this.ctx.fillStyle = '#ffffff';
            this.ctx.font = 'bold 10px Outfit, Inter, sans-serif';
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'middle';
            
            let textOffsetY = 0;
            if (struct.dotsAbove > 0) {
              textOffsetY = 1.2;
            } else if (struct.dotsBelow > 0) {
              textOffsetY = -1.2;
            }
            
            this.ctx.fillText(textToDraw, noteX, noteY + textOffsetY);

            // Draw dots above
            if (struct.dotsAbove > 0) {
              this.ctx.fillStyle = '#ffffff';
              for (let i = 0; i < struct.dotsAbove; i++) {
                this.ctx.beginPath();
                const dotY = noteY + textOffsetY - 8.8 - (i * 3.0);
                this.ctx.arc(noteX, dotY, 1.2, 0, Math.PI * 2);
                this.ctx.fill();
              }
            }

            // Draw dots below
            if (struct.dotsBelow > 0) {
              this.ctx.fillStyle = '#ffffff';
              for (let i = 0; i < struct.dotsBelow; i++) {
                this.ctx.beginPath();
                const dotY = noteY + textOffsetY + 7.2 + (i * 3.0);
                this.ctx.arc(noteX, dotY, 1.2, 0, Math.PI * 2);
                this.ctx.fill();
              }
            }
          } else {
            this.ctx.fillStyle = '#ffffff';
            this.ctx.font = 'bold 10px Outfit, Inter, sans-serif';
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'middle';
            const noteSymbol = getNoteLabel(transposedMidi, this.notationType);
            this.ctx.fillText(noteSymbol, noteX, noteY);
          }

          // Draw thin surrounding timing halo
          this.ctx.beginPath();
          this.ctx.arc(noteX, noteY, noteSize * 1.6, 0, Math.PI * 2);
          this.ctx.strokeStyle = `rgba(255, 255, 255, ${0.15 + clampedProgress * 0.25})`;
          this.ctx.lineWidth = 1;
          this.ctx.stroke();

          this.ctx.restore();
        }
      });
    }

    // 3. Draw Expanding Shockwave Resonance Rings
    this.ripples.forEach(rip => {
      this.ctx.beginPath();
      this.ctx.arc(rip.cx, rip.cy, rip.radius, 0, Math.PI * 2);
      this.ctx.strokeStyle = rip.color;
      this.ctx.lineWidth = 2;
      this.ctx.globalAlpha = rip.alpha;
      this.ctx.stroke();
      this.ctx.globalAlpha = 1.0; // Reset
    });

    // 4. Draw Scattered Particles
    this.particles.forEach(p => {
      this.ctx.beginPath();
      this.ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      this.ctx.fillStyle = p.color;
      this.ctx.globalAlpha = p.alpha;
      this.ctx.fill();
      this.ctx.globalAlpha = 1.0; // Reset
    });
  }

  // Coordinates with play slider in index.html
  updateTimelineUI() {
    const slider = document.getElementById('timeline-slider');
    const fill = document.getElementById('slider-progress');
    const currentText = document.getElementById('current-time');
    const totalText = document.getElementById('total-time');

    if (!slider || !this.song) return;

    const currentSecs = isNaN(this.currentTime) ? 0 : this.currentTime;
    const totalSecs = (this.song && !isNaN(this.song.durationSeconds)) ? this.song.durationSeconds : 0;

    // Time text formats: M:SS
    const formatTime = (secs) => {
      if (isNaN(secs) || !isFinite(secs)) return '0:00';
      const m = Math.floor(secs / 60);
      const s = Math.floor(secs % 60);
      return `${m}:${s < 10 ? '0' : ''}${s}`;
    };

    currentText.textContent = formatTime(currentSecs);
    totalText.textContent = formatTime(totalSecs);

    const percent = totalSecs > 0 ? (currentSecs / totalSecs) * 100 : 0;
    slider.value = percent.toString();
    if (fill) fill.style.width = `${percent}%`;
  }
}
