/**
 * AeroDrum - ABC Notation Song Editor / Composer
 */

import { parseAbc, checkPlayability, saveCustomSong } from './songs.js';
import { getNoteLabel, getNumberedNoteHTML } from './drum.js';

// MIDI number to closest simple ABC representation helper
function midiToAbcSymbol(midi) {
  // Pitches relative to C4 (MIDI 60)
  const pitchMap = {
    48: 'C,', 49: '^C,', 50: 'D,', 51: '^D,', 52: 'E,', 53: 'F,', 54: '^F,', 55: 'G,', 56: '^G,', 57: 'A,', 58: '^A,', 59: 'B,',
    60: 'C', 61: '^C', 62: 'D', 63: '^D', 64: 'E', 65: 'F', 66: '^F', 67: 'G', 68: '^G', 69: 'A', 70: '^A', 71: 'B',
    72: 'c', 73: '^c', 74: 'd', 75: '^d', 76: 'e', 77: 'f', 78: '^f', 79: 'g', 80: '^g', 81: 'a', 82: '^a', 83: 'b',
    84: "c'", 85: "^c'", 86: "d'", 87: "^d'", 88: "e'", 89: "f'", 90: "^f'", 91: "g'", 92: "^g'", 93: "a'", 94: "^a'", 95: "b'"
  };
  return pitchMap[midi] || 'C';
}

export class SongEditor {
  constructor(editorSidebarElement, tongueDrum, onSongCompiledCallback) {
    this.sidebar = editorSidebarElement;
    this.drum = tongueDrum;
    this.onSongCompiled = onSongCompiledCallback;
    this.editingSongId = null; // Track if we are editing an existing custom song

    // Elements
    this.titleInput = document.getElementById('edit-song-title');
    this.tempoInput = document.getElementById('edit-song-tempo');
    this.templateSelect = document.getElementById('edit-song-template');
    this.abcTextarea = document.getElementById('edit-abc-text');
    this.compileBtn = document.getElementById('compile-btn');
    
    this.statusBar = document.getElementById('editor-status-bar');
    this.consoleOutput = document.getElementById('console-output');
    this.padsGrid = document.getElementById('editor-pads-grid');
    
    // Cheat Sheet Modal Elements
    this.showCheatBtn = document.getElementById('toggle-cheatsheet-btn');
    this.modalOverlay = document.getElementById('cheatsheet-modal');
    this.closeModalBtn = document.getElementById('close-modal-btn');
    
    this.initEvents();
    this.updateNotePads();
  }

  editSong(song) {
    this.editingSongId = song.id.startsWith('custom-') ? song.id : null;
    this.titleInput.value = song.title;
    this.tempoInput.value = song.tempo;
    this.abcTextarea.value = song.abc;
    
    // Reset status board
    this.consoleOutput.className = 'console-body';
    this.consoleOutput.textContent = song.id.startsWith('custom-')
      ? `Editing "${song.title}". Make changes and click 'Compile & Load' to update this song.`
      : `Editing a copy of built-in "${song.title}". Click 'Compile & Load' to save it as a new Custom Song.`;
      
    this.quickValidate();
  }

  initEvents() {
    // 1. Template dropdown change
    this.templateSelect.addEventListener('change', () => {
      this.loadTemplate(this.templateSelect.value);
    });

    // 2. Real-time typing character parsing feedback
    this.abcTextarea.addEventListener('input', () => {
      this.quickValidate();
    });

    // 3. Compile Button click
    this.compileBtn.addEventListener('click', () => {
      this.compileAndLoad();
    });

    // 4. Cheat sheet modal controls
    this.showCheatBtn.addEventListener('click', () => {
      this.modalOverlay.classList.remove('hidden');
    });
    this.closeModalBtn.addEventListener('click', () => {
      this.modalOverlay.classList.add('hidden');
    });
    // Close modal on background click
    this.modalOverlay.addEventListener('click', (e) => {
      if (e.target === this.modalOverlay) {
        this.modalOverlay.classList.add('hidden');
      }
    });
  }

  // Generate note pad strike-buttons corresponding to the active drum's note set
  updateNotePads() {
    if (!this.padsGrid) return;
    this.padsGrid.innerHTML = '';
    
    // Sort quick-strike pads in ascending pitch order (lowest to highest MIDI)
    const tongues = [...this.drum.getTongues()].sort((a, b) => a.midi - b.midi);
    tongues.forEach(tongue => {
      const btn = document.createElement('button');
      btn.className = 'editor-pad-btn';
      
      if (this.drum.notationType === 'numbered') {
        btn.innerHTML = getNumberedNoteHTML(tongue.midi);
      } else {
        btn.textContent = tongue.noteName;
      }
      
      btn.addEventListener('click', () => {
        const abcSymbol = midiToAbcSymbol(tongue.midi);
        this.insertTextAtCursor(abcSymbol + ' ');
        this.drum.triggerTongueVisual(tongue.midi);
        this.quickValidate();
      });
      
      this.padsGrid.appendChild(btn);
    });
  }

  // Insert text into editor textarea at current cursor position
  insertTextAtCursor(text) {
    const start = this.abcTextarea.selectionStart;
    const end = this.abcTextarea.selectionEnd;
    const oldText = this.abcTextarea.value;
    
    this.abcTextarea.value = oldText.substring(0, start) + text + oldText.substring(end);
    
    // Position cursor right after inserted text
    this.abcTextarea.focus();
    this.abcTextarea.selectionStart = this.abcTextarea.selectionEnd = start + text.length;
  }

