// HoloHarp clip recorder.
// Records canvas.captureStream(60) video + master AudioContext output into a WebM clip
// that can be downloaded as a Blob URL. Only works in secure (https://localhost/https) contexts.
// UI wiring is done in src/main.ts; this module is pure logic with no DOM dependencies beyond
// the offscreen canvas passed in.

export type RecorderState = 'idle' | 'recording' | 'processing' | 'error'

export interface RecorderStatus {
  state: RecorderState
  elapsedSeconds: number
  blobUrl: string | null
}

interface Chunk {
  data: Blob
  type: string
}

export class ClipRecorder {
  private canvas: HTMLCanvasElement
  private audioStream: MediaStream | null = null
  private mediaRecorder: MediaRecorder | null = null
  private chunks: Chunk[] = []
  private startTime = 0
  private timerId: ReturnType<typeof setInterval> | null = null
  private state: RecorderState = 'idle'
  private blobUrl: string | null = null
  private lastMimeType = 'video/webm'
  private onStatus?: (status: RecorderStatus) => void
  private stopRequested = false
  // The canvas capture stream created per recording — its video track must be
  // stopped when recording ends or every clip leaves a live capture running.
  private videoStream: MediaStream | null = null

  constructor(canvas: HTMLCanvasElement, audioStream: MediaStream | null) {
    this.canvas = canvas
    this.audioStream = audioStream
  }

  getState(): RecorderStatus {
    return {
      state: this.state,
      elapsedSeconds: this.state === 'recording' ? (performance.now() - this.startTime) / 1000 : 0,
      blobUrl: this.blobUrl,
    }
  }

  setStatusListener(onStatus: (status: RecorderStatus) => void): void {
    this.onStatus = onStatus
  }

  private emit(): void {
    this.onStatus?.(this.getState())
  }

  async start(): Promise<void> {
    // 'processing' means the previous MediaRecorder is still finalizing its
    // blob — starting now would reset chunks mid-flush and corrupt the clip.
    if (this.state === 'recording' || this.state === 'processing') return
    if (!this.canvas || !this.canvas.captureStream) {
      this.setError('canvas.captureStream is not available in this browser')
      return
    }
    if (!this.audioStream) {
      this.setError('audio destination stream not available')
      return
    }

    // Negotiate the codec BEFORE capturing — an unsupported codec must not
    // leave a live canvas capture stream behind.
    let mimeType = ''
    if (MediaRecorder.isTypeSupported('video/webm; codecs=vp9')) mimeType = 'video/webm; codecs=vp9'
    else if (MediaRecorder.isTypeSupported('video/webm; codecs=vp8')) mimeType = 'video/webm; codecs=vp8'
    // Safari/iOS records MP4, not WebM — without this fallback recording
    // always failed with 'no supported video codec' on iPhone/iPad.
    else if (MediaRecorder.isTypeSupported('video/mp4')) mimeType = 'video/mp4'
    else {
      this.setError('no supported video codec')
      return
    }
    this.lastMimeType = mimeType

    // Mix video track from canvas with audio tracks from the audio destination stream.
    const videoStream = this.canvas.captureStream(60)
    this.videoStream = videoStream
    const audioTracks = this.audioStream.getAudioTracks()
    const mixedStream = new MediaStream([...videoStream.getVideoTracks(), ...audioTracks])

    try {
      this.mediaRecorder = new MediaRecorder(mixedStream, { mimeType, videoBitsPerSecond: 2_500_000 })
      this.chunks = []
      this.stopRequested = false

      this.mediaRecorder.ondataavailable = async (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          this.chunks.push({ data: event.data, type: event.data.type })
        }
      }

      this.mediaRecorder.onstop = async () => {
        this.timerId && clearInterval(this.timerId)
        this.timerId = null
        this.stopVideoCapture()
        await this.finalizeBlob()
      }

      this.mediaRecorder.onerror = () => {
        this.setError('MediaRecorder failed')
      }

      this.state = 'recording'
      this.startTime = performance.now()
      this.mediaRecorder.start(500) // gather 500ms slices
      this.timerId = setInterval(() => this.emit(), 1000)
      this.emit()
    } catch (err) {
      this.stopVideoCapture()
      this.setError(err instanceof Error ? err.message : 'unknown recorder error')
    }
  }

  /** Stop the canvas capture video track. Audio tracks are shared with the
   *  engine's destination stream and must NOT be stopped here. */
  private stopVideoCapture(): void {
    if (this.videoStream) {
      for (const track of this.videoStream.getTracks()) {
        try {
          track.stop()
        } catch {
          // Already ended — ignore.
        }
      }
      this.videoStream = null
    }
  }

  async stop(): Promise<Blob | null> {
    if (this.state !== 'recording') {
      this.emit()
      return null
    }
    this.stopRequested = true
    this.mediaRecorder?.stop()
    this.state = 'processing'
    this.emit()
    return this.blobUrl ? null : null // blob resolved via status listener after finalizeBlob
  }

  private async finalizeBlob(): Promise<void> {
    try {
      if (this.chunks.length === 0) throw new Error('no recorded data')
      const blob = new Blob(this.chunks.map(c => c.data), { type: this.chunks[0]!.type || this.lastMimeType })
      this.chunks = []
      this.blobUrl = URL.createObjectURL(blob)
      this.state = 'idle'
      this.emit()
    } catch (err) {
      this.setError(err instanceof Error ? err.message : 'failed to finalize recording')
    }
  }

  private setError(message: string): void {
    this.stopVideoCapture()
    this.state = 'error'
    this.timerId && clearInterval(this.timerId)
    this.timerId = null
    this.emit()
    console.error('[ClipRecorder]', message)
  }

  /** Download the last recorded clip as a file. Returns false if no clip exists. */
  downloadClip(): boolean {
    if (!this.blobUrl) return false
    const a = document.createElement('a')
    a.href = this.blobUrl
    const ext = this.lastMimeType.includes('mp4') ? 'mp4' : 'webm'
    a.download = `holoharp-clip-${new Date().toISOString().slice(0, 16).replace(/[:]/g, '-')}.${ext}`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    return true
  }

  /** Release resources. Call on unmount. */
  dispose(): void {
    this.timerId && clearInterval(this.timerId)
    this.timerId = null
    this.mediaRecorder = null
    this.audioStream = null
    this.stopVideoCapture()
    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl)
      this.blobUrl = null
    }
  }
}
