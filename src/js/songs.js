/**
 * AeroDrum - Song Library, ABC Parser, and Playability Checker
 */

import { midiToNoteName } from './drum.js';

// Preloaded song database written in ABC-like notation
export const BUILTIN_SONGS = [
  {
    id: 'twinkle-twinkle',
    title: 'Twinkle Twinkle Little Star',
    tempo: 90,
    abc: 'C C G G | A A G2 | F F E E | D D C2 | G G F F | E E D2 | G G F F | E E D2 | C C G G | A A G2 | F F E E | D D C2',
    scale: 'c-major-diatonic'
  },
  {
    id: 'c-major-run',
    title: 'C-Major Scale Run',
    tempo: 100,
    abc: 'C D E F G A B c | c B A G F E D C'
  },
  {
    id: 'chords-test',
    title: 'Chord Test',
    tempo: 90,
    abc: '[A,E] [B,F] [CG] [DA] [EB] [Fc] [Gd] [ae]'
  }
];

// Helper: Pre-process ABC string to expand repeat markers (|: :| and [1, [2 endings)
export function expandRepeats(abcText) {
  let text = abcText;
  
  // Replace double repeat symbols ':||:' with ':| |:' for consecutive repeats
  text = text.replace(/:\|\|:/g, ':| |:');
  
  while (text.includes(':|')) {
    const endIdx = text.indexOf(':|');
    const startIdx = text.lastIndexOf('|:', endIdx);
    
    let repeatStart = 0;
    let repeatEnd = endIdx;
    let contentStart = 0;
    
    if (startIdx !== -1) {
      repeatStart = startIdx;
      contentStart = startIdx + 2;
    } else {
      repeatStart = 0;
      contentStart = 0;
    }
    
    const repeatContent = text.substring(contentStart, repeatEnd);
    let expanded = '';
    
    // Check for first and second endings: [1 ... :| [2 ...
    if (repeatContent.includes('[1') && text.substring(endIdx + 2).includes('[2')) {
      const commonPartIdx = repeatContent.indexOf('[1');
      const commonPart = repeatContent.substring(0, commonPartIdx);
      const firstEnding = repeatContent.substring(commonPartIdx + 2);
      
      const postRepeatText = text.substring(endIdx + 2);
      const secondEndingStart = postRepeatText.indexOf('[2');
      const secondEndingEnd = postRepeatText.indexOf('|', secondEndingStart);
      
      let secondEnding = '';
      let nextSectionIdx = endIdx + 2;
      
      if (secondEndingStart !== -1) {
        const endOfSecondEnding = secondEndingEnd !== -1 ? secondEndingEnd : postRepeatText.length;
        secondEnding = postRepeatText.substring(secondEndingStart + 2, endOfSecondEnding);
        nextSectionIdx = endIdx + 2 + endOfSecondEnding;
      }
      
      expanded = (commonPart + firstEnding) + ' ' + (commonPart + secondEnding);
      text = text.substring(0, repeatStart) + ' ' + expanded + ' ' + text.substring(nextSectionIdx);
    } else {
      // Simple repeat: duplicate content
      expanded = repeatContent + ' ' + repeatContent;
      text = text.substring(0, repeatStart) + ' ' + expanded + ' ' + text.substring(endIdx + 2);
    }
  }
  
  return text;
}

