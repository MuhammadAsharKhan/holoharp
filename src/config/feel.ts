/**
 * HoloHarp feel and performance tunables.
 *
 * Gesture distances use canvas short-side units (short side = 1).
 * Gesture speeds use canvas short sides per second.
 * Values are exported as live bindings so the ?debug=1 panel can edit them.
 */

// ---- Pluck gesture thresholds ----

/** Landmark IDs: fingertips that can pluck by default (8 = index tip). */
export let PLUCK_ACTIVE_FINGERS: number[] = [8]

/** Short sides: distance beyond which a disarmed finger re-arms for a string. */
export let PLUCK_REARM_DISTANCE = 32 / 720

/** Short sides: previous distance from string that counts as starting far away for a tap. */
export let PLUCK_TAP_FAR_DISTANCE = 30 / 720

/** Short sides: current distance from string that counts as a tap. */
export let PLUCK_TAP_NEAR_DISTANCE = 16 / 720

/** Short sides/s: minimum effective speed assigned to a tap pluck. */
export let PLUCK_TAP_MIN_SPEED = 700 / 720

/** Short sides/s: scale of the soft exponential volume curve (~63% at this speed). */
export let PLUCK_VOLUME_REF_SPEED = 2500 / 720

/** Gain 0..1: minimum audible pluck volume. */
export let PLUCK_VOLUME_MIN = 0.15

/** Filter coefficient: brightness at zero pluck speed. */
export let PLUCK_BRIGHTNESS_BASE = 0.6

/** Short sides/s: scale of the soft exponential brightness curve. */
export let PLUCK_BRIGHTNESS_REF_SPEED = 3500 / 720

/** Filter coefficient: minimum pluck brightness. */
export let PLUCK_BRIGHTNESS_MIN = 0.6

/** Filter coefficient: maximum pluck brightness. */
export let PLUCK_BRIGHTNESS_MAX = 1.5

/** Filter coefficient: extra brightness at string ends (0 at center, +boost at ends). */
export let PLUCK_EDGE_BRIGHTNESS_BOOST = 0.35

/** Seconds: minimum dt used when computing pluck speed and crossing time. */
export let PLUCK_DT_MIN_SECONDS = 0.008

/** Seconds: maximum dt used when computing pluck speed and crossing time. */
export let PLUCK_DT_MAX_SECONDS = 0.05

/** Pixels of wobble amplitude per short-side/s of pluck speed. */
export let PLUCK_WOBBLE_AMPLITUDE_GAIN = 720 / 300

/** Pixels: radius of the ring drawn around each fingertip that can pluck. */
export let PLUCK_MARKER_RADIUS_PX = 9

// ---- Gesture state machine ----

/** ms: continuous hand absence before a stretching string freezes. */
export let HAND_DISAPPEAR_MS = 400

/** ms: a pinch release must persist this long before the stretched string is saved. */
export let STRETCH_PINCH_RELEASE_MS = 150

/** Ratio: while stretching, a hand still counts as gripping below this pinch ratio (looser pinch at arm's length). */
export let STRETCH_PINCH_RELAXED_OFF_RATIO = 0.5

/** ms: grace period after a freeze before a new pinch can start a string. */
export let REPINCH_GRACE_MS = 400

/** Short sides: strings shorter than this (15% of the screen short side) are rejected and shown as too short while stretching. */
export let STRING_LENGTH_MIN_SHORT_SIDES = 0.15

/** Short sides: string length that maps to the lowest note (shorter valid strings map higher). */
export let STRING_LENGTH_MAX_SHORT_SIDES = 0.85

/** Note steps: extra travel past a note boundary before the stretch preview changes note. */
export let STRETCH_PREVIEW_HYSTERESIS = 0.15

/** ms: endpoint history sampled before pinch release to avoid the parting-hands jump. */
export let STRETCH_RELEASE_HISTORY_MS = 100

/** ms: maximum age kept in the stretch endpoint history. */
export let STRETCH_HISTORY_MAX_AGE_MS = 300

/** Strings: FIFO capacity of the string store. */
export let STRING_MAX_COUNT = 12

/** CSS px: pinch distance to a string end or body that grabs it for adjusting. */
export let STRING_GRAB_RADIUS_CSS_PX = 32

/** ms: how long the "String removed" notice with Undo stays visible. */
export let STRING_REMOVED_NOTICE_MS = 1500

/** CSS px: font size of the small italic string-count label (top-left). */
export let STRING_COUNT_FONT_CSS_PX = 12

/** ms: how long the string-count label stays fully visible after a change. */
export let STRING_COUNT_LABEL_MS = 1600

/** ms: fade-out time of the string-count label after the visible window. */
export let STRING_COUNT_LABEL_FADE_MS = 350

/** ms: how long the Undo / Reset harp offer stays visible after Clear all. */
export let CLEAR_UNDO_OFFER_MS = 5000

/** ms: how long the transient "string limit" notice stays visible. */
export let STRING_LIMIT_NOTICE_MS = 2500

// ---- String, hand, and camera visuals (CSS px unless noted) ----

/** CSS px: width of a fixed string line. */
export let STRING_CORE_WIDTH_CSS_PX = 1.5

/** 0..1: opacity of an idle fixed string. */
export let STRING_OPACITY = 0.8

/** CSS px: radius of the 4px white endpoint circles. */
export let STRING_ENDPOINT_RADIUS_CSS_PX = 2

/** ms: pluck bend, flash and vibration settle time (~700 ms decay). */
export let STRING_PLUCK_FADE_MS = 700

/** CSS px: minimum sideways bend at the contact point for a gentle pluck. */
export let STRING_PLUCK_BEND_MIN_CSS_PX = 4

/** CSS px: maximum sideways bend at the contact point for a hard pluck. */
export let STRING_PLUCK_BEND_MAX_CSS_PX = 14

/** ms: window where the string follows the plucking finger a few pixels. */
export let STRING_PLUCK_FOLLOW_MS = 140

/** CSS px: cap on how far the string follows the finger after a pluck. */
export let STRING_PLUCK_FOLLOW_MAX_CSS_PX = 6

/** ms: lifetime of the white flash at the pluck contact point. */
export let STRING_PLUCK_FLASH_MS = 300

/** CSS px: base radius of the pluck contact flash. */
export let STRING_PLUCK_FLASH_RADIUS_CSS_PX = 9

/** Hz: vibration frequency of a plucked string. */
export let STRING_PLUCK_WOBBLE_HZ = 14

/** Count: tiny sparks spawned per pluck on the highest quality tier. */
export let PLUCK_SPARK_COUNT = 6

/** Count: sparks per pluck on the medium quality tier. */
export let PLUCK_SPARK_COUNT_MEDIUM = 3

/** ms: spark lifetime; all sparks fade within this window. */
export let PLUCK_SPARK_LIFE_MS = 300

/** CSS px: spark dot size. */
export let PLUCK_SPARK_SIZE_CSS_PX = 2

/** CSS px/s: spark launch speed range. */
export let PLUCK_SPARK_SPEED_MIN_CSS_PX_S = 60
export let PLUCK_SPARK_SPEED_MAX_CSS_PX_S = 220

/** CSS px: width of the soft glow stroke under each string. */
export let STRING_GLOW_WIDTH_CSS_PX = 5

/** 0..1: opacity of the soft glow stroke under each string. */
export let STRING_GLOW_OPACITY = 0.35

/** CSS px: radius of the glowing dot at each string end (5 px dot). */
export let STRING_ENDPOINT_DOT_RADIUS_CSS_PX = 2.5

