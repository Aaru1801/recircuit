import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { openCamera, stopStream } from "../camera";
import type { ModelControls } from "../components/PartsModel3D";
import { drawHandLandmarks, isTwoHandActive, pinchOf, PINCH_OFF, PINCH_ON, updateHandGesture, type HandGesture } from "./handTracking";
import { useHandTracker } from "./useHandTracker";

/*
  A mini camera docked at the side of the Scan page that tracks your hands (MediaPipe, on-device).
  mode "capture": pinch and hold to take the scan photo.
  mode "model":   one-hand pinch + move rotates the 3D model; two-hand pinch zooms / pans.
*/

export type DockMode = "capture" | "model" | "idle";
const HOLD_MS = 900;
// docked in the bottom-right corner of the stage it is rendered in (the nearest positioned parent),
// so it never floats over the deck or the tab bar
const DOCK = "absolute z-20 border border-line bg-shell";
// idle (the dropzone, a scan in progress) tucks it inside the dropzone frame instead of on its border
const SPOT: Record<DockMode, string> = { capture: "bottom-4 right-4", model: "bottom-4 right-4", idle: "bottom-8 right-8 sm:bottom-10 sm:right-10" };
const RING = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cu";
const PREF = "recircuit.hands";

const GESTURE_LABEL: Record<string, string> = {
  searching: "Show one or two hands",
  "open-hand": "Open your hand",
  "open-hands": "Open both hands",
  ready: "Pinch to rotate",
  rotating: "Rotating",
  "two-ready": "Pinch both hands",
  "two-active": "Two hands engaged",
  zooming: "Zooming",
  panning: "Panning",
};

const HINT: Record<DockMode, string> = {
  capture: "Pinch and hold to take the photo",
  model: "Pinch + move: rotate · two hands: zoom",
  idle: "Ready. Start a scan or open a 3D model",
};

function readPref() { try { return localStorage.getItem(PREF) === "on"; } catch { return false; } }
function writePref(on: boolean) { try { localStorage.setItem(PREF, on ? "on" : "off"); } catch { /* fine */ } }

