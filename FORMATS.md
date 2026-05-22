# AeroDrum Specification Sheet: Layouts & Notation Formats

Welcome to the technical specification guide for the **AeroDrum** Steel Tongue Drum tutor engine. This document details the underlying drum layout systems, geometry primitives, and the extended ABC-like song notation compiler.

---

## 1. Drum Layout Specification (`drum.js`)

AeroDrum represents physical steel tongue drums using flat JSON configuration layouts. The interactive visual engine uses normalized coordinates where:
- The **rim center** of the drum shell is exactly at coordinates `(0, 0)`.
- The **outer boundary** shell maps to a radius of `1.0`.
- Geometry layers are dynamically calculated and generated into SVG path nodes and Canvas timing highway grids.

### Preset Geometry Primitives

Drum presets are defined inside `DRUM_PRESETS` in `src/js/drum.js` as an array of primitives. Two primitive types are supported:

#### A. Single Center Tongue Primitive (`type: 'single'`)
Used for center bass tongues (Osu-style timing rings centered on the note).
```json
{
  "type": "single",
  "center": [0.0, 0.0],
  "radius": 0.25,
  "midi": 52
}
```
- `center`: Normalized `[x, y]` coordinates.
- `radius`: Circular hit radius of the tongue label.
- `midi`: MIDI note number (e.g. `52` for E3).

#### B. Concentric Ring Tongue Primitive (`type: 'ring'`)
Used to distribute tongues in concentric circular rings (Maimai-style timing highways traveling from a starting offset out to the tongue).
```json
{
  "type": "ring",
  "ringCenter": [0.0, 0.0],
  "ringRadius": 0.7,
  "startAngle": -64.28,
  "tongueRadius": 0.15,
  "count": 7,
  "notes": [64, 60, 69, 53, 55, 71, 62],
  "noteStartRadius": 0.2
}
```
- `ringCenter`: Normalized center of the concentric layout circle.
- `ringRadius`: Normalized radius of the circle on which tongues reside.
- `startAngle`: Angle (in degrees, standard trigonometry where `0` is right/east) of the first tongue.
- `tongueRadius`: Hit circle radius of each generated tongue.
- `count`: Total number of tongues distributed evenly along the ring circumference.
- `notes`: Array of MIDI numbers mapped to each tongue sequentially clockwise.
- `noteStartRadius` (NEW): **Timing emerge threshold**. This float specifies the radial distance from the ring center at which incoming timing notes start appearing on the visual highway. This prevents notes from overlapping in the dead center of the drum.

---

## 2. ABC Song Notation Specification (`songs.js`)

AeroDrum compiles song sheets written in an extended subset of standard ABC musical notation. It handles single voice melodies, polyphonic chords, parallel multitrack voices, and complex section repeats.

### A. Pitches & Octaves

Pitches are written as letter names relative to **Middle C (C4, MIDI 60)**:

| Notation Symbol | Musical Pitch | MIDI Number | Octave |
| :--- | :--- | :--- | :--- |
| `C,` to `B,` | Low Octave | 48 - 59 | Octave 3 |
| `C` to `B` | Middle Octave | 60 - 71 | Octave 4 |
| `c` to `b` | High Octave | 72 - 83 | Octave 5 |
| `c'` to `b'` | Double High | 84 - 95 | Octave 6 |