  loadTemplate(templateId) {
    const templates = {
      'scale-run': {
        title: 'C-Major Scale Run',
        tempo: 90,
        abc: 'C D E F G A B c | c B A G F E D C'
      },
      'twinkle': {
        title: 'Twinkle Twinkle Little Star',
        tempo: 90,
        abc: 'C C G G | A A G2 | F F E E | D D C2 | G G F F | E E D2 | G G F F | E E D2 | C C G G | A A G2 | F F E E | D D C2'
      }
    };

    const t = templates[templateId];
    if (t) {
      this.titleInput.value = t.title;
      this.tempoInput.value = t.tempo;
      this.abcTextarea.value = t.abc;
      this.quickValidate();
    }
  }

  // Fast parser check on every stroke (updating character counts and validations)
  quickValidate() {
    const text = this.abcTextarea.value.trim();
    if (text === '') {
      this.statusBar.innerHTML = '<span class="status-warn">Empty song</span>';
      return;
    }

    try {
      const tempo = parseInt(this.tempoInput.value) || 90;
      const parsed = parseAbc(text, tempo);
      const activeCount = parsed.notes.filter(n => n.midi !== null).length;
      
      this.statusBar.innerHTML = `<span class="status-ok">✔ Parsed ${activeCount} active notes (${parsed.totalBeats.toFixed(1)} beats)</span>`;
    } catch (e) {
      this.statusBar.innerHTML = `<span class="status-err">⚠ Parse error: ${e.message}</span>`;
    }
  }

  // Full compilation: parses, evaluates playability on drum, saves, and loads
  compileAndLoad() {
    const title = this.titleInput.value.trim() || 'My Custom Melody';
    const tempo = parseInt(this.tempoInput.value) || 90;
    const abcText = this.abcTextarea.value.trim();

    if (abcText === '') {
      this.consoleOutput.className = 'console-body status-err';
      this.consoleOutput.textContent = 'Compilation Error:\nCannot compile an empty song. Please write or tap notes first.';
      return;
    }

    try {
      // 1. Compile ABC to active timed note array
      const parsed = parseAbc(abcText, tempo);
      const drumMidis = this.drum.getTongues().map(t => t.midi);
      
      // 2. Run Playability Transpose Checker
      const check = checkPlayability(drumMidis, parsed.notes);
      
      // Format console logs
      let log = `== Compiling "${title}" ==\n`;
      log += `Notes Parsed: ${parsed.notes.length} total (${parsed.notes.filter(n => n.midi !== null).length} playable, ${parsed.notes.filter(n => n.midi === null).length} rests)\n`;
      log += `Total Duration: ${parsed.durationSeconds.toFixed(2)} seconds (${parsed.totalBeats.toFixed(1)} beats at ${tempo} BPM)\n\n`;
      
      log += `== Playability Status ==\n`;
      
      if (check.playable) {
        if (check.direct) {
          log += `SUCCESS: Perfect Direct Match!\nAll notes in this song exist on your current drum scale.`;
          this.consoleOutput.className = 'console-body';
        } else {
          if (check.transpose === 0) {
            log += `COMPATIBLE WITH OCTAVE SHIFTS: Playable in Original Key!\n`;
            log += `Breakdown: Some notes are shifted by octaves to fit on your drum, but the original key is preserved!\n`;
          } else {
            log += `COMPATIBLE WITH TRANSPOSE: Playable (Shifted ${check.transpose > 0 ? '+' : ''}${check.transpose} semitones)\n`;
            if (check.octaves !== undefined && check.semitones !== undefined) {
              const sText = `${check.semitones > 0 ? '+' : ''}${check.semitones} semitone${Math.abs(check.semitones) === 1 ? '' : 's'}`;
              const oText = `${check.octaves > 0 ? '+' : ''}${check.octaves} octave${Math.abs(check.octaves) === 1 ? '' : 's'}`;
              if (check.octaves !== 0 && check.semitones !== 0) {
                log += `Breakdown: ${sText} key shift combined with a ${oText} shift.\n`;
              } else if (check.octaves !== 0) {
                log += `Breakdown: pure ${oText} shift (original musical key is preserved!).\n`;
              }
            }
            if (check.octaveShiftsRequired) {
              log += `Note: Some notes are also shifted by octaves to fit your drum.\n`;
            }
          }
          log += `The visualizer will automatically map the highway lanes to match your drum's notes.`;
          this.consoleOutput.className = 'console-body';
        }
      } else {
        log += `WARNING: UNPLAYABLE ON CURRENT SCALE\n`;
        log += `Your current drum scale does not support these notes:\n`;
        const notationType = this.drum.notationType;
        const displayNotes = check.missingMidis
          ? check.missingMidis.map(m => getNoteLabel(m, notationType))
          : check.missingNotes;
        log += `  Missing Notes: ${displayNotes.join(', ')}\n\n`;
        log += `Please select a different drum scale or adjust your notation notes to fit.`;
        this.consoleOutput.className = 'console-body status-warn';
      }

      this.consoleOutput.textContent = log;

      // 3. Save custom song into localStorage so it populates the Sidebar library
      const savedSong = saveCustomSong(title, tempo, abcText, this.editingSongId);

      // 4. Pass the compiled song + checker transpose shift back to main application
      if (this.onSongCompiled) {
        // We attach the active parsed note array and properties to the saved song metadata
        const fullSongObj = {
          ...savedSong,
          notes: parsed.notes,
          durationSeconds: parsed.durationSeconds,
          transposeOffset: check.transpose,
          playability: check
        };
        this.onSongCompiled(fullSongObj);
      }

    } catch (e) {
      this.consoleOutput.className = 'console-body status-err';
      this.consoleOutput.textContent = `Compilation Failed:\nInternal parser error: ${e.message}\nCheck syntax spacing.`;
    }
  }
}