export function HandDock({ mode, controls, onCapture }: { mode: DockMode; controls: MutableRefObject<ModelControls | null>; onCapture: () => void }) {
  const [on, setOn] = useState(readPref);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [camReady, setCamReady] = useState(false);
  const [camErr, setCamErr] = useState("");
  const [label, setLabel] = useState("");
  const [engaged, setEngaged] = useState(false);
  const [hold, setHold] = useState<{ p: number; x: number; y: number } | null>(null);
  const [hands, setHands] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const gesture = useRef<HandGesture>({ status: "searching" });
  const holdStart = useRef<number | null>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const captureRef = useRef(onCapture);
  captureRef.current = onCapture;

  // reset gesture state whenever the job changes
  useEffect(() => { gesture.current = { status: "searching" }; holdStart.current = null; setHold(null); setEngaged(false); }, [mode]);

  // the mini camera: front-facing, mirrored like a selfie
  useEffect(() => {
    if (!on || !video) return;
    let dead = false, s: MediaStream | null = null;
    setCamErr("");
    setCamReady(false);
    openCamera("user").then((st) => {
      if (dead) { stopStream(st); return; }
      s = st;
      video.srcObject = st;
      video.play().then(() => !dead && setCamReady(true)).catch(() => setCamErr("The camera preview couldn't play."));
    }, (e) => !dead && setCamErr((e as Error).message));
    return () => { dead = true; stopStream(s); video.srcObject = null; setCamReady(false); };
  }, [on, video]);

  const { status, error } = useHandTracker(camReady ? video : null, on && camReady, (lm, w, h, ts) => {
    setHands(lm.length);
    const m = modeRef.current;
    if (m === "capture") {
      const best = lm.map((l) => pinchOf(l, w / h)).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => a.pinch - b.pinch)[0];
      const pinching = !!best && best.pinch <= (holdStart.current === null ? PINCH_ON : PINCH_OFF);
      if (canvas.current) drawHandLandmarks(canvas.current, w, h, lm, pinching);
      setEngaged(pinching);
      if (!pinching) { holdStart.current = null; setHold(null); setLabel(best ? "Pinch and hold" : "Show your hand"); return; }
      if (holdStart.current === null) holdStart.current = ts;
      const p = Math.min(1, (ts - holdStart.current) / HOLD_MS);
      setHold({ p, x: best.x, y: best.y });
      setLabel(p >= 1 ? "Captured" : "Hold it…");
      if (p >= 1) { holdStart.current = null; setHold(null); captureRef.current(); }
      return;
    }
    const next = updateHandGesture(gesture.current, lm, w / h, ts);
    gesture.current = next.gesture;
    const active = next.gesture.status === "rotating" || isTwoHandActive(next.gesture);
    if (canvas.current) drawHandLandmarks(canvas.current, w, h, lm, active && m === "model");
    setEngaged(active && m === "model");
    setLabel(m === "model" ? GESTURE_LABEL[next.gesture.status] ?? "" : lm.length ? `${lm.length === 2 ? "Two hands" : "Hand"} detected` : "Show your hand");
    const c = controls.current;
    if (m !== "model" || !c) return;
    if (next.yaw || next.pitch) c.rotate(next.yaw, next.pitch);
    if (next.zoom) c.zoom(next.zoom);
    if (next.pan) c.pan(next.pan.x, next.pan.y);
  });

  const toggle = (v: boolean) => { setOn(v); writePref(v); };

  if (!on) {
    return (
      <button type="button" onClick={() => toggle(true)} aria-label="Turn on hand tracking" title="Hand tracking: control the scan and 3D model with your hands"
        className={`${DOCK} ${SPOT[mode]} group flex h-12 items-center gap-0 rounded-full px-3.5 text-[13px] text-text transition-colors duration-150 hover:gap-2 hover:bg-raise active:bg-line focus-visible:gap-2 ${RING}`}>
        <HandIcon />
        <span className="max-w-0 overflow-hidden whitespace-nowrap font-medium group-hover:max-w-[160px] group-focus-visible:max-w-[160px]">Hand tracking</span>
      </button>
    );
  }

  const problem = camErr || (status === "error" ? error : "");
  const text = problem || (!camReady ? "Starting camera…" : status === "loading" ? "Loading hand model…" : label || "Show your hand");

  return (
    <div role="region" aria-label="Hand tracking" className={`${DOCK} ${SPOT[mode]} w-[260px] overflow-hidden rounded-[14px]`}>
      <div className="flex items-center justify-between gap-2 py-1 pl-3 pr-1">
        <span className="flex items-center gap-2 text-[13px] font-medium">
          <span className={`h-2 w-2 rounded-full ${status === "tracking" ? (hands ? "bg-ok" : "bg-muted") : problem ? "bg-warn" : "bg-text/30"}`} />
          Hand tracking
          {status === "tracking" && <span className="num text-[12px] text-muted">{hands} {hands === 1 ? "hand" : "hands"}</span>}
        </span>
        <button type="button" onClick={() => toggle(false)} className={`h-9 rounded-lg px-2.5 text-[12px] text-muted transition-colors duration-150 hover:bg-raise hover:text-text active:bg-line max-md:h-11 ${RING}`}>Turn off</button>
      </div>
      <div className={`relative aspect-[4/3] bg-black ${engaged ? "outline outline-2 -outline-offset-2 outline-cu" : ""}`}>
        <video ref={setVideo} autoPlay muted playsInline className="absolute inset-0 h-full w-full -scale-x-100 object-cover" />
        <canvas ref={canvas} className="absolute inset-0 h-full w-full -scale-x-100 object-cover" />
        {hold && (
          <svg className="pointer-events-none absolute h-14 w-14 -translate-x-1/2 -translate-y-1/2" style={{ left: `${(1 - hold.x) * 100}%`, top: `${hold.y * 100}%` }} viewBox="0 0 64 64">
            <circle cx="32" cy="32" r="26" fill="rgb(23 23 23 / .35)" stroke="rgb(236 236 236 / .3)" strokeWidth="5" />
            <circle cx="32" cy="32" r="26" fill="none" stroke="#f0743e" strokeWidth="5" strokeLinecap="round"
              strokeDasharray={2 * Math.PI * 26} strokeDashoffset={2 * Math.PI * 26 * (1 - hold.p)} transform="rotate(-90 32 32)" />
          </svg>
        )}
        <span className={`absolute bottom-2 left-2 right-2 rounded-lg px-2 py-1 text-[12px] leading-snug ${problem ? "bg-shell/90 text-warn" : engaged ? "bg-cu text-shell" : "bg-shell/80 text-text/85"}`} aria-live="polite">{text}</span>
      </div>
      <p className="px-3 py-2 text-[12px] leading-4 text-muted">{problem ? "Camera works in Chrome or Edge at localhost, not inside an app's preview pane." : HINT[mode]}</p>
    </div>
  );
}

function HandIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-5 w-5 text-cu" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <path d="M5 8V3.5a1 1 0 0 1 2 0V7m0-3.5V2.5a1 1 0 0 1 2 0V7m0-3v-.5a1 1 0 0 1 2 0V8m0-2.5a1 1 0 0 1 2 0V10a4.5 4.5 0 0 1-4.5 4.5h-.6A4.5 4.5 0 0 1 4 12.3L2.6 9.8a1 1 0 0 1 1.7-1L5 10" />
    </svg>
  );
}
