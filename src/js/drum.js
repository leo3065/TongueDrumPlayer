/**
 * AeroDrum - Tongue Drum Layout Generator & Visuals
 */

// MIDI helper: Translate MIDI numbers to human readable pitch names
export function midiToNoteName(midi) {
  const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const octave = Math.floor(midi / 12) - 1;
  const noteIndex = midi % 12;
  return notes[noteIndex] + octave;
}

// Numbered musical notation (Jianpu) relative to C4 (MIDI 60)
export function midiToNumberedName(midi) {
  const pitchMap = {
    0: '1',  // C
    1: '♯1', // C#
    2: '2',  // D
    3: '♯2', // D#
    4: '3',  // E
    5: '4',  // F
    6: '♯4', // F#
    7: '5',  // G
    8: '♯5', // G#
    9: '6',  // A
    10: '♯6', // A#
    11: '7'  // B
  };

  const pitchClass = midi % 12;
  const octave = Math.floor(midi / 12) - 1; // 60 -> octave = 4

  const baseNote = pitchMap[pitchClass];
  
  if (octave > 4) {
    const dotsCount = octave - 4;
    const digit = baseNote.slice(-1);
    const prefix = baseNote.slice(0, -1);
    const dottedDigit = digit + '\u0307'.repeat(dotsCount);
    return prefix + dottedDigit;
  } else if (octave < 4) {
    const dotsCount = 4 - octave;
    const digit = baseNote.slice(-1);
    const prefix = baseNote.slice(0, -1);
    const dottedDigit = digit + '\u0323'.repeat(dotsCount);
    return prefix + dottedDigit;
  }
  
  return baseNote;
}

// Get note name/symbol depending on active notation type ('standard' vs 'numbered')
export function getNoteLabel(midi, notationType = 'standard') {
  if (notationType === 'numbered') {
    return midiToNumberedName(midi);
  }
  return midiToNoteName(midi);
}

// Return structured information for a midi note to support custom rendering
export function getNumberedNoteStruct(midi) {
  const pitchMap = {
    0: '1',   // C
    1: '♯1',  // C#
    2: '2',   // D
    3: '♯2',  // D#
    4: '3',   // E
    5: '4',   // F
    6: '♯4',  // F#
    7: '5',   // G
    8: '♯5',  // G#
    9: '6',   // A
    10: '♯6', // A#
    11: '7'   // B
  };

  const pitchClass = midi % 12;
  const octave = Math.floor(midi / 12) - 1; // 60 -> octave = 4

  const baseNote = pitchMap[pitchClass];
  const isSharp = baseNote.startsWith('♯');
  const digit = baseNote.slice(-1);

  return {
    isSharp,
    digit,
    octave,
    dotsAbove: octave > 4 ? octave - 4 : 0,
    dotsBelow: octave < 4 ? 4 - octave : 0
  };
}

// Return gorgeous HTML+CSS structure for a numbered note representation
export function getNumberedNoteHTML(midi) {
  const struct = getNumberedNoteStruct(midi);
  let html = `<span class="numbered-note-html">`;
  if (struct.isSharp) {
    html += `<span class="note-sharp">♯</span>`;
  }
  html += `<span class="note-body-wrapper">`;

  // Dots above
  if (struct.dotsAbove > 0) {
    html += `<span class="dots-above-container">`;
    for (let i = 0; i < struct.dotsAbove; i++) {
      html += `<span class="dot-above"></span>`;
    }
    html += `</span>`;
  }

  html += `<span class="note-digit">${struct.digit}</span>`;

  // Dots below
  if (struct.dotsBelow > 0) {
    html += `<span class="dots-below-container">`;
    for (let i = 0; i < struct.dotsBelow; i++) {
      html += `<span class="dot-below"></span>`;
    }
    html += `</span>`;
  }

  html += `</span></span>`;
  return html;
}

// Preset Tongue Drum Configurations using single & ring primitives
// Coordinate space: center is (0,0), outer shell radius is 1.0.
export const DRUM_PRESETS = {
  'default': {
    name: '',
    description: '',
    primitives: [
      {
        type: 'single',
        center: [0, 0],
        radius: 0.2,
        midi: 52 // E3
      },
      {
        type: 'ring',
        ringCenter: [0, 0],
        ringRadius: 0.7,
        startAngle: -90 + 360 / 14,
        tongueRadius: 0.15,
        count: 7,
        notes: [64, 60, 57, 53, 55, 59, 62], // E4, C4, A3, F3, G3, B3, D4
        noteStartRadius: 0.3
      },
      {
        type: 'ring',
        ringCenter: [0, 0],
        ringRadius: 0.8,
        startAngle: 90 + 360 / 14,
        tongueRadius: 0.1,
        count: 7,
        notes: [67, 71, 74, 76, 72, 69, 65], // G4, B4, D5, E5, C5, A4, F4
        noteStartRadius: 0.3
      }
    ]
  }
};

export class TongueDrum {
  constructor(svgElement, scaleId = 'default', onStrikeCallback = null) {
    this.svg = svgElement;
    this.scaleId = scaleId;
    this.onStrike = onStrikeCallback;
    this.tongues = []; // Flattened list of active tongues
    this.notationType = localStorage.getItem('aero_drum_notation') || 'standard';
    
    this.initLayout();
  }

  // Set new scale and rebuild layout
  setScale(scaleId) {
    if (!DRUM_PRESETS[scaleId]) return;
    this.scaleId = scaleId;
    this.initLayout();
  }

