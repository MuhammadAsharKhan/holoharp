import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ClipRecorder } from '../../src/ui/recorder'

// ----- Mock browser recording APIs -----

interface BlobEventInit {
  data: Blob
  type?: string
}

class BlobEvent {
  readonly data: Blob
  readonly type: string
  constructor(data: Blob, init: Partial<BlobEventInit> = {}) {
    this.data = data
    this.type = init.type ?? data.type
  }
}

class MockMediaStream {
  readonly tracks: any[] = []
  constructor(_tracks: any[] = []) {
    this.tracks = [..._tracks]
  }
  getTracks(): any[] {
    return [...this.tracks]
  }
  getVideoTracks(): any[] {
    return this.tracks.filter((t) => t.kind === 'video')
  }
  getAudioTracks(): any[] {
    return this.tracks.filter((t) => t.kind === 'audio')
  }
}

class MockMediaRecorder {
  static last: MockMediaRecorder | null = null
  static isTypeSupported = (mimeType: string): boolean =>
    mimeType.startsWith('video/webm')

  readonly stream: MediaStream
  ondataavailable: ((event: BlobEvent) => void) | null = null
  onstop: (() => void) | null = null
  onerror: (() => void) | null = null
  started = false
  stopped = false

  constructor(_stream: MediaStream, _options: { mimeType: string; videoBitsPerSecond?: number }) {
    this.stream = _stream
    MockMediaRecorder.last = this
  }
  start(_timeslice?: number): void {
    this.started = true
    this.stopped = false
  }
  stop(): void {
    this.stopped = true
    // Simulate the async finalize: onstop fires after a microtask.
    queueMicrotask(() => this.onstop?.())
  }
}

// Mock canvas.captureStream and MediaRecorder on the global scope.
const videoTrackMock = { enabled: true, kind: 'video' as const, stop: vi.fn() }
const mockCanvasStream = new MockMediaStream([videoTrackMock])

const createdObjectUrls: string[] = []
const revokedUrls: string[] = []

function installMocks(): void {
  const g = globalThis as any
  g.MediaStream = MockMediaStream
  g.MediaRecorder = MockMediaRecorder
  g.Blob = Blob
  g.URL.createObjectURL = () => {
    const url = `blob:mock-${createdObjectUrls.length}`
    createdObjectUrls.push(url)
    return url
  }
  g.URL.revokeObjectURL = (url: string) => {
    revokedUrls.push(url)
  }
  g.document = {
    createElement: () => ({
      href: '',
      download: '',
      click: vi.fn(),
      style: {},
    }),
    body: { appendChild: vi.fn(), removeChild: vi.fn() },
  } as unknown as Document
}

function uninstallMocks(): void {
  const g = globalThis as any
  delete g.MediaStream
  delete g.MediaRecorder
  delete g.URL.createObjectURL
  delete g.URL.revokeObjectURL
  delete g.document
  createdObjectUrls.length = 0
  revokedUrls.length = 0
  MockMediaRecorder.last = null
}

/** Simulate the browser delivering one encoded chunk to the recorder. */
function injectChunk(recorder: ClipRecorder): void {
  const mr = MockMediaRecorder.last
  if (!mr || !mr.ondataavailable) throw new Error('no media recorder')
  mr.ondataavailable(new BlobEvent(new Blob(['encoded-chunk'], { type: 'video/webm' })))
}

// ----- Tests -----

describe('ClipRecorder (Phase 6)', () => {
  beforeEach(() => {
    installMocks()
  })

  afterEach(() => {
    uninstallMocks()
  })

  it('starts in idle state with no elapsed time and no blob URL', () => {
    const canvas = { captureStream: () => mockCanvasStream } as unknown as HTMLCanvasElement
    const audioStream = { getAudioTracks: () => [] } as unknown as MediaStream
    const recorder = new ClipRecorder(canvas, audioStream)

    const status = recorder.getState()
    expect(status.state).toBe('idle')
    expect(status.elapsedSeconds).toBe(0)
    expect(status.blobUrl).toBeNull()
  })

  it('transitions idle -> recording -> processing -> idle with a blob URL', async () => {
    const canvas = { captureStream: () => mockCanvasStream } as unknown as HTMLCanvasElement
    const audioStream = { getAudioTracks: () => [] } as unknown as MediaStream
    const recorder = new ClipRecorder(canvas, audioStream)

    await recorder.start()
    injectChunk(recorder)
    expect(recorder.getState().state).toBe('recording')
    // Stop triggers finalize via microtask; by the time the await drains we are
    // back in idle with a blob URL (the 'processing' state is transient).
    await recorder.stop()
    const status = recorder.getState()
    expect(status.state).toBe('idle')
    expect(status.blobUrl).toBe('blob:mock-0')
    expect(createdObjectUrls).toHaveLength(1)
  })

  it('starting while already recording is a no-op', async () => {
    const canvas = { captureStream: () => mockCanvasStream } as unknown as HTMLCanvasElement
    const audioStream = { getAudioTracks: () => [] } as unknown as MediaStream
    const recorder = new ClipRecorder(canvas, audioStream)

    await recorder.start()
    await recorder.start() // second start should not reset
    expect(recorder.getState().state).toBe('recording')
    expect(MockMediaRecorder.last?.started).toBe(true)
  })

  it('stop when not recording returns null and stays idle', async () => {
    const canvas = { captureStream: () => mockCanvasStream } as unknown as HTMLCanvasElement
    const audioStream = { getAudioTracks: () => [] } as unknown as MediaStream
    const recorder = new ClipRecorder(canvas, audioStream)

    const result = await recorder.stop()
    expect(result).toBeNull()
    expect(recorder.getState().state).toBe('idle')
  })

  it('downloadClip returns false when no clip exists', () => {
    const canvas = { captureStream: () => mockCanvasStream } as unknown as HTMLCanvasElement
    const audioStream = { getAudioTracks: () => [] } as unknown as MediaStream
    const recorder = new ClipRecorder(canvas, audioStream)

    expect(recorder.downloadClip()).toBe(false)
  })

  it('downloadClip returns true after a clip is recorded', async () => {
    const canvas = { captureStream: () => mockCanvasStream } as unknown as HTMLCanvasElement
    const audioStream = { getAudioTracks: () => [] } as unknown as MediaStream
    const recorder = new ClipRecorder(canvas, audioStream)

    await recorder.start()
    injectChunk(recorder)
    await recorder.stop()
    await Promise.resolve()

    // downloadClip creates and clicks an anchor; just verify it returns true and doesn't throw.
    expect(recorder.downloadClip()).toBe(true)
  })

  it('reports error when captureStream is unavailable', async () => {
    const canvas = {} as unknown as HTMLCanvasElement // no captureStream
    const audioStream = { getAudioTracks: () => [] } as unknown as MediaStream
    const recorder = new ClipRecorder(canvas, audioStream)

    await recorder.start()
    expect(recorder.getState().state).toBe('error')
  })

  it('disposes and revokes the blob URL', async () => {
    const canvas = { captureStream: () => mockCanvasStream } as unknown as HTMLCanvasElement
    const audioStream = { getAudioTracks: () => [] } as unknown as MediaStream
    const recorder = new ClipRecorder(canvas, audioStream)

    await recorder.start()
    injectChunk(recorder)
    await recorder.stop()
    await Promise.resolve()
    expect(recorder.getState().blobUrl).toBe('blob:mock-0')

    recorder.dispose()
    expect(revokedUrls).toContain('blob:mock-0')
  })
})
