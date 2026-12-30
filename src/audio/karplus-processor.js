/**
 * Karplus-Strong AudioWorkletProcessor.
 *
 * Uses the shared DSP core (./karplus-core.js) so worklet voices match the
 * AudioBuffer fallback exactly. Voice design parameters are computed on the
 * main thread from src/config/feel.ts and sent in the noteOn message.
 *
 * NOTE: This file is loaded by AudioWorklet.addModule() as a static asset, so
 * it must stay plain JavaScript and only import sibling static files.
 */

import { KarplusVoice, panGains } from './karplus-core.js'

class KarplusProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.voices = new Map()

    this.port.onmessage = (event) => {
      const msg = event.data
      switch (msg.type) {
        case 'noteOn': {
          if (!msg.params) break
          const voice = new KarplusVoice(msg.params)
          const gains = panGains(msg.pan ?? 0)
          this.voices.set(msg.voiceId, {
            id: msg.voiceId,
            voice,
            gainL: gains.left,
            gainR: gains.right,
            startTime:
              typeof msg.startTime === 'number' && Number.isFinite(msg.startTime)
                ? msg.startTime
                : 0,
          })
          break
        }
        case 'noteOff': {
          const entry = this.voices.get(msg.voiceId)
          if (entry) {
            entry.voice.startFade(
              msg.fadeSeconds ?? entry.voice.params.fadeSeconds ?? 0,
            )
          }
          break
        }
        case 'clear': {
          const fade = msg.fadeSeconds ?? 0
          if (fade > 0) {
            for (const entry of this.voices.values()) {
              entry.voice.startFade(fade)
            }
          } else {
            this.voices.clear()
          }
          break
        }
      }
    }
  }

  process(inputs, outputs) {
    const output = outputs[0]
    if (!output || output.length === 0) return true
    const outL = output[0]
    const outR = output[1] ?? null
    const frames = outL.length

    for (let i = 0; i < frames; i += 1) {
      outL[i] = 0
      if (outR && outR !== outL) outR[i] = 0
    }

    const deadVoices = []
    const workletNow = typeof currentTime === 'number' ? currentTime : 0

    for (const [voiceId, entry] of this.voices) {
      const voice = entry.voice
      if (!voice.active) {
        deadVoices.push(voiceId)
        this.port.postMessage({ type: 'voiceDone', voiceId })
        continue
      }
      // Scheduled voice: stay silent until its crossing-time start is reached.
      if (workletNow < entry.startTime) continue

      let sumSquares = 0
      let count = 0
      for (let i = 0; i < frames; i += 1) {
        const sample = voice.processSample()
        if (outR && outR !== outL) {
          outL[i] += sample * entry.gainL
          outR[i] += sample * entry.gainR
        } else {
          outL[i] += sample * (entry.gainL + entry.gainR) * 0.70710678
        }
        sumSquares += sample * sample
        count += 1
        if (!voice.active) break
      }

      const rms = count > 0 ? Math.sqrt(sumSquares / count) : 0
      if (!voice.active || rms < voice.params.silenceRms) {
        voice.active = false
        deadVoices.push(voiceId)
        this.port.postMessage({ type: 'voiceDone', voiceId })
      }
    }

    for (const id of deadVoices) {
      this.voices.delete(id)
    }

    return true
  }
}

registerProcessor('karplus-processor', KarplusProcessor)
