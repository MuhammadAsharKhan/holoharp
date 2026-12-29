/**
 * Karplus-Strong AudioWorkletProcessor.
 *
 * Runs the plucked-string synthesis on the audio thread. Voices are started
 * via port messages ({type:'noteOn', voiceId, frequency, velocity, brightness})
 * and are automatically removed when they decay below audibility.
 *
 * Stereo output: each voice is panned between left and right using
 * equal-power panning.
 */

interface Voice {
  readonly id: number
  frequency: number
  delayLine: Float32Array
  readPos: number
  xPrev: number // all-pass state
  yPrev: number // all-pass state
  loopCoeff: number
  gain: number // velocity-scaled amplitude
  panL: number // left gain (equal-power)
  panR: number // right gain (equal-power)
  active: boolean
}

class KarplusProcessor extends AudioWorkletProcessor {
  private voices = new Map<number, Voice>()

  constructor() {
    super()

    this.port.onmessage = (event: MessageEvent) => {
      const msg = event.data
      switch (msg.type) {
        case 'noteOn': {
          const {
            voiceId,
            frequency,
            velocity,
            brightness,
            pan,
          } = msg
          const N = Math.max(8, Math.floor(sampleRate / frequency))
          const frac = sampleRate / frequency - N
          const allPassC = (1 - frac) / (1 + frac)
          const loopCoeff = Math.max(
            0.1,
            Math.min(0.95, 0.5 + (brightness - 0.6) * (0.4 / 0.9)),
          )

          const delayLine = new Float32Array(N)
          for (let i = 0; i < N; i += 1) {
            delayLine[i] = (Math.random() * 2 - 1) * velocity
          }

          // Equal-power pan: pan -1..1 -> gains
          const angle = ((pan + 1) * Math.PI) / 4
          const panL = Math.cos(angle)
          const panR = Math.sin(angle)

          this.voices.set(voiceId, {
            id: voiceId,
            frequency,
            delayLine,
            readPos: 0,
            xPrev: 0,
            yPrev: 0,
            loopCoeff,
            gain: velocity,
            panL,
            panR,
            active: true,
          })
          break
        }
        case 'noteOff': {
          const v = this.voices.get(msg.voiceId)
          if (v) v.active = false
          break
        }
        case 'clear': {
          this.voices.clear()
          break
        }
      }
    }
  }

  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean {
    const output = outputs[0]!
    const outL = output[0]!
    const outR = output[1]!

    const sampleRate = this.sampleRate

    // Zero outputs
    for (let i = 0; i < outL.length; i += 1) {
      outL[i] = 0
      outR[i] = 0
    }

    const deadVoices: number[] = []

    for (const [voiceId, voice] of this.voices) {
      if (!voice.active) {
        deadVoices.push(voiceId)
        continue
      }

      const N = voice.delayLine.length
      const frac = sampleRate / voice.frequency - N
      const allPassC = (1 - frac) / (1 + frac)

      let rms = 0
      let count = 0

      for (let i = 0; i < outL.length; i += 1) {
        const x = voice.delayLine[voice.readPos]

        // All-pass fractional delay
        const y = -allPassC * x + voice.xPrev + allPassC * voice.yPrev
        voice.xPrev = x
        voice.yPrev = y

        // Loop filter
        const nextPos = (voice.readPos + 1) % N
        const filtered =
          voice.loopCoeff * voice.delayLine[voice.readPos] +
          (1 - voice.loopCoeff) * voice.delayLine[nextPos]
        voice.delayLine[voice.readPos] = filtered
        voice.readPos = nextPos

        const sample = y * voice.gain
        outL[i] += sample * voice.panL
        outR[i] += sample * voice.panR

        rms += sample * sample
        count += 1
      }

      const voiceRms = count > 0 ? Math.sqrt(rms / count) : 0

      // Deactivate voice when it decays below audibility
      if (voiceRms < 1e-4) {
        voice.active = false
        deadVoices.push(voiceId)
      }
    }

    for (const id of deadVoices) {
      this.voices.delete(id)
    }

    return true
  }
}

registerProcessor('karplus-processor', KarplusProcessor)
