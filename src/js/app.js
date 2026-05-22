/**
 * AeroDrum - Main Application Controller
 */

import { TongueDrum, getNoteLabel, getNumberedNoteHTML } from './drum.js';
import { GameEngine } from './game.js';
import { SongEditor } from './editor.js';
import { DrumSynth } from './audio.js';
import { BUILTIN_SONGS, parseAbc, checkPlayability, getCustomSongs, deleteCustomSong, saveCustomSong } from './songs.js';

class App {
  constructor() {
    this.drum = null;
    this.game = null;
    this.editor = null;
    this.synth = new DrumSynth();
    
    this.currentSong = null;
    this.currentSongPlayability = null;
    
    this.init();
  }

  init() {
    // 1. Initialize Tongue Drum
    const svgEl = document.getElementById('drum-svg');
    this.drum = new TongueDrum(svgEl, 'default', (midi) => {
      this.handleDrumStrike(midi);
    });

    // 2. Initialize Game Engine
    const canvasEl = document.getElementById('rhythm-canvas');
    this.game = new GameEngine(canvasEl, this.drum, () => {
      this.handleSongFinished();
    });

    // 3. Initialize Song Editor
    const editorEl = document.getElementById('song-editor-sidebar');
    this.editor = new SongEditor(editorEl, this.drum, (compiledSong) => {
      this.handleCustomSongCompiled(compiledSong);
    });

    // 4. Initialize Note Labels Dropdown Selector State
    const notationSelect = document.getElementById('notation-select');
    if (notationSelect) {
      notationSelect.value = this.drum.notationType;
    }

    // 5. Bind DOM UI events
    this.bindEvents();
    this.bindKeyboardEvents();

    // 5. Populate Song Browser lists
    this.loadSongBrowser();

    // 6. Select the first built-in song by default
    if (BUILTIN_SONGS.length > 0) {
      this.selectSong(BUILTIN_SONGS[0]);
    }
  }