#### Accidentals
- `^` Sharps: Placed *before* the letter. Example: `^F` (F#4, MIDI 66).
- `_` Flats: Placed *before* the letter. Example: `_B` (Bb4, MIDI 70).
- `=` Naturals: Forces a natural pitch override. Example: `=C`.

### B. Timing & Durations

A standard letter represent **1 unit beat**. Note duration modifiers follow the note letter:

- **Whole Numbers**: Multiplies duration. `C2` = 2 beats, `C4` = 4 beats.
- **Fractions**: Divides duration. `C/2` or `C1/2` = 0.5 beats, `C/4` = 0.25 beats.
- **Dotted Beats**: Fractional multiplier combinations. `C3/2` = 1.5 beats.
- **Rests**: Represented by `z` or `Z`. Example: `z2` (2-beat rest).

### D. Padding & Cushion Timing

The parser automatically pads song timelines to ensure players have ample preparation time:
- **Start Buffer**: Automatically pads **4 empty beats** at the beginning of the song. Note timing events are shifted chronologically so that active playing begins at beat `4.0`.
- **End Buffer**: Automatically pads **4 empty beats** at the end of the song (extending the track duration to `maxBeats + 4.0` beats). This allows visual hit particles and resonance rings to fade out smoothly before playback stops and triggers completion callbacks.

---

### C. Advanced Features

AeroDrum’s compiler natively supports premium orchestral features:

#### 1. Polyphonic Chords (`[...]`)
Wrap simultaneous notes inside square brackets. All notes inside the bracket strike at the exact same beat. Modifiers placed immediately after the bracket multiply the entire chord's duration:
- `[CEG]` strikes C4, E4, and G4 together for **1 beat**.
- `[C,E,G,]2` strikes C3, E3, and G3 together for **2 beats**.
- `[^C/2f/2a/2]` strikes C#4, F5, and A5 together for **0.5 beats**.

*Note: The visual timing engine highlights chord notes in a glowing Neon Yellow color to alert the player to play multiple tongues together.*

#### 2. Parallel Multitrack Voices (`V:`)
Separate tracks/voices using `V:` lines. The compiler automatically initializes independent playheads for each voice, parsing parallel tracks and resolving them into chronologically synchronized timing sheets:
```abc
V:1
C C G G | A A G2
V:2
E,2 E,2 | F,2 E,2
```

#### 3. Section Repeats & Alternating Endings (`|: :| [1 [2`)
Automates duplication of repetitive sections without cluttering the notation file:
- **Simple Repeats**: Encapsulated by `|:` and `:|`. Duplicates the inner melody once.
  ```abc
  |: C D E C :|   ==> compiles to ==>   C D E C C D E C
  ```
- **Alternating Endings**: Repeats the shared prefix but plays the bar marked `[1` on the first run, and the bar marked `[2` on the second run.
  ```abc
  |: C D E C [1 F G :| [2 A B    ==> compiles to ==>   C D E C F G C D E C A B
  ```

---

## 3. Playability Transposition Engine

When a song is selected, the engine executes an advanced playability analysis to map the song's notes onto the available drum configuration, automatically adapting the notation to the instrument's pitch range:

1. **Direct Match (Transpose 0)**: If all active notes in the song exist on the drum in their original octave, the song is flagged as playable immediately in its native key.
2. **Extended Transposition & Octave Folding**: If notes are missing, the engine scans a wide transposition range $T \in [-36, 36]$ (three full octaves) and compares pitch profiles:
   - **Transposition Candidates**: Each shift $T$ is decomposed into a key signature change (semitone transposition $k \in [-5, 6]$) and a standard octave shift $o$.
   - **Pitch Class Mapping**: If a drum tongue matching the pitch class of $(midi + T)$ exists (even if it resides in a different octave on the drum), the engine considers it a candidate. If individual notes are folded across octaves to fit, it is flagged as requiring **Octave Folding**.
   - **Sorting Priority**: The engine prioritizes the best match using the following strict hierarchy:
     1. **Clean Transpositions First**: Shifts that place the *entire* song cleanly within the physical scale of the drum layout without requiring any individual note octave folding.
     2. **Key Preservation**: Shifts requiring the smallest absolute semitone change ($|k|$), keeping the melody as close to its original key as possible.
     3. **Octave Shift Minimization**: Shifts requiring the smallest absolute octave translation ($|o|$).
     4. **Total Shift Minimization**: Shifts with the absolute smallest total transposition $|T|$.
3. **Compatibility Badge & Breakdown**: The interface displays a status badge (`Direct`, `Transposed`, `Octave Folded`, or `Incompatible`) with a helpful breakdown detailing the key shift, octave shifts, and notes affected.
4. **Incompatibility Flag**: If a song remains unplayable under all candidates, the missing note pitch classes are highlighted in red in the sidebar details panel.