/** CSS px: radius of the soft halo around each endpoint dot. */
export let STRING_ENDPOINT_DOT_GLOW_CSS_PX = 5

/** CSS px: vertical gap between a string end and its note name above it. */
export let NOTE_LABEL_RISE_CSS_PX = 12

/** CSS px: diameter of the soft ring around each pinch point while stretching. */
export let STRETCH_PINCH_RING_DIAMETER_PX = 14

/** CSS px: stroke width of the stretch pinch ring. */
export let STRETCH_PINCH_RING_WIDTH_CSS_PX = 1.5

/** 0..1: opacity of the stretch pinch ring. */
export let STRETCH_PINCH_RING_OPACITY = 0.7

/** CSS px: font size of the live note name above a stretching string. */
export let STRETCH_NOTE_FONT_CSS_PX = 22

/** ms: a grabbed string's pinch may flicker this long before the grab releases. */
export let GRAB_PINCH_RELEASE_MS = 150

/** CSS px: radius of the soft ring around the pinch point while adjusting a string. */
export let GRAB_RING_DIAMETER_PX = 14

/** 0..1: opacity of the grab highlight ring. */
export let GRAB_RING_OPACITY = 0.7

/** CSS px: note name text size under each string and beside a stretched string. */
export let NOTE_LABEL_FONT_CSS_PX = 13

/** CSS px: gap between the string midpoint and the note name below it. */
export let NOTE_LABEL_OFFSET_CSS_PX = 16

/** CSS px: minimum label distance from the canvas edge. */
export let NOTE_LABEL_MARGIN_CSS_PX = 8

/** CSS px: stroke width of the dashed line while stretching a new string. */
export let STRETCH_DASH_WIDTH_CSS_PX = 1.5

/** CSS px: dash length and gap of the stretched string line. */
export let STRETCH_DASH_LENGTH_CSS_PX = 8
export let STRETCH_DASH_GAP_CSS_PX = 8

/** CSS px: gap between the stretch midpoint and its note name. */
export let STRETCH_LABEL_OFFSET_CSS_PX = 14

/** CSS px: radius of each glowing fingertip dot (non-index fingers). */
export let HAND_DOT_RADIUS_CSS_PX = 3

/** CSS px: radius of the solid index fingertip dot (slightly larger). */
export let HAND_INDEX_DOT_RADIUS_CSS_PX = 4

/** ms: fingertip trail lifetime; segments fade and taper over this window. */
export let HAND_TRAIL_FADE_MS = 180

/** Points: hard cap on trail samples kept per fingertip. */
export let HAND_TRAIL_MAX_POINTS = 14

/** CSS px: minimum movement before a new trail point is recorded. */
export let HAND_TRAIL_MIN_STEP_CSS_PX = 1.5

/** 0..1: black overlay over the natural-colour camera. 0.25 keeps a dim room warm. */
export let CAMERA_DIM_ALPHA = 0.25

// ---- String pitch colours (blended low -> mid -> high by frequency) ----

/** Hz: lowest frequency mapped to the low (lavender-violet) string colour. */
export let STRING_COLOR_FLOOR_HZ = 130.8127826502993 // C3

/** Hz: highest frequency mapped to the high (icy cyan) string colour. */
export let STRING_COLOR_CEIL_HZ = 1046.5022612023945 // C6

/** Colour: low-pitch strings (lavender-violet). */
export const STRING_COLOR_LOW = '#C79BFF'

/** Colour: mid-pitch strings (soft blue). */
export const STRING_COLOR_MID = '#9DB8FF'

/** Colour: high-pitch strings (icy cyan). */
export const STRING_COLOR_HIGH = '#7FE7F5'

// ---- Settings sliders ----

/** Ratio: pinch-on value at the low end of the Settings pinch slider. */
export let SETTINGS_PINCH_MIN_ON_RATIO = 0.08

/** Ratio: pinch-on value at the high end of the Settings pinch slider. */
export let SETTINGS_PINCH_MAX_ON_RATIO = 0.4

/** Ratio: pinch-off stays this much above pinch-on. */
export let SETTINGS_PINCH_OFF_GAP = 0.1

/** Multiplier: camera brightness at the low end of the Settings brightness slider. */
export let SETTINGS_BRIGHTNESS_MIN = 0.7

/** Multiplier: camera brightness at the high end of the Settings brightness slider. */
export let SETTINGS_BRIGHTNESS_MAX = 1.3

// ---- Landing page strings ----

/** Landing page: number of thin vertical strings behind the text. */
export let LANDING_STRING_COUNT = 7

/** 0..1: idle opacity of landing strings behind the text. */
export let LANDING_STRING_OPACITY = 0.18

/** ms: landing string vibration/settle time after a pointer crosses it. */
export let LANDING_STRING_PLUCK_MS = 600

/** CSS px: sideways vibration amplitude of a landing string. */
export let LANDING_STRING_VIBRATION_CSS_PX = 2

// ---- Hit testing ----

/** Short sides: fingertip distance from a string that shows the hover glint. */
export let HOVER_RADIUS = 18 / 720

// ---- Ready harp, live hint, and hand status ----

/** Strings: number of ready-tuned strings laid out at start and on Reset to harp. */
export let HARP_STRING_COUNT = 8

/** Short sides: ideal horizontal spacing between neighboring harp strings. */
export let HARP_STRING_SPACING_SHORT_SIDES = 0.11

/** Short sides: minimum left/right clearance for the harp layout. */
export let HARP_SIDE_MARGIN_SHORT_SIDES = 0.06

/** Short sides: minimum top clearance between the top bar and harp strings. */
export let HARP_TOP_MARGIN_SHORT_SIDES = 0.08

/** Short sides: minimum bottom clearance below harp strings. */
export let HARP_BOTTOM_CLEARANCE_SHORT_SIDES = 0.04

/** Short sides: hand bounding-box size at or above this counts as too close. */
export let HAND_TOO_CLOSE_SHORT_SIDES = 0.55

/** Fraction of frame edge: a landmark this close to an edge counts as cut off. */
export let HAND_EDGE_MARGIN_FRACTION = 0.02

// ---- Perf guard (judges frame work time, not frame rate) ----

export type PerfQuality = 'high' | 'medium' | 'low'

export interface PerfQualityProfile {
  /** Particles: hard cap for the shared sparkle/starburst pool. */
  readonly particleCap: number
  /** Multiplier: bloom offscreen resolution relative to display DPR. */
  readonly bloomDprFactor: number
  /** Multiplier: trail length (reserved for future use). */
  readonly trailLength: number
}

export let PERF_QUALITY_PROFILES: Readonly<Record<PerfQuality, PerfQualityProfile>> = {
  high: { particleCap: 600, bloomDprFactor: 1.0, trailLength: 1.0 },
  medium: { particleCap: 300, bloomDprFactor: 0.5, trailLength: 0.6 },
  low: { particleCap: 150, bloomDprFactor: 0.35, trailLength: 0.35 },
}

/** ms of frame work: sustained work above this degrades desktop quality. */
export let PERF_LOW_WORK_MS_DESKTOP = 12

/** ms of frame work: sustained work below this recovers desktop quality. */
export let PERF_HIGH_WORK_MS_DESKTOP = 7

/** ms of frame work: sustained work above this degrades mobile quality. */
export let PERF_LOW_WORK_MS_MOBILE = 18

/** ms of frame work: sustained work below this recovers mobile quality. */
export let PERF_HIGH_WORK_MS_MOBILE = 10

/** ms: desktop time above/below the work thresholds before changing quality. */
export let PERF_HYSTERESIS_MS_DESKTOP = 2000