// Parser: Converts ABC text notation into an array of timed note events.
// Supports: Chords ([CEG]), Multiple Voices (V:1), Repeats, and Rests.
export function parseAbc(abcText, tempoBpm = 90) {
  // 1. Expand repeat markers first
  const expandedAbc = expandRepeats(abcText);
  
  const allNotes = [];
  const voiceTimes = { 'default': 4.0 }; // Start with 4 empty beats at the beginning
  let activeVoice = 'default';
  
  // Split input into lines
  const lines = expandedAbc.split('\n');
  
  lines.forEach(line => {
    line = line.trim();
    if (line === '') return;
    
    // Check for voice marker e.g. V:1 or V:melody
    if (line.startsWith('V:')) {
      activeVoice = line.substring(2).trim();
      if (voiceTimes[activeVoice] === undefined) {
        voiceTimes[activeVoice] = 4.0; // Start with 4 empty beats
      }
      return;
    }
    
    // Ignore common headers like T:, M:, L:, K:, Q:
    if (/^[TMLKQ]:/.test(line)) {
      return;
    }
    
    // Remove inline measure bars '|'
    const cleanLine = line.replace(/\|/g, ' ');
    
    // Token regex to match either a chord or a single note/rest
    // Group 1: Chords e.g. [CEG]2
    // Group 4: Single notes e.g. ^C,1/2
    const tokenRegex = /(\[([^\]]+)\]([0-9./]*))|(([\^_=]?)([A-Ga-gzZ])([,']*)([0-9./]*))/g;
    
    let match;
    while ((match = tokenRegex.exec(cleanLine)) !== null) {
      if (match[0].trim() === '') continue;
      
      if (match[1]) {
        // --- CHORD PARSING ---
        const chordNotesStr = match[2];
        const chordDurationMod = match[3];
        
        let chordMultiplier = 1.0;
        if (chordDurationMod) {
          if (chordDurationMod.includes('/')) {
            const parts = chordDurationMod.split('/');
            const num = parts[0] === '' ? 1 : parseFloat(parts[0]);
            const den = parts[1] === '' ? 2 : parseFloat(parts[1]);
            chordMultiplier = num / den;
          } else {
            chordMultiplier = parseFloat(chordDurationMod);
          }
        }
        if (isNaN(chordMultiplier) || chordMultiplier <= 0) {
          chordMultiplier = 1.0;
        }
        
        // Parse individual notes inside chord
        const noteRegex = /([\^_=]?)([A-Ga-gzZ])([,']*)([0-9./]*)/g;
        let noteMatch;
        let maxNoteDuration = 0;
        
        while ((noteMatch = noteRegex.exec(chordNotesStr)) !== null) {
          if (noteMatch[0].trim() === '') continue;
          
          const accidental = noteMatch[1];
          const letter = noteMatch[2];
          const octaveMod = noteMatch[3];
          const durationMod = noteMatch[4];
          
          let isRest = false;
          let baseMidi = 60;
          if (letter.toLowerCase() === 'z') {
            isRest = true;
          } else {
            const uppercaseMap = { 'C': 60, 'D': 62, 'E': 64, 'F': 65, 'G': 67, 'A': 69, 'B': 71 };
            const lowercaseMap = { 'c': 72, 'd': 74, 'e': 76, 'f': 77, 'g': 79, 'a': 81, 'b': 83 };
            if (uppercaseMap[letter] !== undefined) baseMidi = uppercaseMap[letter];
            else if (lowercaseMap[letter] !== undefined) baseMidi = lowercaseMap[letter];
          }
          
          if (!isRest && octaveMod) {
            for (let i = 0; i < octaveMod.length; i++) {
              if (octaveMod[i] === ',') baseMidi -= 12;
              if (octaveMod[i] === "'") baseMidi += 12;
            }
          }
          if (!isRest && accidental) {
            if (accidental === '^') baseMidi += 1;
            if (accidental === '_') baseMidi -= 1;
          }
          
          let duration = 1.0;
          if (durationMod) {
            if (durationMod.includes('/')) {
              const parts = durationMod.split('/');
              const num = parts[0] === '' ? 1 : parseFloat(parts[0]);
              const den = parts[1] === '' ? 2 : parseFloat(parts[1]);
              duration = num / den;
            } else {
              duration = parseFloat(durationMod);
            }
          }
          if (isNaN(duration) || duration <= 0) duration = 1.0;
          
          const noteBeats = duration * chordMultiplier;
          const noteDurationSecs = noteBeats * (60.0 / tempoBpm);
          const noteTimeSecs = voiceTimes[activeVoice] * (60.0 / tempoBpm);
          
          allNotes.push({
            time: noteTimeSecs,
            duration: noteDurationSecs,
            midi: isRest ? null : baseMidi,
            noteName: isRest ? 'Rest' : midiToNoteName(baseMidi),
            beats: noteBeats
          });
          
          if (noteBeats > maxNoteDuration) {
            maxNoteDuration = noteBeats;
          }
        }
        
        voiceTimes[activeVoice] += maxNoteDuration;
        
      } else if (match[4]) {
        // --- SINGLE NOTE PARSING ---
        const accidental = match[5];
        const letter = match[6];
        const octaveMod = match[7];
        const durationMod = match[8];
        
        let isRest = false;
        let baseMidi = 60;
        if (letter.toLowerCase() === 'z') {
          isRest = true;
        } else {
          const uppercaseMap = { 'C': 60, 'D': 62, 'E': 64, 'F': 65, 'G': 67, 'A': 69, 'B': 71 };
          const lowercaseMap = { 'c': 72, 'd': 74, 'e': 76, 'f': 77, 'g': 79, 'a': 81, 'b': 83 };
          if (uppercaseMap[letter] !== undefined) baseMidi = uppercaseMap[letter];
          else if (lowercaseMap[letter] !== undefined) baseMidi = lowercaseMap[letter];
        }
        
        if (!isRest && octaveMod) {
          for (let i = 0; i < octaveMod.length; i++) {
            if (octaveMod[i] === ',') baseMidi -= 12;
            if (octaveMod[i] === "'") baseMidi += 12;
          }
        }
        if (!isRest && accidental) {
          if (accidental === '^') baseMidi += 1;
          if (accidental === '_') baseMidi -= 1;
        }
        
        let duration = 1.0;
        if (durationMod) {
          if (durationMod.includes('/')) {
            const parts = durationMod.split('/');
            const num = parts[0] === '' ? 1 : parseFloat(parts[0]);
            const den = parts[1] === '' ? 2 : parseFloat(parts[1]);
            duration = num / den;
          } else {
            duration = parseFloat(durationMod);
          }
        }
        if (isNaN(duration) || duration <= 0) duration = 1.0;
        
        const noteDurationSecs = duration * (60.0 / tempoBpm);
        const noteTimeSecs = voiceTimes[activeVoice] * (60.0 / tempoBpm);
        
        allNotes.push({
          time: noteTimeSecs,
          duration: noteDurationSecs,
          midi: isRest ? null : baseMidi,
          noteName: isRest ? 'Rest' : midiToNoteName(baseMidi),
          beats: duration
        });
        
        voiceTimes[activeVoice] += duration;
      }
    }
  });
  
  // Find maximum length of all parallel tracks
  let maxBeats = 0;
  Object.values(voiceTimes).forEach(t => {
    if (t > maxBeats) maxBeats = t;
  });
  
  // Sort notes chronologically to feed into game timeline
  allNotes.sort((a, b) => a.time - b.time);
  
  // Identify notes played simultaneously (chords or parallel voices)
  const timeCounts = {};
  allNotes.forEach(note => {
    if (note.midi !== null) {
      const tKey = note.time.toFixed(4);
      timeCounts[tKey] = (timeCounts[tKey] || 0) + 1;
    }
  });
  
  allNotes.forEach(note => {
    if (note.midi !== null) {
      const tKey = note.time.toFixed(4);
      note.isChord = timeCounts[tKey] > 1;
    } else {
      note.isChord = false;
    }
  });
  
  // Add 4 empty beats at the end
  const totalBeats = maxBeats + 4.0;

  return {
    notes: allNotes,
    totalBeats: totalBeats,
    durationSeconds: totalBeats * (60.0 / tempoBpm)
  };
}

// Helper: find closest matching drum note (differing by a multiple of 12)
export function getMatchingDrumNote(midi, transpose, drumMidis) {
  if (midi === null) return null;
  const target = midi + transpose;
  const candidates = drumMidis.filter(d => (d - target) % 12 === 0);
  if (candidates.length === 0) return null;
  
  // Sort candidates to find the one closest in pitch to target
  candidates.sort((a, b) => Math.abs(a - target) - Math.abs(b - target));
  return candidates[0];
}

// Playability Checker: Checks if all song notes exist on a given drum configuration, 
// and identifies if transposition can make it playable, including octave shifts.
export function checkPlayability(drumMidis, songNotes) {
  // Extract active unique MIDI notes from the song (ignore rests)
  const activeSongMidis = [...new Set(
    songNotes
      .filter(n => n.midi !== null)
      .map(n => n.midi)
  )];
  
  if (activeSongMidis.length === 0) {
    return {
      playable: true,
      direct: true,
      transpose: 0,
      semitones: 0,
      octaves: 0,
      octaveShiftsRequired: false,
      missingNotes: []
    };
  }

  // 1. Test Direct Playability (transpose = 0, no octave shifts)
  const missingDirect = activeSongMidis.filter(m => !drumMidis.includes(m));
  if (missingDirect.length === 0) {
    return {
      playable: true,
      direct: true,
      transpose: 0,
      semitones: 0,
      octaves: 0,
      octaveShiftsRequired: false,
      missingNotes: []
    };
  }

  // 2. Search for transpositions T in range [-36, 36] (three octaves up or down)
  const solutions = [];
  
  for (let T = -36; T <= 36; T++) {
    const missingForT = activeSongMidis.filter(m => getMatchingDrumNote(m, T, drumMidis) === null);
    if (missingForT.length === 0) {
      // Decompose T into semitones k in [-5, 6] and octaves o
      let k = T % 12;
      if (k > 6) k -= 12;
      if (k <= -6) k += 12;
      const o = Math.round((T - k) / 12);
      
      // Check if this solution requires individual note octave shifts
      const octaveShiftsRequired = activeSongMidis.some(m => !drumMidis.includes(m + T));
      
      solutions.push({
        transpose: T,
        semitones: k,
        octaves: o,
        absK: Math.abs(k),
        absO: Math.abs(o),
        absT: Math.abs(T),
        octaveShiftsRequired: octaveShiftsRequired
      });
    }
  }
  
  if (solutions.length > 0) {
    // Sort solutions prioritizing:
    // 1. Clean matching (no individual note octave folding required) - try to shift the whole song in range
    // 2. Smaller absolute semitone shift (absK) - key preservation
    // 3. Smaller absolute octave shift of transposition (absO)
    // 4. Smaller absolute total shift (absT)
    solutions.sort((a, b) => {
      if (a.octaveShiftsRequired !== b.octaveShiftsRequired) {
        return a.octaveShiftsRequired ? 1 : -1;
      }
      if (a.absK !== b.absK) return a.absK - b.absK;
      if (a.absO !== b.absO) return a.absO - b.absO;
      return a.absT - b.absT;
    });

    const best = solutions[0];
    return {
      playable: true,
      direct: best.transpose === 0 && !best.octaveShiftsRequired,
      transpose: best.transpose,
      semitones: best.semitones,
      octaves: best.octaves,
      octaveShiftsRequired: best.octaveShiftsRequired,
      missingNotes: []
    };
  }

  // 3. Unplayable: Return list of missing notes (pitch classes)
  const missingNoteMidis = activeSongMidis.filter(m => !drumMidis.some(d => (d - m) % 12 === 0));
  const displayMidis = missingNoteMidis.length > 0 ? missingNoteMidis : missingDirect;
  const missingNoteNames = displayMidis.map(m => midiToNoteName(m));
  return {
    playable: false,
    direct: false,
    transpose: 0,
    semitones: 0,
    octaves: 0,
    octaveShiftsRequired: false,
    missingNotes: missingNoteNames,
    missingMidis: displayMidis
  };
}

// Custom Song management in localStorage
const CUSTOM_SONGS_KEY = 'aerodrum_custom_songs';

export function getCustomSongs() {
  try {
    const raw = localStorage.getItem(CUSTOM_SONGS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Error reading custom songs:', e);
    return [];
  }
}

export function saveCustomSong(title, tempo, abc, id = null) {
  const songs = getCustomSongs();
  
  if (id && id.startsWith('custom-')) {
    const existingIdx = songs.findIndex(s => s.id === id);
    if (existingIdx !== -1) {
      songs[existingIdx].title = title || 'Custom Song';
      songs[existingIdx].tempo = parseInt(tempo) || 90;
      songs[existingIdx].abc = abc;
      localStorage.setItem(CUSTOM_SONGS_KEY, JSON.stringify(songs));
      return songs[existingIdx];
    }
  }
  
  const newSong = {
    id: 'custom-' + Date.now(),
    title: title || 'Custom Song',
    tempo: parseInt(tempo) || 90,
    abc: abc,
    custom: true
  };
  
  songs.push(newSong);
  localStorage.setItem(CUSTOM_SONGS_KEY, JSON.stringify(songs));
  return newSong;
}

export function deleteCustomSong(id) {
  let songs = getCustomSongs();
  songs = songs.filter(s => s.id !== id);
  localStorage.setItem(CUSTOM_SONGS_KEY, JSON.stringify(songs));
}