  bindEvents() {
    // A. Drum Scale Dropdown Switch
    const drumSelect = document.getElementById('drum-select');
    drumSelect.addEventListener('change', () => {
      const scaleId = drumSelect.value;
      
      // Stop active games to prevent synchronization issues
      this.game.stop();
      this.setPlayPauseState(false);
      
      // Rebuild drum and note pads
      this.drum.setScale(scaleId);
      this.editor.updateNotePads();
      
      // Recheck active song compatibility with new scale
      if (this.currentSong) {
        this.selectSong(this.currentSong, false); // Reload playability, don't restart play
      }
    });



    // C. Play / Pause Button
    const playBtn = document.getElementById('play-btn');
    playBtn.addEventListener('click', () => {
      if (this.game.isPlaying) {
        this.game.pause();
        this.setPlayPauseState(false);
      } else {
        this.game.start();
        this.setPlayPauseState(true);
      }
    });

    // D. Stop Button
    const stopBtn = document.getElementById('stop-btn');
    stopBtn.addEventListener('click', () => {
      this.game.stop();
      this.setPlayPauseState(false);
    });

    // E. Timeline Slider Drag Seek
    const timelineSlider = document.getElementById('timeline-slider');
    timelineSlider.addEventListener('input', () => {
      if (!this.currentSong) return;
      const percent = parseFloat(timelineSlider.value);
      if (isNaN(percent)) return;
      const duration = this.currentSong.durationSeconds;
      if (isNaN(duration) || duration <= 0) return;
      const targetSeconds = (percent / 100.0) * duration;
      if (isNaN(targetSeconds) || !isFinite(targetSeconds)) return;
      this.game.seek(targetSeconds);
    });

    // F. Speed Dropdown Selector
    const speedSelect = document.getElementById('speed-select');
    speedSelect.addEventListener('change', () => {
      this.game.setSpeed(parseFloat(speedSelect.value));
    });

    // G. Composer Sidebar Draw Toggle Controls
    const openEditorBtn = document.getElementById('open-editor-btn');
    const closeEditorBtn = document.getElementById('close-editor-btn');
    const editorSidebar = document.getElementById('song-editor-sidebar');

    openEditorBtn.addEventListener('click', () => {
      // Clear the editor fields for a fresh song compose
      this.editor.editingSongId = null;
      this.editor.titleInput.value = '';
      this.editor.tempoInput.value = '90';
      this.editor.abcTextarea.value = '';
      this.editor.consoleOutput.className = 'console-body';
      this.editor.consoleOutput.textContent = 'Ready to compile. Write notes below or select a template.';
      if (this.editor.templateSelect) {
        this.editor.templateSelect.value = '';
      }
      this.editor.quickValidate();

      editorSidebar.classList.add('open');
      this.editor.updateNotePads(); // Refresh pads to match drum scale
    });

    closeEditorBtn.addEventListener('click', () => {
      editorSidebar.classList.remove('open');
    });

    // K. Import Song JSON Control
    const importSongBtn = document.getElementById('import-song-btn');
    const importSongInput = document.getElementById('import-song-input');
    if (importSongBtn && importSongInput) {
      importSongBtn.addEventListener('click', () => {
        importSongInput.click();
      });

      importSongInput.addEventListener('change', (event) => {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (e) => {
          try {
            const data = JSON.parse(e.target.result);
            if (!data.title || !data.abc) {
              alert('Invalid song JSON file. It must contain "title" and "abc" properties.');
              return;
            }
            const tempo = parseInt(data.tempo) || 90;
            
            // Save as a new custom song
            const savedSong = saveCustomSong(data.title, tempo, data.abc);
            
            // Reload sidebar browser
            this.loadSongBrowser();
            
            // Select and load it
            this.selectSong(savedSong);
            
            // Automatically open editor for the imported song
            if (editorSidebar) {
              editorSidebar.classList.add('open');
              this.editor.editSong(savedSong);
              this.editor.updateNotePads();
            }

            // Reset file input value to allow re-importing same file
            importSongInput.value = '';
          } catch (err) {
            alert('Error parsing JSON file: ' + err.message);
          }
        };
        reader.readAsText(file);
      });
    }

    // H. Sound Preview Toggle Switch
    const soundToggle = document.getElementById('sound-toggle');
    if (soundToggle) {
      // Sync initial state
      this.synth.toggle(soundToggle.checked);
      
      soundToggle.addEventListener('change', () => {
        this.synth.toggle(soundToggle.checked);
      });
    }

    // I. Foresight Beats Slider
    const foresightSlider = document.getElementById('foresight-slider');
    const foresightDisplay = document.getElementById('foresight-display');
    if (foresightSlider && foresightDisplay) {
      // Sync initial state
      const initialVal = parseFloat(foresightSlider.value) || 2.0;
      this.game.foresightBeats = initialVal;
      foresightDisplay.textContent = initialVal;

      foresightSlider.addEventListener('input', () => {
        const val = parseFloat(foresightSlider.value) || 2.0;
        this.game.foresightBeats = val;
        foresightDisplay.textContent = val;
      });
    }

    // J. Note Labels Dropdown Switch (Standard vs Numbered)
    const notationSelect = document.getElementById('notation-select');
    if (notationSelect) {
      notationSelect.addEventListener('change', () => {
        const notation = notationSelect.value;
        
        // 1. Update drum and re-render SVG labels
        this.drum.setNotationType(notation);
        
        // 2. Sync active notation to game engine and redraw canvas
        this.game.notationType = notation;
        
        // 3. Update composer sidebar pads
        this.editor.updateNotePads();
        
        // 4. Update playability panel UI
        if (this.currentSong && this.currentSongPlayability) {
          this.updatePlayabilityPanelUI(this.currentSongPlayability);
        }
      });
    }
  }

  bindKeyboardEvents() {
    window.addEventListener('keydown', (e) => {
      // 1. Ignore if typing in editor fields
      if (document.activeElement && 
          (document.activeElement.tagName === 'INPUT' || 
           document.activeElement.tagName === 'TEXTAREA' || 
           document.activeElement.isContentEditable)) {
        return;
      }
      
      const key = e.key.toLowerCase();
      
      // 2. Playback control shortcuts
      if (e.code === 'Space') {
        e.preventDefault(); // Prevent page scroll
        const playBtn = document.getElementById('play-btn');
        if (playBtn) playBtn.click();
      } else if (e.key === 'Escape' || key === 's') {
        const stopBtn = document.getElementById('stop-btn');
        if (stopBtn) stopBtn.click();
      }
      
      // 3. Drum playable keys (QWERTY home row & top row mapping)
      const keyMap = {
        // Lower row/octave
        'a': 52, // E3 (lowest center)
        's': 53, // F3
        'd': 55, // G3
        'f': 57, // A3
        'g': 59, // B3
        'h': 60, // C4
        'j': 62, // D4
        'k': 64, // E4
        
        // Upper row/octave
        'q': 65, // F4
        'w': 67, // G4
        'e': 69, // A4
        'r': 71, // B4
        't': 72, // C5
        'y': 74, // D5
        'u': 76  // E5 (highest)
      };
      
      if (keyMap[key] !== undefined) {
        const midi = keyMap[key];
        
        // Strike the drum physically
        this.drum.triggerTongueVisual(midi);
        this.handleDrumStrike(midi);
        
        // Proactively spawn a small wave on canvas visualizer
        this.game.spawnHitEffects(midi, false);
      }
    });
  }

