// A spoken note on a pin: the microphone recorded (at most half a minute, small: speech-quality Opus) and kept as a
// data URL on the pin, played back at the desk. Where the browser can also turn speech into words, what is said is
// typed into the note as it is heard. Browser only.

/** The longest recording, in seconds. */
export const VOICE_MAX_S = 30;

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
};

/** Whether this browser can record from a microphone at all. */
export function canRecord(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
}

/** One recording: started, then stopped (its data URL) or cancelled. */
export class VoiceNote {
  private rec: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private words: Recognition | null = null;
  private started = 0;

  /** Seconds recorded so far. */
  get seconds(): number {
    return this.started ? (performance.now() - this.started) / 1000 : 0;
  }
  get recording(): boolean {
    return this.rec?.state === "recording";
  }

  /** The microphone on (asking for it the first time); `onWords` hears each phrase made out, where the browser can. */
  async start(onWords?: (text: string) => void): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported?.(t));
    this.rec = new MediaRecorder(this.stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 24000 });
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(1000);
    this.started = performance.now();
    const SR = (globalThis as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition ?? (globalThis as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;
    if (SR && onWords) {
      try {
        const r = new SR();
        r.lang = navigator.language || "en-AU";
        r.continuous = true;
        r.interimResults = false;
        r.onresult = (e) => {
          for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onWords(e.results[i][0].transcript.trim());
        };
        // No words (offline, not allowed): the recording goes on without them.
        r.onerror = () => (this.words = null);
        r.start();
        this.words = r;
      } catch {
        this.words = null;
      }
    }
  }

  /** The recording finished: a data URL of it (null when nothing was heard). */
  stop(): Promise<string | null> {
    const rec = this.rec;
    this.words?.stop();
    this.words = null;
    if (!rec || rec.state === "inactive") {
      this.release();
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      rec.onstop = () => {
        this.release();
        const blob = new Blob(this.chunks, { type: rec.mimeType || "audio/webm" });
        if (!blob.size) return resolve(null);
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      };
      rec.stop();
    });
  }

  /** Stopped and thrown away. */
  cancel(): void {
    this.words?.stop();
    this.words = null;
    if (this.rec && this.rec.state !== "inactive") {
      this.rec.onstop = null;
      this.rec.stop();
    }
    this.release();
  }

  private release(): void {
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    this.rec = null;
    this.started = 0;
  }
}

/** A recording's length as the keyboard shows it: "0:07". */
export const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