/** ms: mobile time above/below the work thresholds before changing quality. */
export let PERF_HYSTERESIS_MS_MOBILE = 1500

/** Fraction 0..1: EMA weight applied to each new frame work sample. */
export let PERF_WORK_SMOOTHING = 0.25

// ---- Hand detection throttling ----

/** ms: minimum interval between detection attempts on mobile. */
export let DETECTION_INTERVAL_MOBILE_MS = 33

/** ms: minimum interval between detection attempts on mobile at low quality. */
export let DETECTION_INTERVAL_MOBILE_LOW_MS = 66

/** ms: minimum interval between detection attempts on desktop at low quality. */
export let DETECTION_INTERVAL_DESKTOP_LOW_MS = 33

/** px: longest side of the frame handed to MediaPipe; larger frames are downscaled first. */
export let DETECTION_INPUT_MAX_DIM_PX = 640

// ---- Hand smoothing and pinch stability ----

/** Hz: One Euro minimum cutoff; lower smooths jitter more when the hand is still. */
export let ONE_EURO_MIN_CUTOFF = 1.0

/** Hz per normalized canvas unit/s: One Euro speed coefficient; higher reduces lag when the hand moves fast. */
export let ONE_EURO_BETA = 3.0

/** Hz: One Euro derivative cutoff; lower smooths the speed estimate more. */
export let ONE_EURO_D_CUTOFF = 1.0

/** Ratio: pinch enters when thumb-index gap / palm size is at or below this value. */
export let PINCH_ON_RATIO = 0.30

/** Ratio: pinch exits when the ratio is at or above this larger value. */
export let PINCH_OFF_RATIO = 0.44

/** Ratio: smallest allowed pinch-on threshold. */
export let PINCH_ON_MIN_RATIO = 0.01

/** Ratio: largest allowed pinch-on threshold. */
export let PINCH_ON_MAX_RATIO = 0.93

/** Ratio: largest allowed pinch-off threshold. */
export let PINCH_OFF_MAX_RATIO = 0.99

/** Ratio: minimum gap between pinch-off and pinch-on thresholds. */
export let PINCH_HYSTERESIS_MIN_GAP_RATIO = 0.06

/** ms: a candidate pinch change must persist this long before it is reported. */
export let PINCH_PERSISTENCE_MS = 60

/** ms: a missing hand keeps its ID, landmarks and pinch state for this long. */
export let HAND_LOST_GRACE_MS = 150

// ---- Audio engine ----

/** Voices: maximum simultaneous plucked strings. */
export let AUDIO_POLYPHONY = 16

/** Hz: requested AudioContext sample rate; the actual context rate is used for DSP. */
export let AUDIO_CONTEXT_SAMPLE_RATE = 44100

/** Linear gain: dry voice level into the sum bus. */
export let AUDIO_DRY_GAIN = 0.8

/** Linear gain: final output level after the limiter. */
export let AUDIO_MASTER_GAIN = 0.8

/** Linear gain: reverb send level. */
export let AUDIO_REVERB_SEND = 0.35

/** Linear gain: reverb return level into the sum bus. */
export let AUDIO_REVERB_WET = 0.5

/** Seconds: stereo reverb impulse response length. */
export let AUDIO_REVERB_DURATION_SECONDS = 2.6

/** Seconds: reverb noise tail time constant (exponential decay). */
export let AUDIO_REVERB_DECAY_TAU_SECONDS = 0.55

/** Peak 0..1: impulse response peak after normalization. */
export let AUDIO_REVERB_IR_PEAK = 0.5

/** Seed: fixed stereo reverb noise sequence for a repeatable impulse response. */
export let AUDIO_REVERB_SEED = 12345

/** Reverb early reflections: delay in seconds, linear gain, stereo pan -1..1. */
export let AUDIO_REVERB_EARLY_TAPS: ReadonlyArray<{
  delaySeconds: number
  gain: number
  pan: number
}> = [
  { delaySeconds: 0.005, gain: 0.6, pan: -0.6 },
  { delaySeconds: 0.012, gain: 0.4, pan: 0.5 },
  { delaySeconds: 0.021, gain: 0.25, pan: -0.25 },
  { delaySeconds: 0.033, gain: 0.15, pan: 0.8 },
]

/** dB: limiter threshold; peaks above this are gently reduced. */
export let AUDIO_LIMITER_THRESHOLD_DB = -4

/** dB: limiter knee width around the threshold. */
export let AUDIO_LIMITER_KNEE_DB = 4

/** Ratio: limiter compression ratio above threshold (firmer peak control). */
export let AUDIO_LIMITER_RATIO = 12

/** Seconds: limiter attack time. */
export let AUDIO_LIMITER_ATTACK_SECONDS = 0.002

/** Seconds: limiter release time. */
export let AUDIO_LIMITER_RELEASE_SECONDS = 0.12

// ---- Karplus-Strong voice ----

/** Hz: frequency anchor for the long T60 decay (C3). */
export let AUDIO_T60_C3_HZ = 130.8127826502993

/** Seconds: T60 decay time at C3. */
export let AUDIO_T60_C3_SECONDS = 3.5

/** Hz: frequency anchor for the short T60 decay (C6). */
export let AUDIO_T60_C6_HZ = 1046.5022612023945

/** Seconds: T60 decay time at C6. */
export let AUDIO_T60_C6_SECONDS = 1.2

/** Seconds: minimum T60 clamp for notes above C6. */
export let AUDIO_T60_MIN_SECONDS = 1.0

/** Seconds: maximum T60 clamp for notes below C3. */
export let AUDIO_T60_MAX_SECONDS = 4.5

/** Loop filter coefficient s in [0, 0.5]: soft pluck damping. */
export let AUDIO_FILTER_S_SOFT = 0.5

/** Loop filter coefficient s in [0, 0.5]: hard pluck damping. */
export let AUDIO_FILTER_S_HARD = 0.1

/** Loop gain cap: keeps every note's feedback strictly below 1. */
export let AUDIO_LOOP_GAIN_MAX = 0.9995

/** Hz: excitation low-pass cutoff for the softest pluck. */
export let AUDIO_EXCITATION_CUTOFF_SOFT_HZ = 650

/** Hz: excitation low-pass cutoff for the hardest pluck. */
export let AUDIO_EXCITATION_CUTOFF_HARD_HZ = 9000

/** RMS 0..1: excitation level before velocity scaling. */
export let AUDIO_EXCITATION_RMS = 0.2

/** Fraction of period: pluck-position comb for the softest pluck (0.13-0.2). */
export let AUDIO_PLUCK_POSITION_SOFT = 0.2

/** Fraction of period: pluck-position comb for the hardest pluck (0.13-0.2). */
export let AUDIO_PLUCK_POSITION_HARD = 0.13

/** Seconds: linear attack ramp at note onset to prevent a click. */
export let AUDIO_ATTACK_SECONDS = 0.005

/** Gain 0..1: soft preview tick loudness while stretching. */
export let AUDIO_PREVIEW_TICK_VOLUME = 0.12

/** Filter coefficient: soft preview tick brightness while stretching. */
export let AUDIO_PREVIEW_TICK_BRIGHTNESS = 0.95

/** Gain 0..1: soft note loudness when a new string is committed. */
export let AUDIO_COMMIT_NOTE_VOLUME = 0.28

/** Filter coefficient: soft note brightness when a new string is committed. */
export let AUDIO_COMMIT_NOTE_BRIGHTNESS = 0.95

/** Seconds: fade used on voice steal, mute, and retrigger to prevent clicks. */
export let AUDIO_VOICE_FADE_SECONDS = 0.01