  // Load lists of built-in and user-saved songs
  loadSongBrowser() {
    const builtinList = document.getElementById('builtin-song-list');
    const customList = document.getElementById('custom-song-list');

    builtinList.innerHTML = '';
    customList.innerHTML = '';

    // Populate Preloaded Melodies
    BUILTIN_SONGS.forEach(song => {
      const el = this.createSongItemElement(song, false);
      builtinList.appendChild(el);
    });

    // Populate Local Custom Composers
    const customs = getCustomSongs();
    if (customs.length === 0) {
      customList.innerHTML = '<div class="song-subtitle" style="padding-left: 0.5rem; color: var(--color-muted); font-size: 0.8rem;">No custom songs yet.</div>';
    } else {
      customs.forEach(song => {
        const el = this.createSongItemElement(song, true);
        customList.appendChild(el);
      });
    }
  }

  createSongItemElement(song, isCustom) {
    const div = document.createElement('div');
    div.className = 'song-item';
    div.dataset.id = song.id;
    if (this.currentSong && this.currentSong.id === song.id) {
      div.classList.add('active');
    }

    const titleRow = document.createElement('div');
    titleRow.className = 'song-title-row';

    const wrapper = document.createElement('div');
    wrapper.className = 'song-name-wrapper';

    const name = document.createElement('span');
    name.className = 'song-name';
    name.textContent = song.title;
    wrapper.appendChild(name);
    titleRow.appendChild(wrapper);

    // Scrolling title on hover logic for long song names
    div.addEventListener('mouseenter', () => {
      const nameEl = div.querySelector('.song-name');
      const wrapEl = div.querySelector('.song-name-wrapper');
      if (!nameEl || !wrapEl) return;
      const wrapWidth = wrapEl.clientWidth;
      const nameWidth = nameEl.scrollWidth;
      if (nameWidth > wrapWidth) {
        const overflow = nameWidth - wrapWidth;
        // Slide left with speed proportional to distance (approx 35px per sec)
        const duration = Math.max(1.2, overflow / 35);
        nameEl.style.transition = `transform ${duration}s linear`;
        nameEl.style.transform = `translateX(-${overflow + 8}px)`;
      }
    });

    div.addEventListener('mouseleave', () => {
      const nameEl = div.querySelector('.song-name');
      if (!nameEl) return;
      nameEl.style.transition = 'transform 0.4s ease-out';
      nameEl.style.transform = 'translateX(0)';
    });

    const actionsWrapper = document.createElement('div');
    actionsWrapper.className = 'song-actions';

    // 1. Edit Button (for all songs, so users can remix built-ins or edit customs)
    const editBtn = document.createElement('button');
    editBtn.className = 'song-action-btn edit-song-btn';
    editBtn.title = 'Edit / Remix Song';
    editBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const editorSidebar = document.getElementById('song-editor-sidebar');
      if (editorSidebar) {
        editorSidebar.classList.add('open');
        this.editor.editSong(song);
        this.editor.updateNotePads();
      }
    });
    actionsWrapper.appendChild(editBtn);

    // 2. Export Button (for all songs)
    const exportBtn = document.createElement('button');
    exportBtn.className = 'song-action-btn export-song-btn';
    exportBtn.title = 'Export Song to File';
    exportBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
    exportBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      
      const songData = {
        title: song.title,
        tempo: song.tempo,
        abc: song.abc
      };
      
      const blob = new Blob([JSON.stringify(songData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${song.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
    actionsWrapper.appendChild(exportBtn);

    // 3. Delete Button (only if custom)
    if (isCustom) {
      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'delete-song-btn';
      deleteBtn.title = 'Delete Custom Song';
      deleteBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>';
      
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        
        if (this.currentSong && this.currentSong.id === song.id) {
          this.game.stop();
          this.setPlayPauseState(false);
          this.currentSong = null;
        }
        
        deleteCustomSong(song.id);
        this.loadSongBrowser();
        
        if (!this.currentSong && BUILTIN_SONGS.length > 0) {
          this.selectSong(BUILTIN_SONGS[0]);
        }
      });
      actionsWrapper.appendChild(deleteBtn);
    }
    
    titleRow.appendChild(actionsWrapper);
    div.appendChild(titleRow);

    const metaRow = document.createElement('div');
    metaRow.className = 'song-meta-row';

    const tempo = document.createElement('span');
    tempo.textContent = `${song.tempo} BPM`;
    metaRow.appendChild(tempo);

    // Compute and display song duration (including starting and ending empty beats)
    const parsed = parseAbc(song.abc, song.tempo);
    const duration = parsed.durationSeconds;
    const mins = Math.floor(duration / 60);
    const secs = Math.floor(duration % 60);
    const timeStr = `${mins}:${secs.toString().padStart(2, '0')}`;

    const lengthBadge = document.createElement('span');
    lengthBadge.className = 'song-badge';
    lengthBadge.textContent = timeStr;
    metaRow.appendChild(lengthBadge);

    div.appendChild(metaRow);

    // Select song on click
    div.addEventListener('click', () => {
      this.selectSong(song);
    });

    return div;
  }

  // Load selected song, analyze compatibility, and mount into Game Engine
  selectSong(song, stopPlayback = true) {
    if (stopPlayback) {
      this.game.stop();
      this.setPlayPauseState(false);
    }

    // 1. Compile/parse the song's ABC text
    const parsed = parseAbc(song.abc, song.tempo);
    
    // 2. Fetch active drum notes
    const drumNotes = this.drum.getTongues().map(t => t.midi);
    
    // 3. Compute Transpose and Playability stats
    const check = checkPlayability(drumNotes, parsed.notes);
    
    // Attach active parsed structure
    const loadedSongObj = {
      ...song,
      notes: parsed.notes,
      durationSeconds: parsed.durationSeconds
    };

    this.currentSong = loadedSongObj;
    this.currentSongPlayability = check;

    // 4. Pass down to game engine
    this.game.setSong(loadedSongObj);
    this.game.setTranspose(check.transpose);

    // 5. Update left sidebar indicators
    this.updatePlayabilityPanelUI(check);

    // Highlight active card
    const items = document.querySelectorAll('.song-item');
    items.forEach(el => {
      if (el.dataset.id === song.id) {
        el.classList.add('active');
      } else {
        el.classList.remove('active');
      }
    });

    // Update center status overlay text
    const statusInfo = document.getElementById('status-info') || document.querySelector('.status-info');
    if (statusInfo) {
      statusInfo.textContent = song.title;
    }
  }

  // Draw compatibility badges and notes descriptors in sidebar panel
  updatePlayabilityPanelUI(check) {
    const panel = document.getElementById('playability-panel');
    const indicator = document.getElementById('status-indicator');
    const details = document.getElementById('status-details');

    if (!panel || !indicator || !details) return;

    // Reset styles
    indicator.className = 'status-indicator';

    if (check.playable) {
      if (check.direct) {
        indicator.classList.add('ready');
        indicator.textContent = 'Perfect';
        details.innerHTML = `All song notes map perfectly to your active drum scale. Ready to practice directly!`;
      } else {
        indicator.classList.add('transposed');
        
        let desc = '';
        if (check.transpose === 0) {
          indicator.textContent = 'Octave Folded';
          desc = `Notes fit the original key when some notes are shifted by octaves.`;
        } else {
          indicator.textContent = `Transposed ${check.transpose > 0 ? '+' : ''}${check.transpose}`;
          desc = `Notes fit when transposed <strong>${check.transpose > 0 ? '+' : ''}${check.transpose} semitones</strong>.`;
          
          if (check.octaves !== undefined && check.semitones !== undefined) {
            const sText = `${check.semitones > 0 ? '+' : ''}${check.semitones} semitone${Math.abs(check.semitones) === 1 ? '' : 's'}`;
            const oText = `${check.octaves > 0 ? '+' : ''}${check.octaves} octave${Math.abs(check.octaves) === 1 ? '' : 's'}`;
            if (check.octaves !== 0 && check.semitones !== 0) {
              desc = `Notes fit when transposed <strong>${check.transpose > 0 ? '+' : ''}${check.transpose} semitones</strong> (${sText}, ${oText}).`;
            } else if (check.octaves !== 0) {
              desc = `Notes fit when shifted <strong>${oText}</strong> (original key remains identical!).`;
            }
          }
        }
        
        if (check.octaveShiftsRequired && check.transpose !== 0) {
          desc += ` <span style="opacity: 0.85;">(Note: Some notes are also folded by octaves to fit.)</span>`;
        }
        
        details.innerHTML = `${desc} Visual guides will adapt automatically!`;
      }
    } else {
      indicator.classList.add('unplayable');
      indicator.textContent = 'Incompatible';
      const notationType = this.drum.notationType;
      let displayNotesHTML = '';
      if (notationType === 'numbered' && check.missingMidis) {
        displayNotesHTML = check.missingMidis.map(m => getNumberedNoteHTML(m)).join(', ');
      } else {
        const displayNotes = check.missingMidis
          ? check.missingMidis.map(m => getNoteLabel(m, notationType))
          : check.missingNotes;
        displayNotesHTML = displayNotes.join(', ');
      }
      details.innerHTML = `<span style="color: var(--color-accent-pink);">Incompatible with scale.</span> Missing notes: <strong>${displayNotesHTML}</strong>. Try changing your drum scale or modifying the notation!`;
    }
  }

  // Handles click/taps on the dynamic SVG tongues
  handleDrumStrike(midi) {
    // Play high-fidelity synthesized preview sound
    if (this.synth) {
      this.synth.playNote(midi);
    }
  }

  // Handles song ending automatically
  handleSongFinished() {
    this.setPlayPauseState(false);
    
    // Play visual flash on center hub
    const centerMode = document.querySelector('.status-mode');
    const centerInfo = document.querySelector('.status-info');
    
    if (centerMode && centerInfo) {
      centerMode.textContent = 'Tutor';
      centerMode.style.color = 'var(--color-accent-green)';
      centerInfo.textContent = 'Song Finished!';
      
      setTimeout(() => {
        centerMode.textContent = 'Tutor';
        centerMode.style.color = 'var(--color-muted)';
        centerInfo.textContent = this.currentSong ? this.currentSong.title : 'Ready';
      }, 2500);
    }
  }

  // Callback when editor successfully compiles a custom ABC string
  handleCustomSongCompiled(compiledSong) {
    // Close the slider drawer
    const editorSidebar = document.getElementById('song-editor-sidebar');
    editorSidebar.classList.remove('open');

    // Reload the lists to include new custom song
    this.loadSongBrowser();

    // Select the compiled song immediately
    this.selectSong(compiledSong);

    // Prompt user visual success toast on center hub
    const centerMode = document.querySelector('.status-mode');
    const centerInfo = document.querySelector('.status-info');
    if (centerMode && centerInfo) {
      centerMode.textContent = 'Composer';
      centerMode.style.color = 'var(--color-accent)';
      centerInfo.textContent = 'Compiled & Loaded!';
      setTimeout(() => {
        centerMode.textContent = 'Tutor';
        centerMode.style.color = 'var(--color-muted)';
        centerInfo.textContent = compiledSong.title;
      }, 2500);
    }
  }

  // Visual helper: swap play/pause SVGs
  setPlayPauseState(isPlaying) {
    const playBtn = document.getElementById('play-btn');
    const iconPlay = playBtn.querySelector('.icon-play');
    const iconPause = playBtn.querySelector('.icon-pause');
    const centerMode = document.querySelector('.status-mode');

    if (isPlaying) {
      iconPlay.classList.add('hidden');
      iconPause.classList.remove('hidden');
      if (centerMode) {
        centerMode.textContent = 'Playing';
        centerMode.style.color = 'var(--color-accent)';
      }
    } else {
      iconPlay.classList.remove('hidden');
      iconPause.classList.add('hidden');
      if (centerMode) {
        centerMode.textContent = 'Paused';
        centerMode.style.color = 'var(--color-muted)';
      }
    }
  }
}

// Instantiate on load
window.addEventListener('DOMContentLoaded', () => {
  window.app = new App();
});
