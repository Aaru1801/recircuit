import { useEffect, useRef, useState } from "react";
import type { HandFrame, HandLandmarks, HandTrackingMessage } from "./handTracking";

/*
  Runs MediaPipe hand tracking (in a worker, frames never leave the device) on a <video> that is
  already playing. Calls onHands with the landmarks of up to two hands, about 27 times a second.
*/

export type TrackerStatus = "off" | "loading" | "tracking" | "error";

const FRAME_MS = 1000 / 27;
const START_TIMEOUT_MS = 20_000;

export function useHandTracker(
  video: HTMLVideoElement | null,
  enabled: boolean,
  onHands: (hands: readonly HandLandmarks[], width: number, height: number, timestamp: number) => void,
) {
  const [status, setStatus] = useState<TrackerStatus>("off");
  const [error, setError] = useState("");
  const cb = useRef(onHands);
  cb.current = onHands;

  useEffect(() => {
    if (!enabled || !video) { setStatus("off"); return; }
    if (!window.Worker || !window.createImageBitmap || !window.WebAssembly) {
      setError("This browser can't run hand tracking. Try Chrome or Edge.");
      setStatus("error");
      return;
    }

    let disposed = false, busy = false, raf = 0, lastAt = -Infinity, lastVideoTime = -1;
    let worker: Worker | null = null;
    let timeout = 0;
    const stop = () => { disposed = true; cancelAnimationFrame(raf); clearTimeout(timeout); worker?.terminate(); worker = null; };
    const fail = (why: string) => { if (disposed) return; stop(); setError(why); setStatus("error"); };
    setError("");
    setStatus("loading");
    timeout = window.setTimeout(() => fail("Hand tracking took too long to load. Check your connection and try again."), START_TIMEOUT_MS);

    const tick = (t: number) => {
      if (disposed) return;
      raf = requestAnimationFrame(tick);
      if (busy || t - lastAt < FRAME_MS || video.readyState < 2 || video.currentTime === lastVideoTime) return;
      busy = true; lastAt = t; lastVideoTime = video.currentTime;
      createImageBitmap(video).then((frame) => {
        if (disposed || !worker) { frame.close(); return; }
        const msg: HandFrame = { frame, timestamp: t };
        try { worker.postMessage(msg, [frame]); } catch { frame.close(); fail("Couldn't send camera frames to the hand tracker."); }
      }, () => { busy = false; }); // a skipped frame is fine
    };

    try {
      worker = new Worker(new URL("./hands.worker.ts", import.meta.url), { type: "module" });
      worker.onerror = (e) => { e.preventDefault(); fail(`The hand tracker crashed${e.message ? `: ${e.message}` : ""}.`); };
      worker.onmessage = ({ data }: MessageEvent<HandTrackingMessage>) => {
        if (data.type === "error") return fail("The hand model couldn't load or read a frame.");
        if (data.type === "ready") { clearTimeout(timeout); setStatus("tracking"); raf = requestAnimationFrame(tick); return; }
        if (!busy || data.timestamp !== lastAt) return;
        busy = false;
        if (video.videoWidth && video.videoHeight) cb.current(data.hands, video.videoWidth, video.videoHeight, data.timestamp);
      };
    } catch (e) { fail(`Couldn't start the hand tracker (${(e as Error).message}).`); }

    return stop;
  }, [video, enabled]);

  return { status, error };
}