  // Set notation type ('standard' or 'numbered') and re-render labels
  setNotationType(type) {
    this.notationType = type;
    localStorage.setItem('aero_drum_notation', type);
    this.initLayout();
  }

  // Parse primitives and generate flattened tongue layout
  initLayout() {
    const preset = DRUM_PRESETS[this.scaleId];
    if (!preset) return;

    this.tongues = [];
    let idCounter = 0;

    preset.primitives.forEach(prim => {
      if (prim.type === 'single') {
        const [cx, cy] = prim.center;
        this.tongues.push({
          id: `tongue-${idCounter++}`,
          midi: prim.midi,
          noteName: getNoteLabel(prim.midi, this.notationType),
          cx: cx,
          cy: cy,
          r: prim.radius,
          type: 'single',
          ringCenter: null
        });
      } else if (prim.type === 'ring') {
        const [rcx, rcy] = prim.ringCenter;
        const R = prim.ringRadius;
        const count = prim.count;
        const tongueR = prim.tongueRadius;
        const startRad = (prim.startAngle * Math.PI) / 180;

        for (let i = 0; i < count; i++) {
          // Distribute evenly around the circle
          const angle = startRad + (i * 2 * Math.PI) / count;
          const cx = rcx + R * Math.cos(angle);
          const cy = rcy + R * Math.sin(angle);
          const noteMidi = prim.notes[i] || 60; // Fallback to Middle C

          this.tongues.push({
            id: `tongue-${idCounter++}`,
            midi: noteMidi,
            noteName: getNoteLabel(noteMidi, this.notationType),
            cx: cx,
            cy: cy,
            r: tongueR,
            type: 'ring',
            ringCenter: prim.ringCenter,
            noteStartRadius: prim.noteStartRadius || 0.0
          });
        }
      }
    });

    this.render();
  }

  // Clear and render the tongues inside the SVG group
  render() {
    const tonguesGroup = this.svg.getElementById('tongues-group');
    if (!tonguesGroup) return;

    // Clear existing tongues
    tonguesGroup.innerHTML = '';

    this.tongues.forEach(tongue => {
      // Create SVG <g> container for each tongue
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'tongue-element');
      g.setAttribute('id', tongue.id);
      g.dataset.midi = tongue.midi;

      // Create interactive circle path
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', tongue.cx.toString());
      circle.setAttribute('cy', tongue.cy.toString());
      circle.setAttribute('r', tongue.r.toString());
      circle.setAttribute('class', 'tongue-hit-area');
      g.appendChild(circle);

      // Create note name label text
      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', tongue.cx.toString());
      text.setAttribute('class', 'tongue-label');

      if (this.notationType === 'numbered') {
        const struct = getNumberedNoteStruct(tongue.midi);
        text.textContent = (struct.isSharp ? '♯' : '') + struct.digit;

        let textY = tongue.cy;
        if (struct.dotsAbove > 0) {
          textY += 0.018; // balance vertical align down
        } else if (struct.dotsBelow > 0) {
          textY -= 0.018; // balance vertical align up
        }
        text.setAttribute('y', textY.toString());
        g.appendChild(text);

        // Render dots above
        if (struct.dotsAbove > 0) {
          for (let i = 0; i < struct.dotsAbove; i++) {
            const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            dot.setAttribute('cx', tongue.cx.toString());
            const dotY = textY - 0.095 - (i * 0.03);
            dot.setAttribute('cy', dotY.toString());
            dot.setAttribute('r', '0.012');
            dot.setAttribute('class', 'tongue-dot tongue-dot-above');
            g.appendChild(dot);
          }
        }

        // Render dots below
        if (struct.dotsBelow > 0) {
          for (let i = 0; i < struct.dotsBelow; i++) {
            const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            dot.setAttribute('cx', tongue.cx.toString());
            const dotY = textY + 0.065 + (i * 0.03);
            dot.setAttribute('cy', dotY.toString());
            dot.setAttribute('r', '0.012');
            dot.setAttribute('class', 'tongue-dot tongue-dot-below');
            g.appendChild(dot);
          }
        }
      } else {
        text.setAttribute('y', tongue.cy.toString());
        text.textContent = tongue.noteName;
        g.appendChild(text);
      }

      // Bind events
      const triggerStrike = (e) => {
        e.preventDefault();
        
        // Play visual strike animation locally
        this.triggerTongueVisual(tongue.midi);
        
        // Propagate hit to controller
        if (this.onStrike) {
          this.onStrike(tongue.midi);
        }
      };

      g.addEventListener('mousedown', triggerStrike);
      g.addEventListener('touchstart', triggerStrike, { passive: false });

      tonguesGroup.appendChild(g);
    });
  }

  // Returns array of tongue coordinates and info for external overlays (like Canvas)
  getTongues() {
    return this.tongues;
  }

  // Visual feedback: flashes a tongue active when struck
  triggerTongueVisual(midi, duration = 200) {
    // Find all SVG elements representing this MIDI note (could be multiples if redundant notes, though rare)
    const elements = this.svg.querySelectorAll(`.tongue-element[data-midi="${midi}"]`);
    elements.forEach(g => {
      g.classList.add('active');
      
      // Auto remove active class after duration
      setTimeout(() => {
        g.classList.remove('active');
      }, duration);
    });
  }


}