/** RMS 0..1: level below which a worklet voice is silent and removed. */
export let AUDIO_VOICE_SILENCE_RMS = 0.0001

/** Body resonance peaks: frequency in Hz, Q (lower is broader), peaking gain in dB. */
export let AUDIO_BODY_PEAKS: ReadonlyArray<{
  frequencyHz: number
  q: number
  gainDb: number
}> = [
  { frequencyHz: 180, q: 1.1, gainDb: 2.5 },
  { frequencyHz: 430, q: 1.3, gainDb: 2.0 },
  { frequencyHz: 1100, q: 1.5, gainDb: 1.5 },
]

// ---- Scale range and loudness ----

/** MIDI note: lowest note in every selectable scale (C3). */
export let SCALE_START_MIDI = 48

/** MIDI note: highest note in every selectable scale (C6). */
export let SCALE_END_MIDI = 84

/** RMS 0..1: target full-velocity pluck loudness in the 50-250 ms window. */
export let AUDIO_LOUDNESS_TARGET_RMS = 0.095

/** Gain 0..1: minimum note loudness compensation gain. */
export let AUDIO_LOUDNESS_GAIN_MIN = 0.25

/** Gain ratio: maximum note loudness compensation gain. */
export let AUDIO_LOUDNESS_GAIN_MAX = 4

/** Reference RMS by MIDI note: mono RMS at velocity 1, brightness 1 over 50-250 ms before compensation. */
export let AUDIO_LOUDNESS_REFERENCE_RMS: ReadonlyArray<{
  midi: number
  rms: number
}> = [
  { midi: 48, rms: 0.1317 },
  { midi: 49, rms: 0.1382 },
  { midi: 50, rms: 0.1302 },
  { midi: 51, rms: 0.1334 },
  { midi: 52, rms: 0.1269 },
  { midi: 53, rms: 0.1250 },
  { midi: 54, rms: 0.1267 },
  { midi: 55, rms: 0.1256 },
  { midi: 56, rms: 0.1190 },
  { midi: 57, rms: 0.1239 },
  { midi: 58, rms: 0.1214 },
  { midi: 59, rms: 0.1175 },
  { midi: 60, rms: 0.1118 },
  { midi: 61, rms: 0.1106 },
  { midi: 62, rms: 0.1148 },
  { midi: 63, rms: 0.1060 },
  { midi: 64, rms: 0.0991 },
  { midi: 65, rms: 0.1059 },
  { midi: 66, rms: 0.0982 },
  { midi: 67, rms: 0.0984 },
  { midi: 68, rms: 0.0960 },
  { midi: 69, rms: 0.1000 },
  { midi: 70, rms: 0.0931 },
  { midi: 71, rms: 0.0900 },
  { midi: 72, rms: 0.0838 },
  { midi: 73, rms: 0.0834 },
  { midi: 74, rms: 0.0826 },
  { midi: 75, rms: 0.0744 },
  { midi: 76, rms: 0.0729 },
  { midi: 77, rms: 0.0689 },
  { midi: 78, rms: 0.0644 },
  { midi: 79, rms: 0.0647 },
  { midi: 80, rms: 0.0540 },
  { midi: 81, rms: 0.0540 },
  { midi: 82, rms: 0.0525 },
  { midi: 83, rms: 0.0549 },
  { midi: 84, rms: 0.0457 },
]

// ---- Live debug registry ----

interface FeelAccessor {
  readonly get: () => number
  readonly set: (value: number) => void
}

const FEEL_ACCESSORS: Record<string, FeelAccessor> = {}

function addScalar(
  key: string,
  get: () => number,
  set: (value: number) => void,
): void {
  FEEL_ACCESSORS[key] = { get, set }
}

function addNumberArray(
  prefix: string,
  get: () => ReadonlyArray<number>,
  set: (next: number[]) => void,
): void {
  const length = get().length
  for (let i = 0; i < length; i += 1) {
    addScalar(
      `${prefix}.${i}`,
      () => get()[i] ?? 0,
      (value) => {
        const next = [...get()]
        next[i] = value
        set(next)
      },
    )
  }
}

function addObjectArray<T extends object>(
  prefix: string,
  get: () => ReadonlyArray<T>,
  set: (next: ReadonlyArray<T>) => void,
  fields: ReadonlyArray<keyof T & string>,
): void {
  const length = get().length
  for (let i = 0; i < length; i += 1) {
    for (const field of fields) {
      addScalar(
        `${prefix}.${i}.${field}`,
        () => Number(get()[i]?.[field] ?? 0),
        (value) => {
          const next = get().map((item, index) =>
            index === i ? { ...item, [field]: value } : item,
          )
          set(next)
        },
      )
    }
  }
}

