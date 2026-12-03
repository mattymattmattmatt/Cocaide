// Promise wrapper around the kernel worker.

import type { StepExportOptions } from "../kernel/stepPart";
import type { KernelMethod, KernelPort } from "../ask/kernel";
import type { Closest, MassProperties, MeasureRef } from "../kernel/evaluate";
import type { EvaluateQuery, EvaluateResult, KernelRequest, KernelResponse, RebuildView, SessionPreview } from "./protocol";

/** A rebuild the worker skipped because a newer one was waiting. */
export class SupersededError extends Error {
  constructor() {
    super("a newer rebuild was asked for");
    this.name = "SupersededError";
  }
}

type Pending = { resolve: (r: KernelResponse) => void; reject: (e: Error) => void };
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

export class KernelClient {
  private readonly worker: Worker;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  readonly ready: Promise<number>;

  constructor() {
    this.worker = new Worker(new URL("./kernel.worker.ts", import.meta.url), { type: "module" });
    let markReady!: (ms: number) => void;
    let fail!: (e: Error) => void;
    this.ready = new Promise((resolve, reject) => {
      markReady = resolve;
      fail = reject;
    });
    this.worker.onmessage = (event: MessageEvent<KernelResponse>) => {
      const msg = event.data;
      if (msg.type === "ready") return markReady(msg.loadMs);
      if (msg.type === "fatal") return fail(new Error(msg.message));
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.type === "error") p.reject(new Error(msg.message));
      else p.resolve(msg);
    };
    this.worker.onerror = (e) => {
      fail(new Error(e.message || "kernel worker failed to start"));
      // Once running, a worker that dies (out of memory on a phone, say) answers nothing more: what waits on it fails, saying so.
      const why = new Error(`the geometry kernel stopped${e.message ? ` (${e.message})` : ""}; it may have run out of memory on this device`);
      for (const p of this.pending.values()) p.reject(why);
      this.pending.clear();
    };
  }

  private request(req: DistributiveOmit<KernelRequest, "id">): Promise<KernelResponse> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...req, id });
    });
  }

  /**
   * Rebuilds the document. With `session`, the feature session's preview comes
   * too (`have`: the key of the part before it the caller already holds). A
   * rebuild overtaken by a newer one before the worker reached it rejects with
   * SupersededError: only the newest is built.
   */
  async rebuild(doc: unknown, session?: { feature: string; have?: string }): Promise<{ view: RebuildView; ms: number; session?: SessionPreview }> {
    const r = await this.request({ type: "rebuild", doc, ...(session ? { session } : {}) });
    if (r.type === "superseded") throw new SupersededError();
    if (r.type !== "rebuilt") throw new Error("unexpected kernel reply");
    return { view: r.view, ms: r.ms, ...(r.session ? { session: r.session } : {}) };
  }

  /**
   * The part as it stands before a feature: its faces, edges and mesh, as a
   * sketch being edited sees the model (not the features after it, nor the
   * one made from it). The worker keeps the last few.
   */
  async rebuildBefore(doc: unknown, feature: string): Promise<RebuildView> {
    const r = await this.request({ type: "before", doc, feature });
    if (r.type !== "before") throw new Error("unexpected kernel reply");
    return r.view;
  }

  /** Another part, built on its own (an assembly's component): faces, edges and mesh, kept by the worker. */
  async partView(doc: unknown): Promise<RebuildView> {
    const r = await this.request({ type: "partView", doc });
    if (r.type !== "partView") throw new Error("unexpected kernel reply");
    return r.view;
  }

  /** An assembly as STEP text, or the components that share volume. */
  async assembly(want: "step" | "interference", name: string, parts: Record<string, unknown>, components: { id: string; part: string; R: number[][]; t: number[] }[]): Promise<{ ok: true; text?: string; interference?: { components: [string, string]; volume: number }[] } | { ok: false; error: string }> {
    const r = await this.request({ type: "assembly", want, name, parts, components });
    if (r.type !== "assembly") throw new Error("unexpected kernel reply");
    return r.ok ? { ok: true, ...(r.text !== undefined ? { text: r.text } : {}), ...(r.interference ? { interference: r.interference } : {}) } : { ok: false, error: r.error };
  }

  /** Where each line runs through the components' material, by component, as distances along it. */
  async materialAlong(parts: Record<string, unknown>, components: { id: string; part: string; R: number[][]; t: number[] }[], lines: { at: number[]; dir: number[]; length: number }[]): Promise<{ ok: true; along: { component: string; from: number; to: number }[][] } | { ok: false; error: string }> {
    const r = await this.request({ type: "materialAlong", parts, components, lines });
    if (r.type !== "materialAlong") throw new Error("unexpected kernel reply");
    return r.ok ? { ok: true, along: r.along } : { ok: false, error: r.error };
  }

  async exportStep(doc: unknown, options?: StepExportOptions): Promise<{ ok: true; name: string; text: string } | { ok: false; errors: string[] }> {
    const r = await this.request({ type: "exportStep", doc, ...(options ? { options } : {}) });
    if (r.type !== "step") throw new Error("unexpected kernel reply");
    return r.ok ? { ok: true, name: r.name, text: r.text } : { ok: false, errors: r.errors };
  }

  /** Measure: the closest points between two things on the part rebuilt from `doc` (the document on screen). */
  async distance(doc: unknown, a: MeasureRef, b: MeasureRef): Promise<Closest> {
    const r = await this.evaluate(doc, { kind: "distance", a, b });
    if (r.kind !== "distance") throw new Error("unexpected kernel reply");
    return r.closest;
  }

  /** Mass Properties of the part rebuilt from `doc`: each body, and all of them. */
  async massProperties(doc: unknown): Promise<MassProperties> {
    const r = await this.evaluate(doc, { kind: "mass" });
    if (r.kind !== "mass") throw new Error("unexpected kernel reply");
    return r.mass;
  }

  private async evaluate(doc: unknown, query: EvaluateQuery): Promise<EvaluateResult> {
    const r = await this.request({ type: "evaluate", doc, query });
    if (r.type !== "evaluated") throw new Error("unexpected kernel reply");
    return r.result;
  }

  /** The kernel queries the right-click ask uses, served by the worker. */
  readonly port: KernelPort = {
    check: (doc) => this.call("check", [doc]),
    topology: (doc) => this.call("topology", [doc]),
    select: (doc, selector) => this.call("select", [doc, selector]),
    screenshot: (doc, opts) => this.call("screenshot", [doc, opts]),
    project: (doc, views) => this.call("project", [doc, views]),
    inspect: (doc, query) => this.call("inspect", [doc, query]),
    flat: (doc, query) => this.call("flat", [doc, query]),
  };

  private async call<T>(method: KernelMethod, args: unknown[]): Promise<T> {
    const r = await this.request({ type: "port", method, args });
    if (r.type !== "port") throw new Error("unexpected kernel reply");
    return r.result as T;
  }

  dispose() {
    this.worker.terminate();
  }
}