for (const [key, get, set] of [
  ['PLUCK_REARM_DISTANCE', () => PLUCK_REARM_DISTANCE, (v: number) => { PLUCK_REARM_DISTANCE = v }],
  ['PLUCK_TAP_FAR_DISTANCE', () => PLUCK_TAP_FAR_DISTANCE, (v: number) => { PLUCK_TAP_FAR_DISTANCE = v }],
  ['PLUCK_TAP_NEAR_DISTANCE', () => PLUCK_TAP_NEAR_DISTANCE, (v: number) => { PLUCK_TAP_NEAR_DISTANCE = v }],
  ['PLUCK_TAP_MIN_SPEED', () => PLUCK_TAP_MIN_SPEED, (v: number) => { PLUCK_TAP_MIN_SPEED = v }],
  ['PLUCK_VOLUME_REF_SPEED', () => PLUCK_VOLUME_REF_SPEED, (v: number) => { PLUCK_VOLUME_REF_SPEED = v }],
  ['PLUCK_VOLUME_MIN', () => PLUCK_VOLUME_MIN, (v: number) => { PLUCK_VOLUME_MIN = v }],
  ['PLUCK_BRIGHTNESS_BASE', () => PLUCK_BRIGHTNESS_BASE, (v: number) => { PLUCK_BRIGHTNESS_BASE = v }],
  ['PLUCK_BRIGHTNESS_REF_SPEED', () => PLUCK_BRIGHTNESS_REF_SPEED, (v: number) => { PLUCK_BRIGHTNESS_REF_SPEED = v }],
  ['PLUCK_BRIGHTNESS_MIN', () => PLUCK_BRIGHTNESS_MIN, (v: number) => { PLUCK_BRIGHTNESS_MIN = v }],
  ['PLUCK_BRIGHTNESS_MAX', () => PLUCK_BRIGHTNESS_MAX, (v: number) => { PLUCK_BRIGHTNESS_MAX = v }],
  ['PLUCK_EDGE_BRIGHTNESS_BOOST', () => PLUCK_EDGE_BRIGHTNESS_BOOST, (v: number) => { PLUCK_EDGE_BRIGHTNESS_BOOST = v }],
  ['PLUCK_DT_MIN_SECONDS', () => PLUCK_DT_MIN_SECONDS, (v: number) => { PLUCK_DT_MIN_SECONDS = v }],
  ['PLUCK_DT_MAX_SECONDS', () => PLUCK_DT_MAX_SECONDS, (v: number) => { PLUCK_DT_MAX_SECONDS = v }],
  ['PLUCK_WOBBLE_AMPLITUDE_GAIN', () => PLUCK_WOBBLE_AMPLITUDE_GAIN, (v: number) => { PLUCK_WOBBLE_AMPLITUDE_GAIN = v }],
  ['PLUCK_MARKER_RADIUS_PX', () => PLUCK_MARKER_RADIUS_PX, (v: number) => { PLUCK_MARKER_RADIUS_PX = v }],
  ['HAND_DISAPPEAR_MS', () => HAND_DISAPPEAR_MS, (v: number) => { HAND_DISAPPEAR_MS = v }],
  ['STRETCH_PINCH_RELEASE_MS', () => STRETCH_PINCH_RELEASE_MS, (v: number) => { STRETCH_PINCH_RELEASE_MS = v }],
  ['STRETCH_PINCH_RELAXED_OFF_RATIO', () => STRETCH_PINCH_RELAXED_OFF_RATIO, (v: number) => { STRETCH_PINCH_RELAXED_OFF_RATIO = v }],
  ['REPINCH_GRACE_MS', () => REPINCH_GRACE_MS, (v: number) => { REPINCH_GRACE_MS = v }],
  ['STRING_LENGTH_MIN_SHORT_SIDES', () => STRING_LENGTH_MIN_SHORT_SIDES, (v: number) => { STRING_LENGTH_MIN_SHORT_SIDES = v }],
  ['STRING_LENGTH_MAX_SHORT_SIDES', () => STRING_LENGTH_MAX_SHORT_SIDES, (v: number) => { STRING_LENGTH_MAX_SHORT_SIDES = v }],
  ['STRETCH_PREVIEW_HYSTERESIS', () => STRETCH_PREVIEW_HYSTERESIS, (v: number) => { STRETCH_PREVIEW_HYSTERESIS = v }],
  ['STRETCH_RELEASE_HISTORY_MS', () => STRETCH_RELEASE_HISTORY_MS, (v: number) => { STRETCH_RELEASE_HISTORY_MS = v }],
  ['STRETCH_HISTORY_MAX_AGE_MS', () => STRETCH_HISTORY_MAX_AGE_MS, (v: number) => { STRETCH_HISTORY_MAX_AGE_MS = v }],
  ['STRING_GRAB_RADIUS_CSS_PX', () => STRING_GRAB_RADIUS_CSS_PX, (v: number) => { STRING_GRAB_RADIUS_CSS_PX = v }],
  ['STRING_REMOVED_NOTICE_MS', () => STRING_REMOVED_NOTICE_MS, (v: number) => { STRING_REMOVED_NOTICE_MS = v }],
  ['STRING_COUNT_FONT_CSS_PX', () => STRING_COUNT_FONT_CSS_PX, (v: number) => { STRING_COUNT_FONT_CSS_PX = v }],
  ['STRING_COUNT_LABEL_MS', () => STRING_COUNT_LABEL_MS, (v: number) => { STRING_COUNT_LABEL_MS = v }],
  ['STRING_COUNT_LABEL_FADE_MS', () => STRING_COUNT_LABEL_FADE_MS, (v: number) => { STRING_COUNT_LABEL_FADE_MS = v }],
  ['STRING_MAX_COUNT', () => STRING_MAX_COUNT, (v: number) => { STRING_MAX_COUNT = v }],
  ['CLEAR_UNDO_OFFER_MS', () => CLEAR_UNDO_OFFER_MS, (v: number) => { CLEAR_UNDO_OFFER_MS = v }],
  ['STRING_LIMIT_NOTICE_MS', () => STRING_LIMIT_NOTICE_MS, (v: number) => { STRING_LIMIT_NOTICE_MS = v }],
  ['STRING_CORE_WIDTH_CSS_PX', () => STRING_CORE_WIDTH_CSS_PX, (v: number) => { STRING_CORE_WIDTH_CSS_PX = v }],
  ['STRING_OPACITY', () => STRING_OPACITY, (v: number) => { STRING_OPACITY = v }],
  ['STRING_ENDPOINT_RADIUS_CSS_PX', () => STRING_ENDPOINT_RADIUS_CSS_PX, (v: number) => { STRING_ENDPOINT_RADIUS_CSS_PX = v }],
  ['STRING_GLOW_WIDTH_CSS_PX', () => STRING_GLOW_WIDTH_CSS_PX, (v: number) => { STRING_GLOW_WIDTH_CSS_PX = v }],
  ['STRING_GLOW_OPACITY', () => STRING_GLOW_OPACITY, (v: number) => { STRING_GLOW_OPACITY = v }],
  ['STRING_ENDPOINT_DOT_RADIUS_CSS_PX', () => STRING_ENDPOINT_DOT_RADIUS_CSS_PX, (v: number) => { STRING_ENDPOINT_DOT_RADIUS_CSS_PX = v }],
  ['STRING_ENDPOINT_DOT_GLOW_CSS_PX', () => STRING_ENDPOINT_DOT_GLOW_CSS_PX, (v: number) => { STRING_ENDPOINT_DOT_GLOW_CSS_PX = v }],
  ['NOTE_LABEL_RISE_CSS_PX', () => NOTE_LABEL_RISE_CSS_PX, (v: number) => { NOTE_LABEL_RISE_CSS_PX = v }],
  ['STRETCH_PINCH_RING_DIAMETER_PX', () => STRETCH_PINCH_RING_DIAMETER_PX, (v: number) => { STRETCH_PINCH_RING_DIAMETER_PX = v }],
  ['STRETCH_PINCH_RING_WIDTH_CSS_PX', () => STRETCH_PINCH_RING_WIDTH_CSS_PX, (v: number) => { STRETCH_PINCH_RING_WIDTH_CSS_PX = v }],
  ['STRETCH_PINCH_RING_OPACITY', () => STRETCH_PINCH_RING_OPACITY, (v: number) => { STRETCH_PINCH_RING_OPACITY = v }],
  ['STRETCH_NOTE_FONT_CSS_PX', () => STRETCH_NOTE_FONT_CSS_PX, (v: number) => { STRETCH_NOTE_FONT_CSS_PX = v }],
  ['GRAB_PINCH_RELEASE_MS', () => GRAB_PINCH_RELEASE_MS, (v: number) => { GRAB_PINCH_RELEASE_MS = v }],
  ['GRAB_RING_DIAMETER_PX', () => GRAB_RING_DIAMETER_PX, (v: number) => { GRAB_RING_DIAMETER_PX = v }],
  ['GRAB_RING_OPACITY', () => GRAB_RING_OPACITY, (v: number) => { GRAB_RING_OPACITY = v }],
  ['STRING_PLUCK_FADE_MS', () => STRING_PLUCK_FADE_MS, (v: number) => { STRING_PLUCK_FADE_MS = v }],
  ['STRING_PLUCK_BEND_MIN_CSS_PX', () => STRING_PLUCK_BEND_MIN_CSS_PX, (v: number) => { STRING_PLUCK_BEND_MIN_CSS_PX = v }],
  ['STRING_PLUCK_BEND_MAX_CSS_PX', () => STRING_PLUCK_BEND_MAX_CSS_PX, (v: number) => { STRING_PLUCK_BEND_MAX_CSS_PX = v }],
  ['STRING_PLUCK_FOLLOW_MS', () => STRING_PLUCK_FOLLOW_MS, (v: number) => { STRING_PLUCK_FOLLOW_MS = v }],
  ['STRING_PLUCK_FOLLOW_MAX_CSS_PX', () => STRING_PLUCK_FOLLOW_MAX_CSS_PX, (v: number) => { STRING_PLUCK_FOLLOW_MAX_CSS_PX = v }],
  ['STRING_PLUCK_FLASH_MS', () => STRING_PLUCK_FLASH_MS, (v: number) => { STRING_PLUCK_FLASH_MS = v }],
  ['STRING_PLUCK_FLASH_RADIUS_CSS_PX', () => STRING_PLUCK_FLASH_RADIUS_CSS_PX, (v: number) => { STRING_PLUCK_FLASH_RADIUS_CSS_PX = v }],
  ['STRING_PLUCK_WOBBLE_HZ', () => STRING_PLUCK_WOBBLE_HZ, (v: number) => { STRING_PLUCK_WOBBLE_HZ = v }],
  ['PLUCK_SPARK_COUNT', () => PLUCK_SPARK_COUNT, (v: number) => { PLUCK_SPARK_COUNT = v }],
  ['PLUCK_SPARK_COUNT_MEDIUM', () => PLUCK_SPARK_COUNT_MEDIUM, (v: number) => { PLUCK_SPARK_COUNT_MEDIUM = v }],
  ['PLUCK_SPARK_LIFE_MS', () => PLUCK_SPARK_LIFE_MS, (v: number) => { PLUCK_SPARK_LIFE_MS = v }],
  ['PLUCK_SPARK_SIZE_CSS_PX', () => PLUCK_SPARK_SIZE_CSS_PX, (v: number) => { PLUCK_SPARK_SIZE_CSS_PX = v }],
  ['PLUCK_SPARK_SPEED_MIN_CSS_PX_S', () => PLUCK_SPARK_SPEED_MIN_CSS_PX_S, (v: number) => { PLUCK_SPARK_SPEED_MIN_CSS_PX_S = v }],
  ['PLUCK_SPARK_SPEED_MAX_CSS_PX_S', () => PLUCK_SPARK_SPEED_MAX_CSS_PX_S, (v: number) => { PLUCK_SPARK_SPEED_MAX_CSS_PX_S = v }],
  ['NOTE_LABEL_FONT_CSS_PX', () => NOTE_LABEL_FONT_CSS_PX, (v: number) => { NOTE_LABEL_FONT_CSS_PX = v }],
  ['NOTE_LABEL_OFFSET_CSS_PX', () => NOTE_LABEL_OFFSET_CSS_PX, (v: number) => { NOTE_LABEL_OFFSET_CSS_PX = v }],
  ['NOTE_LABEL_MARGIN_CSS_PX', () => NOTE_LABEL_MARGIN_CSS_PX, (v: number) => { NOTE_LABEL_MARGIN_CSS_PX = v }],
  ['STRETCH_DASH_WIDTH_CSS_PX', () => STRETCH_DASH_WIDTH_CSS_PX, (v: number) => { STRETCH_DASH_WIDTH_CSS_PX = v }],
  ['STRETCH_DASH_LENGTH_CSS_PX', () => STRETCH_DASH_LENGTH_CSS_PX, (v: number) => { STRETCH_DASH_LENGTH_CSS_PX = v }],
  ['STRETCH_DASH_GAP_CSS_PX', () => STRETCH_DASH_GAP_CSS_PX, (v: number) => { STRETCH_DASH_GAP_CSS_PX = v }],
  ['STRETCH_LABEL_OFFSET_CSS_PX', () => STRETCH_LABEL_OFFSET_CSS_PX, (v: number) => { STRETCH_LABEL_OFFSET_CSS_PX = v }],
  ['HAND_DOT_RADIUS_CSS_PX', () => HAND_DOT_RADIUS_CSS_PX, (v: number) => { HAND_DOT_RADIUS_CSS_PX = v }],
  ['HAND_INDEX_DOT_RADIUS_CSS_PX', () => HAND_INDEX_DOT_RADIUS_CSS_PX, (v: number) => { HAND_INDEX_DOT_RADIUS_CSS_PX = v }],
  ['HAND_TRAIL_FADE_MS', () => HAND_TRAIL_FADE_MS, (v: number) => { HAND_TRAIL_FADE_MS = v }],
  ['HAND_TRAIL_MAX_POINTS', () => HAND_TRAIL_MAX_POINTS, (v: number) => { HAND_TRAIL_MAX_POINTS = v }],
  ['HAND_TRAIL_MIN_STEP_CSS_PX', () => HAND_TRAIL_MIN_STEP_CSS_PX, (v: number) => { HAND_TRAIL_MIN_STEP_CSS_PX = v }],
  ['CAMERA_DIM_ALPHA', () => CAMERA_DIM_ALPHA, (v: number) => { CAMERA_DIM_ALPHA = v }],
  ['STRING_COLOR_FLOOR_HZ', () => STRING_COLOR_FLOOR_HZ, (v: number) => { STRING_COLOR_FLOOR_HZ = v }],
  ['STRING_COLOR_CEIL_HZ', () => STRING_COLOR_CEIL_HZ, (v: number) => { STRING_COLOR_CEIL_HZ = v }],
  ['SETTINGS_PINCH_MIN_ON_RATIO', () => SETTINGS_PINCH_MIN_ON_RATIO, (v: number) => { SETTINGS_PINCH_MIN_ON_RATIO = v }],
  ['SETTINGS_PINCH_MAX_ON_RATIO', () => SETTINGS_PINCH_MAX_ON_RATIO, (v: number) => { SETTINGS_PINCH_MAX_ON_RATIO = v }],
  ['SETTINGS_PINCH_OFF_GAP', () => SETTINGS_PINCH_OFF_GAP, (v: number) => { SETTINGS_PINCH_OFF_GAP = v }],
  ['SETTINGS_BRIGHTNESS_MIN', () => SETTINGS_BRIGHTNESS_MIN, (v: number) => { SETTINGS_BRIGHTNESS_MIN = v }],
  ['SETTINGS_BRIGHTNESS_MAX', () => SETTINGS_BRIGHTNESS_MAX, (v: number) => { SETTINGS_BRIGHTNESS_MAX = v }],
  ['LANDING_STRING_COUNT', () => LANDING_STRING_COUNT, (v: number) => { LANDING_STRING_COUNT = v }],
  ['LANDING_STRING_OPACITY', () => LANDING_STRING_OPACITY, (v: number) => { LANDING_STRING_OPACITY = v }],
  ['LANDING_STRING_PLUCK_MS', () => LANDING_STRING_PLUCK_MS, (v: number) => { LANDING_STRING_PLUCK_MS = v }],
  ['LANDING_STRING_VIBRATION_CSS_PX', () => LANDING_STRING_VIBRATION_CSS_PX, (v: number) => { LANDING_STRING_VIBRATION_CSS_PX = v }],
  ['HOVER_RADIUS', () => HOVER_RADIUS, (v: number) => { HOVER_RADIUS = v }],
  ['HARP_STRING_COUNT', () => HARP_STRING_COUNT, (v: number) => { HARP_STRING_COUNT = v }],
  ['HARP_STRING_SPACING_SHORT_SIDES', () => HARP_STRING_SPACING_SHORT_SIDES, (v: number) => { HARP_STRING_SPACING_SHORT_SIDES = v }],
  ['HARP_SIDE_MARGIN_SHORT_SIDES', () => HARP_SIDE_MARGIN_SHORT_SIDES, (v: number) => { HARP_SIDE_MARGIN_SHORT_SIDES = v }],
  ['HARP_TOP_MARGIN_SHORT_SIDES', () => HARP_TOP_MARGIN_SHORT_SIDES, (v: number) => { HARP_TOP_MARGIN_SHORT_SIDES = v }],
  ['HARP_BOTTOM_CLEARANCE_SHORT_SIDES', () => HARP_BOTTOM_CLEARANCE_SHORT_SIDES, (v: number) => { HARP_BOTTOM_CLEARANCE_SHORT_SIDES = v }],
  ['HAND_TOO_CLOSE_SHORT_SIDES', () => HAND_TOO_CLOSE_SHORT_SIDES, (v: number) => { HAND_TOO_CLOSE_SHORT_SIDES = v }],
  ['HAND_EDGE_MARGIN_FRACTION', () => HAND_EDGE_MARGIN_FRACTION, (v: number) => { HAND_EDGE_MARGIN_FRACTION = v }],
  ['PERF_LOW_WORK_MS_DESKTOP', () => PERF_LOW_WORK_MS_DESKTOP, (v: number) => { PERF_LOW_WORK_MS_DESKTOP = v }],
  ['PERF_HIGH_WORK_MS_DESKTOP', () => PERF_HIGH_WORK_MS_DESKTOP, (v: number) => { PERF_HIGH_WORK_MS_DESKTOP = v }],
  ['PERF_LOW_WORK_MS_MOBILE', () => PERF_LOW_WORK_MS_MOBILE, (v: number) => { PERF_LOW_WORK_MS_MOBILE = v }],
  ['PERF_HIGH_WORK_MS_MOBILE', () => PERF_HIGH_WORK_MS_MOBILE, (v: number) => { PERF_HIGH_WORK_MS_MOBILE = v }],
  ['PERF_HYSTERESIS_MS_DESKTOP', () => PERF_HYSTERESIS_MS_DESKTOP, (v: number) => { PERF_HYSTERESIS_MS_DESKTOP = v }],
  ['PERF_HYSTERESIS_MS_MOBILE', () => PERF_HYSTERESIS_MS_MOBILE, (v: number) => { PERF_HYSTERESIS_MS_MOBILE = v }],
  ['PERF_WORK_SMOOTHING', () => PERF_WORK_SMOOTHING, (v: number) => { PERF_WORK_SMOOTHING = v }],
  ['DETECTION_INTERVAL_MOBILE_MS', () => DETECTION_INTERVAL_MOBILE_MS, (v: number) => { DETECTION_INTERVAL_MOBILE_MS = v }],
  ['DETECTION_INTERVAL_MOBILE_LOW_MS', () => DETECTION_INTERVAL_MOBILE_LOW_MS, (v: number) => { DETECTION_INTERVAL_MOBILE_LOW_MS = v }],
  ['DETECTION_INTERVAL_DESKTOP_LOW_MS', () => DETECTION_INTERVAL_DESKTOP_LOW_MS, (v: number) => { DETECTION_INTERVAL_DESKTOP_LOW_MS = v }],
  ['DETECTION_INPUT_MAX_DIM_PX', () => DETECTION_INPUT_MAX_DIM_PX, (v: number) => { DETECTION_INPUT_MAX_DIM_PX = v }],
  ['ONE_EURO_MIN_CUTOFF', () => ONE_EURO_MIN_CUTOFF, (v: number) => { ONE_EURO_MIN_CUTOFF = v }],
  ['ONE_EURO_BETA', () => ONE_EURO_BETA, (v: number) => { ONE_EURO_BETA = v }],
  ['ONE_EURO_D_CUTOFF', () => ONE_EURO_D_CUTOFF, (v: number) => { ONE_EURO_D_CUTOFF = v }],
  ['PINCH_ON_RATIO', () => PINCH_ON_RATIO, (v: number) => { PINCH_ON_RATIO = v }],
  ['PINCH_OFF_RATIO', () => PINCH_OFF_RATIO, (v: number) => { PINCH_OFF_RATIO = v }],
  ['PINCH_ON_MIN_RATIO', () => PINCH_ON_MIN_RATIO, (v: number) => { PINCH_ON_MIN_RATIO = v }],
  ['PINCH_ON_MAX_RATIO', () => PINCH_ON_MAX_RATIO, (v: number) => { PINCH_ON_MAX_RATIO = v }],
  ['PINCH_OFF_MAX_RATIO', () => PINCH_OFF_MAX_RATIO, (v: number) => { PINCH_OFF_MAX_RATIO = v }],
  ['PINCH_HYSTERESIS_MIN_GAP_RATIO', () => PINCH_HYSTERESIS_MIN_GAP_RATIO, (v: number) => { PINCH_HYSTERESIS_MIN_GAP_RATIO = v }],
  ['PINCH_PERSISTENCE_MS', () => PINCH_PERSISTENCE_MS, (v: number) => { PINCH_PERSISTENCE_MS = v }],
  ['HAND_LOST_GRACE_MS', () => HAND_LOST_GRACE_MS, (v: number) => { HAND_LOST_GRACE_MS = v }],
  ['AUDIO_POLYPHONY', () => AUDIO_POLYPHONY, (v: number) => { AUDIO_POLYPHONY = v }],
  ['AUDIO_CONTEXT_SAMPLE_RATE', () => AUDIO_CONTEXT_SAMPLE_RATE, (v: number) => { AUDIO_CONTEXT_SAMPLE_RATE = v }],
  ['AUDIO_DRY_GAIN', () => AUDIO_DRY_GAIN, (v: number) => { AUDIO_DRY_GAIN = v }],
  ['AUDIO_MASTER_GAIN', () => AUDIO_MASTER_GAIN, (v: number) => { AUDIO_MASTER_GAIN = v }],
  ['AUDIO_REVERB_SEND', () => AUDIO_REVERB_SEND, (v: number) => { AUDIO_REVERB_SEND = v }],
  ['AUDIO_REVERB_WET', () => AUDIO_REVERB_WET, (v: number) => { AUDIO_REVERB_WET = v }],
  ['AUDIO_REVERB_DURATION_SECONDS', () => AUDIO_REVERB_DURATION_SECONDS, (v: number) => { AUDIO_REVERB_DURATION_SECONDS = v }],
  ['AUDIO_REVERB_DECAY_TAU_SECONDS', () => AUDIO_REVERB_DECAY_TAU_SECONDS, (v: number) => { AUDIO_REVERB_DECAY_TAU_SECONDS = v }],
  ['AUDIO_REVERB_IR_PEAK', () => AUDIO_REVERB_IR_PEAK, (v: number) => { AUDIO_REVERB_IR_PEAK = v }],
  ['AUDIO_REVERB_SEED', () => AUDIO_REVERB_SEED, (v: number) => { AUDIO_REVERB_SEED = v }],
  ['AUDIO_LIMITER_THRESHOLD_DB', () => AUDIO_LIMITER_THRESHOLD_DB, (v: number) => { AUDIO_LIMITER_THRESHOLD_DB = v }],
  ['AUDIO_LIMITER_KNEE_DB', () => AUDIO_LIMITER_KNEE_DB, (v: number) => { AUDIO_LIMITER_KNEE_DB = v }],
  ['AUDIO_LIMITER_RATIO', () => AUDIO_LIMITER_RATIO, (v: number) => { AUDIO_LIMITER_RATIO = v }],
  ['AUDIO_LIMITER_ATTACK_SECONDS', () => AUDIO_LIMITER_ATTACK_SECONDS, (v: number) => { AUDIO_LIMITER_ATTACK_SECONDS = v }],
  ['AUDIO_LIMITER_RELEASE_SECONDS', () => AUDIO_LIMITER_RELEASE_SECONDS, (v: number) => { AUDIO_LIMITER_RELEASE_SECONDS = v }],
  ['AUDIO_T60_C3_HZ', () => AUDIO_T60_C3_HZ, (v: number) => { AUDIO_T60_C3_HZ = v }],
  ['AUDIO_T60_C3_SECONDS', () => AUDIO_T60_C3_SECONDS, (v: number) => { AUDIO_T60_C3_SECONDS = v }],
  ['AUDIO_T60_C6_HZ', () => AUDIO_T60_C6_HZ, (v: number) => { AUDIO_T60_C6_HZ = v }],
  ['AUDIO_T60_C6_SECONDS', () => AUDIO_T60_C6_SECONDS, (v: number) => { AUDIO_T60_C6_SECONDS = v }],
  ['AUDIO_T60_MIN_SECONDS', () => AUDIO_T60_MIN_SECONDS, (v: number) => { AUDIO_T60_MIN_SECONDS = v }],
  ['AUDIO_T60_MAX_SECONDS', () => AUDIO_T60_MAX_SECONDS, (v: number) => { AUDIO_T60_MAX_SECONDS = v }],
  ['AUDIO_FILTER_S_SOFT', () => AUDIO_FILTER_S_SOFT, (v: number) => { AUDIO_FILTER_S_SOFT = v }],
  ['AUDIO_FILTER_S_HARD', () => AUDIO_FILTER_S_HARD, (v: number) => { AUDIO_FILTER_S_HARD = v }],
  ['AUDIO_LOOP_GAIN_MAX', () => AUDIO_LOOP_GAIN_MAX, (v: number) => { AUDIO_LOOP_GAIN_MAX = v }],
  ['AUDIO_EXCITATION_CUTOFF_SOFT_HZ', () => AUDIO_EXCITATION_CUTOFF_SOFT_HZ, (v: number) => { AUDIO_EXCITATION_CUTOFF_SOFT_HZ = v }],
  ['AUDIO_EXCITATION_CUTOFF_HARD_HZ', () => AUDIO_EXCITATION_CUTOFF_HARD_HZ, (v: number) => { AUDIO_EXCITATION_CUTOFF_HARD_HZ = v }],
  ['AUDIO_EXCITATION_RMS', () => AUDIO_EXCITATION_RMS, (v: number) => { AUDIO_EXCITATION_RMS = v }],
  ['AUDIO_PLUCK_POSITION_SOFT', () => AUDIO_PLUCK_POSITION_SOFT, (v: number) => { AUDIO_PLUCK_POSITION_SOFT = v }],
  ['AUDIO_PLUCK_POSITION_HARD', () => AUDIO_PLUCK_POSITION_HARD, (v: number) => { AUDIO_PLUCK_POSITION_HARD = v }],
  ['AUDIO_ATTACK_SECONDS', () => AUDIO_ATTACK_SECONDS, (v: number) => { AUDIO_ATTACK_SECONDS = v }],
  ['AUDIO_PREVIEW_TICK_VOLUME', () => AUDIO_PREVIEW_TICK_VOLUME, (v: number) => { AUDIO_PREVIEW_TICK_VOLUME = v }],
  ['AUDIO_PREVIEW_TICK_BRIGHTNESS', () => AUDIO_PREVIEW_TICK_BRIGHTNESS, (v: number) => { AUDIO_PREVIEW_TICK_BRIGHTNESS = v }],
  ['AUDIO_COMMIT_NOTE_VOLUME', () => AUDIO_COMMIT_NOTE_VOLUME, (v: number) => { AUDIO_COMMIT_NOTE_VOLUME = v }],
  ['AUDIO_COMMIT_NOTE_BRIGHTNESS', () => AUDIO_COMMIT_NOTE_BRIGHTNESS, (v: number) => { AUDIO_COMMIT_NOTE_BRIGHTNESS = v }],
  ['AUDIO_VOICE_FADE_SECONDS', () => AUDIO_VOICE_FADE_SECONDS, (v: number) => { AUDIO_VOICE_FADE_SECONDS = v }],
  ['AUDIO_VOICE_SILENCE_RMS', () => AUDIO_VOICE_SILENCE_RMS, (v: number) => { AUDIO_VOICE_SILENCE_RMS = v }],
  ['SCALE_START_MIDI', () => SCALE_START_MIDI, (v: number) => { SCALE_START_MIDI = v }],
  ['SCALE_END_MIDI', () => SCALE_END_MIDI, (v: number) => { SCALE_END_MIDI = v }],
  ['AUDIO_LOUDNESS_TARGET_RMS', () => AUDIO_LOUDNESS_TARGET_RMS, (v: number) => { AUDIO_LOUDNESS_TARGET_RMS = v }],
  ['AUDIO_LOUDNESS_GAIN_MIN', () => AUDIO_LOUDNESS_GAIN_MIN, (v: number) => { AUDIO_LOUDNESS_GAIN_MIN = v }],
  ['AUDIO_LOUDNESS_GAIN_MAX', () => AUDIO_LOUDNESS_GAIN_MAX, (v: number) => { AUDIO_LOUDNESS_GAIN_MAX = v }],
] as const) {
  addScalar(key, get, set)
}

addNumberArray(
  'PLUCK_ACTIVE_FINGERS',
  () => PLUCK_ACTIVE_FINGERS,
  (next) => {
    PLUCK_ACTIVE_FINGERS = next
  },
)

for (const quality of ['high', 'medium', 'low'] as const) {
  for (const field of ['particleCap', 'bloomDprFactor', 'trailLength'] as const) {
    const key = `PERF_QUALITY_PROFILES.${quality}.${field}`
    addScalar(
      key,
      () => PERF_QUALITY_PROFILES[quality][field],
      (value) => {
        PERF_QUALITY_PROFILES = {
          ...PERF_QUALITY_PROFILES,
          [quality]: { ...PERF_QUALITY_PROFILES[quality], [field]: value },
        }
      },
    )
  }
}

addObjectArray(
  'AUDIO_REVERB_EARLY_TAPS',
  () => AUDIO_REVERB_EARLY_TAPS,
  (next) => {
    AUDIO_REVERB_EARLY_TAPS = next
  },
  ['delaySeconds', 'gain', 'pan'],
)

addObjectArray(
  'AUDIO_BODY_PEAKS',
  () => AUDIO_BODY_PEAKS,
  (next) => {
    AUDIO_BODY_PEAKS = next
  },
  ['frequencyHz', 'q', 'gainDb'],
)

addObjectArray(
  'AUDIO_LOUDNESS_REFERENCE_RMS',
  () => AUDIO_LOUDNESS_REFERENCE_RMS,
  (next) => {
    AUDIO_LOUDNESS_REFERENCE_RMS = next
  },
  ['midi', 'rms'],
)

/** Flat keys for every numeric leaf value in this file. */
export const FEEL_VALUE_KEYS: ReadonlyArray<string> = Object.keys(FEEL_ACCESSORS)

/** Read one live tunable value by flat key. */
export function getFeelValue(key: string): number | undefined {
  return FEEL_ACCESSORS[key]?.get()
}

/** Return a plain JSON-ready snapshot of every live tunable value. */
export function getFeelSnapshot(): Record<string, number> {
  const snapshot: Record<string, number> = {}
  for (const key of FEEL_VALUE_KEYS) {
    snapshot[key] = FEEL_ACCESSORS[key]!.get()
  }
  return snapshot
}

type FeelChangeListener = (key: string, value: number) => void
const feelChangeListeners = new Set<FeelChangeListener>()

/** Subscribe to live tunable edits; returns an unsubscribe function. */
export function subscribeFeelChanges(listener: FeelChangeListener): () => void {
  feelChangeListeners.add(listener)
  return () => {
    feelChangeListeners.delete(listener)
  }
}

/** Set one live tunable value by flat key. Returns false for unknown keys. */
export function setFeelValue(key: string, value: number): boolean {
  const accessor = FEEL_ACCESSORS[key]
  if (!accessor || !Number.isFinite(value)) return false
  accessor.set(value)
  for (const listener of feelChangeListeners) listener(key, value)
  return true
}
