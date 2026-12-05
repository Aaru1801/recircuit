import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { PartsModel3D, type ModelControls, type ViewPreset } from "../components/PartsModel3D";
import { DeviceFigure } from "../components/Figures";
import { HandDock } from "../hands/HandDock";
import { Button, Icon, IconButton, Progress, Segmented } from "../components/ui";
import { openCamera, stopStream } from "../camera";
import { deepLinkPhoto } from "../deeplink";
import { useStore } from "../store";
import { analyzePhoto, FATE, fmtMm, SAMPLE_TEARDOWNS, TeardownError, type Fate, type ScanProgress, type TPart } from "../teardown";
import "./scan.css";

type Stage = "empty" | "camera" | "analyzing" | "result";
type Grouping = "layer" | "fate";
const FATES: Fate[] = ["reuse", "recycle", "hazardous"];
const VIEWS: ViewPreset[] = ["iso", "front", "side", "top"];
const STEPS: { stage: ScanProgress["stage"]; label: string }[] = [
  { stage: "upload", label: "Preparing the photo" },
  { stage: "identify", label: "Identifying the device" },
  { stage: "parts", label: "Listing the parts" },
  { stage: "layout", label: "Building the 3D model" },
];
const EXPLODED = 0.6;

const tone = (f: Fate) => ({ "--c": FATE[f].color }) as CSSProperties;
const kindLabel = (k: string) => k.replace(/_/g, " ");
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function Scan() {
  const { s, setTeardown } = useStore();
  const td = s.teardown;
  const [stage, setStage] = useState<Stage>(td ? "result" : "empty");
  const [photo, setPhoto] = useState<string | null>(null);
  const [showPhoto, setShowPhoto] = useState(false); // the original photo instead of the model
  const [err, setErr] = useState<{ msg: string; code?: string } | null>(null);
  const [explode, setExplode] = useState(0.55);
  const [sel, setSel] = useState<string | null>(null);
  const [show, setShow] = useState<Record<Fate, boolean>>({ reuse: true, recycle: true, hazardous: true });
  const [coded, setCoded] = useState(false); // real colours by default; switch to paint by fate
  const [skin, setSkin] = useState(true);
  const [preset, setPreset] = useState<ViewPreset>("iso");
  const [grouping, setGrouping] = useState<Grouping>("layer");
  const [progress, setProgress] = useState<ScanProgress>({ stage: "upload" });
  const [elapsed, setElapsed] = useState(0);
  const [over, setOver] = useState(false); // a file is being dragged over the stage
  const stream = useRef<MediaStream | null>(null);
  const abort = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  // the toolbar and the docked hand camera both drive the 3D model through this
  const modelControls = useRef<ModelControls | null>(null);

  const busy = stage === "analyzing";
  const hasResult = stage === "result" && !!td;

  // seconds counter while Gemini works (busy models can take 30 s or more)
  useEffect(() => {
    if (!busy) return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const stopCam = () => { stopStream(stream.current); stream.current = null; };
  useEffect(() => () => { stopCam(); abort.current?.abort(); }, []);
  const bindVideo = (el: HTMLVideoElement | null) => {
    if (el && stream.current && el.srcObject !== stream.current) { el.srcObject = stream.current; el.play().catch(() => {}); }
    if (el !== videoEl) setVideoEl(el);
  };

  const startCam = async () => {
    setErr(null);
    try {
      stopCam();
      stream.current = await openCamera("environment");
      setStage("camera");
    } catch (e) { setErr({ msg: (e as Error).message, code: "camera" }); }
  };

  const analyze = async (dataUrl: string) => {
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    const back: Stage = s.teardown ? "result" : "empty";
    setPhoto(dataUrl);
    setErr(null);
    setSel(null);
    setProgress({ stage: "upload" });
    setStage("analyzing");
    try {
      // later updates may omit what earlier ones carried: keep the name and parts once known
      const t = await analyzePhoto(dataUrl, (p) => { if (abort.current === ctl) setProgress((prev) => ({ ...prev, ...p })); }, ctl.signal);
      if (abort.current !== ctl) return;
      if (!t.is_electronic || t.parts.length === 0) {
        setErr({ msg: `${t.name ? `Gemini saw "${t.name}", which isn't` : "That doesn't look like"} an electronic device. Try something with a circuit in it.`, code: "not_electronic" });
        setStage(back);
        return;
      }
      setTeardown(t);
      setShowPhoto(false);
      setStage("result");
    } catch (e) {
      if (abort.current !== ctl) return;
      const te = e as TeardownError;
      setStage(back);
      if (te.code === "cancelled") return; // the person asked for it: no message
      setErr(te.code === "no_key"
        ? { msg: "No Gemini key found. Add GEMINI_API_KEY to .env.local and restart the dev server.", code: "no_key" }
        : { msg: te.message || "The scan failed.", code: te.code ?? "unknown" });
    }
  };
  const cancel = () => abort.current?.abort();

  const capture = () => {
    const v = document.querySelector<HTMLVideoElement>("#scan-video");
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    stopCam();
    analyze(c.toDataURL("image/jpeg", 0.9));
  };

  const onFile = (f?: File | null) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) { setErr({ msg: "That file isn't an image. Use a JPEG, PNG or WebP photo.", code: "file" }); return; }
    stopCam();
    const r = new FileReader();
    r.onload = () => analyze(r.result as string);
    r.readAsDataURL(f);
  };

  const useSample = (d: "phone" | "mouse") => {
    stopCam();
    setErr(null); setSel(null); setPhoto(null); setShowPhoto(false);
    setTeardown(SAMPLE_TEARDOWNS[d]);
    setStage("result");
  };

  const scanAnother = () => {
    setSel(null); setErr(null); setPhoto(null); setShowPhoto(false);
    setTeardown(null);
    setStage("empty");
  };

  // dev only: a link can ask for a real scan of a same-origin image
  useEffect(() => {
    let live = true;
    deepLinkPhoto().then((u) => { if (live && u) analyze(u); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the parts in the order the list shows them, so Up/Down follow what's on screen
  const groups = useMemo(() => {
    if (!td) return [] as { key: string; title: string; hint: string; fate?: Fate; parts: TPart[] }[];
    if (grouping === "fate") {
      return FATES.map((f) => ({ key: f, title: FATE[f].label, hint: FATE[f].hint, fate: f, parts: td.parts.filter((p) => p.fate === f) })).filter((g) => g.parts.length);
    }
    const layers = [...new Set(td.parts.map((p) => p.layer))].sort((a, b) => a - b);
    return layers.map((l, i) => ({ key: `l${l}`, title: `Layer ${i + 1}`, hint: `of ${layers.length}`, parts: td.parts.filter((p) => p.layer === l) }));
  }, [td, grouping]);
  const ordered = useMemo(() => groups.flatMap((g) => g.parts), [groups]);

  const pickView = (v: ViewPreset) => { setPreset(v); setShowPhoto(false); modelControls.current?.view(v); };
  const toggleExplode = () => setExplode((x) => (x > 0.05 ? 0 : EXPLODED));

  // paste a photo from the clipboard, anywhere on the page
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (busy || typing(e.target)) return;
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === "file" && i.type.startsWith("image/"));
      if (item) { e.preventDefault(); onFile(item.getAsFile()); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  // keyboard: Esc, Up/Down, E, 1-4. Rebound every render so it always sees current state.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (e.key === "Escape") {
        if (busy) cancel();
        else if (stage === "camera") { stopCam(); setStage(td ? "result" : "empty"); }
        else if (sel) setSel(null);
        return;
      }
      if (!hasResult) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!ordered.length) return;
        e.preventDefault();
        const i = ordered.findIndex((p) => p.id === sel);
        const n = e.key === "ArrowDown" ? (i + 1) % ordered.length : (i <= 0 ? ordered.length - 1 : i - 1);
        setSel(ordered[n].id);
        document.getElementById(`part-${ordered[n].id}`)?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "e" || e.key === "E") toggleExplode();
      else if (/^[1-4]$/.test(e.key)) pickView(VIEWS[+e.key - 1]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const total = td?.parts.length ?? 0;
  const counts = (f: Fate) => td?.parts.filter((p) => p.fate === f).length ?? 0;
  const seen = td?.parts.filter((p) => p.placed === "photo").length ?? 0;
  const photoUrl = td?.photo?.url ?? photo;
  const hasSkin = !!td?.skin?.url;
  const stepAt = STEPS.findIndex((x) => x.stage === progress.stage);
  const canRetry = !!photo && !!err && !["no_key", "not_electronic", "camera", "file", "bad_image"].includes(err.code ?? "");

  const accuracy = !td ? ""
    : td.source === "sample" ? "A built-in sample: every position is an estimate, not a measurement."
    : `${td.view ? `The photo showed the ${td.view.face} face${td.view.headOn ? " straight on" : " at an angle"}. ` : ""}${seen === 0 ? "No part could be placed from the photo, so every position is estimated" : seen === total ? `All ${total} parts are placed from the photo` : `${seen} of ${total} parts are placed from the photo; the rest are estimated`}${seen === total ? "." : " from how this kind of device is built."}`;

  return (
    <div className="scan-page page-in grid grid-cols-[minmax(0,1fr)] lg:h-screen lg:grid-cols-[minmax(0,1fr)_420px]">
      <input ref={fileInput} type="file" accept="image/*" className="hidden" tabIndex={-1} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />

      {/* stage: dropzone, camera, the photo being read, then the 3D model */}
      <section
        aria-label="Viewer"
        className="scan-stage relative flex h-[56vh] min-h-[420px] min-w-0 flex-col overflow-hidden lg:h-auto lg:min-h-0"
        onDragOver={(e) => { if (busy) return; e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) onFile(e.dataTransfer.files?.[0]); }}
      >
        {hasResult && td && (
          <div className="scan-bar" role="toolbar" aria-label="Model view">
            <Segmented label="View" value={preset} onChange={pickView} options={VIEWS.map((v) => ({ value: v, label: v === "iso" ? "3D" : v[0].toUpperCase() + v.slice(1) }))} />
            <span className="scan-sep" aria-hidden />
            <button type="button" className="scan-toggle" aria-pressed={explode > 0.05} onClick={toggleExplode} title="Explode or assemble (E)" aria-label="Explode">
              <Icon name="layers" /><span className="scan-lbl">Explode</span>
            </button>
            <input type="range" className="ink-range scan-range" min={0} max={100} value={Math.round(explode * 100)} style={{ "--fill": `${explode * 100}%` } as CSSProperties}
              onChange={(e) => setExplode(+e.target.value / 100)} aria-label="Explode amount" aria-valuetext={`${Math.round(explode * 100)}%`} />
            <span className="scan-pct num w-9 text-right text-[12px] text-muted">{Math.round(explode * 100)}%</span>
            <span className="scan-sep" aria-hidden />
            <Segmented label="Part colours" value={coded ? "fate" : "real"} onChange={(v) => setCoded(v === "fate")} options={[{ value: "real", label: "Real colours" }, { value: "fate", label: "By fate" }]} />
            {hasSkin && (
              <button type="button" className="scan-toggle" aria-pressed={skin} onClick={() => setSkin(!skin)} title="Show the photographed face on the model" aria-label="Photo skin">
                <Icon name="photo" /><span className="scan-lbl scan-lbl-photo">Photo skin</span>
              </button>
            )}
            {photoUrl && (
              <button type="button" className="scan-toggle" aria-pressed={showPhoto} onClick={() => setShowPhoto(!showPhoto)} title="Compare with the original photo" aria-label="Original photo">
                <Icon name="eye" /><span className="scan-lbl scan-lbl-photo">Original</span>
              </button>
            )}
            <IconButton icon="refresh" label="Reset view" onClick={() => { setPreset("iso"); setShowPhoto(false); modelControls.current?.reset(); }} />
          </div>
        )}

        <div className="relative min-h-0 flex-1">
          <HandDock mode={stage === "camera" ? "capture" : hasResult && !showPhoto ? "model" : "idle"} controls={modelControls} onCapture={capture} />
          {stage === "empty" && (
            <div className="absolute inset-4 flex flex-col items-center justify-center overflow-y-auto px-4 py-6 text-center dropzone sm:inset-6" data-over={over}>
              <DeviceFigure className="w-[min(240px,52vw)] text-muted max-[768px]:w-[150px]" />
              <h1 className="mt-6 max-w-lg text-[clamp(24px,3vw,34px)] font-semibold leading-[1.12] tracking-[-0.025em]">Photograph a device to take it apart</h1>
              <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted">Drop a photo here, paste one from the clipboard, or use the camera. A phone, a mouse, a router, a remote.</p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                <Button onClick={() => fileInput.current?.click()}><Icon name="upload" />Upload a photo</Button>
                <Button variant="secondary" onClick={startCam}><Icon name="camera" />Use camera</Button>
              </div>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-[13px] text-muted">
                <span>No device handy?</span>
                {(["phone", "mouse"] as const).map((d) => (
                  <Button key={d} variant="secondary" size="sm" onClick={() => useSample(d)}>
                    <Icon name={d} />{d === "phone" ? "Sample phone" : "Sample mouse"}
                  </Button>
                ))}
              </div>
              <p className="mt-6 flex max-w-md items-start gap-2 text-left text-[13px] leading-relaxed text-muted max-sm:pr-14">
                <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
                <span>A straight-on photo of one face gives the most accurate model, because that face is mapped onto the model.</span>
              </p>
            </div>
          )}

          {stage === "camera" && (
            <>
              <video id="scan-video" ref={bindVideo} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
              <div className="pointer-events-none absolute inset-[12%]" aria-hidden>
                {["left-0 top-0 border-l-2 border-t-2 rounded-tl-[20px]", "right-0 top-0 border-r-2 border-t-2 rounded-tr-[20px]", "bottom-0 left-0 border-b-2 border-l-2 rounded-bl-[20px]", "bottom-0 right-0 border-b-2 border-r-2 rounded-br-[20px]"].map((c) => (
                  <span key={c} className={`absolute h-10 w-10 border-white/80 ${c}`} />
                ))}
              </div>
              <div className="absolute inset-x-0 bottom-6 flex justify-center px-4">
                <div className="flex items-center gap-3 rounded-full border border-line bg-shell/90 py-2 pl-2 pr-2">
                  <button type="button" onClick={capture} aria-label="Take the photo" className="grid h-12 w-12 place-items-center rounded-full bg-ink transition-transform duration-150 active:scale-90">
                    <span className="h-9 w-9 rounded-full border-2 border-shell" />
                  </button>
                  <span className="text-[13px] text-text">Fill the frame with one face</span>
                  <Button size="sm" variant="ghost" onClick={() => { stopCam(); setStage(td ? "result" : "empty"); }}>Cancel</Button>
                </div>
              </div>
            </>
          )}

          {busy && photo && <img src={photo} alt="The photo being scanned" className="absolute inset-0 h-full w-full object-contain p-6 sm:p-10" />}

          {hasResult && td && (
            showPhoto && photoUrl
              ? <img src={photoUrl} alt={`Your photo of the ${td.name}`} className="absolute inset-0 h-full w-full object-contain p-6 sm:p-10" />
              : <div className="absolute inset-0"><PartsModel3D teardown={td} explode={explode} selected={sel} show={show} coded={coded} skin={skin} onPick={setSel} controlsRef={modelControls} /></div>
          )}

          {hasResult && !showPhoto && (
            <p className="pointer-events-none absolute bottom-4 left-4 right-20 hidden text-[12px] leading-5 text-muted lg:block">
              Drag to turn, scroll to zoom. Keys: <span className="num">1–4</span> views, <span className="num">E</span> explode, <span className="num">↑ ↓</span> parts, <span className="num">Esc</span> deselect.
            </p>
          )}

          {err && (
            <div role="alert" className="fade-up absolute left-1/2 top-4 z-10 flex w-[min(520px,calc(100%-32px))] -translate-x-1/2 gap-3 rounded-[14px] border border-line bg-shell p-4">
              <Icon name="warn" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] leading-relaxed text-text">{err.msg}</p>
                {err.code === "no_key" && <p className="mt-1 text-[13px] text-muted">The two samples work without a key.</p>}
                {canRetry && <div className="mt-3"><Button size="sm" variant="secondary" onClick={() => analyze(photo!)}><Icon name="refresh" />Retry</Button></div>}
              </div>
              <IconButton icon="close" label="Dismiss" onClick={() => setErr(null)} />
            </div>
          )}
        </div>
      </section>

      {/* deck: what it is, how sure, and every part */}
      <aside aria-label="Scan details" className="flex min-h-0 min-w-0 flex-col border-t border-line bg-shell lg:h-screen lg:border-l lg:border-t-0">
        {busy ? (
          <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-6" aria-live="polite">
            <div>
              <p className="label">Scanning</p>
              <h2 className="mt-1 text-[22px] font-semibold leading-tight tracking-[-0.02em]">{progress.name ?? "Reading the photo"}</h2>
              {progress.model_guess && <p className="num mt-1 text-[13px] text-muted">{progress.model_guess}</p>}
            </div>
            <Progress value={(Math.max(0, stepAt) + 0.5) / STEPS.length} label="Scan progress" />
            <ol className="scan-steps">
              {STEPS.map((x, i) => (
                <li key={x.stage} data-state={i < stepAt ? "done" : i === stepAt ? "now" : "next"}>
                  <span className="tick" aria-hidden>{i < stepAt && <Icon name="check" className="h-3 w-3" />}</span>
                  {x.label}
                </li>
              ))}
            </ol>
            {!!progress.parts?.length && (
              <div>
                <p className="label"><span className="num">{progress.parts.length}</span> {progress.parts.length === 1 ? "part" : "parts"} so far</p>
                <ul className="mt-2 flex flex-wrap gap-1.5" aria-live="off">
                  {progress.parts.map((n, i) => <li key={`${n}-${i}`} className="chip fade-up bg-raise text-text/80">{n}</li>)}
                </ul>
              </div>
            )}
            <div className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-4">
              <p className="text-[13px] text-muted" aria-live="off">
                <span className="num text-text">{elapsed} s</span>
                {progress.model && <> · <span className="num">{progress.model}</span></>}
                {elapsed >= 20 && !progress.model && <> · busy models can take a while</>}
              </p>
              <Button size="sm" variant="secondary" onClick={cancel}><Icon name="stop" />Cancel</Button>
            </div>
          </div>
        ) : !td ? (
          <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-6">
            <div>
              <h2 className="text-[18px] font-semibold tracking-[-0.01em]">What a scan gives you</h2>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">The device's name and size, a 3D model you can pull apart, and a verdict for every part.</p>
            </div>
            <ul className="scan-group">
              {FATES.map((f) => (
                <li key={f} className="scan-part flex items-center gap-3 px-3 py-3 text-[14px]">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: FATE[f].color }} />
                  <span className="w-[84px] shrink-0 font-medium">{FATE[f].label}</span>
                  <span className="text-[13px] text-muted">{FATE[f].hint}</span>
                </li>
              ))}
            </ul>
            <p className="text-[13px] leading-relaxed text-muted">Parts visible in the photo are placed where the photo shows them. Parts inside are estimated, and marked as such.</p>
            <div className="mt-auto border-t border-line pt-4">
              <Button size="sm" variant="secondary" href="#/app/place" arrow><Icon name="pin" />Drop-off map</Button>
            </div>
          </div>
        ) : (
          <>
            <div className="thin-scroll flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4 sm:p-6">
              {/* identity */}
              <header>
                <p className="label">{td.source === "sample" ? "Built-in sample" : "Identified"}{td.model && <> by <span className="num">{td.model}</span></>}</p>
                <h2 className="mt-1 text-[24px] font-semibold leading-tight tracking-[-0.02em]">{td.name}</h2>
                {td.model_guess && <p className="num mt-1 text-[13px] text-muted">{td.model_guess}</p>}
                <dl className="mt-4 grid grid-cols-[auto_auto_1fr] gap-x-6 gap-y-1">
                  <div>
                    <dt className="label">Confidence</dt>
                    <dd className="num mt-1 text-[22px] font-medium leading-none text-cu">{Math.round(td.confidence * 100)}<span className="ml-0.5 text-[13px]">%</span></dd>
                  </div>
                  <div>
                    <dt className="label">Parts</dt>
                    <dd className="num mt-1 text-[22px] font-medium leading-none">{total}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="label">Size, W × H × D</dt>
                    <dd className="num mt-1 truncate text-[15px] leading-[22px]">{fmtMm(td.size.w, td.size.h, td.size.d)}</dd>
                  </div>
                </dl>
                {td.evidence && td.source !== "sample" && <p className="mt-4 text-[13px] leading-relaxed text-text"><span className="text-muted">Identified by </span>{td.evidence}</p>}
                <p className="mt-2 text-[13px] leading-relaxed text-muted">{accuracy}</p>
              </header>

              {td.safety && (
                <p role="note" className="flex gap-3 rounded-[14px] border border-warn/30 bg-warn-soft p-3 text-[13px] leading-relaxed text-text">
                  <Icon name="warn" className="mt-0.5 h-4 w-4 shrink-0 text-warn" /><span>{td.safety}</span>
                </p>
              )}

              {/* fate summary doubles as the model filter */}
              <div>
                <p className="label mb-2">Where the parts go. Select one to hide it in the model.</p>
                <div className="scan-fates">
                  {FATES.map((f) => (
                    <button key={f} type="button" aria-pressed={show[f]} onClick={() => setShow({ ...show, [f]: !show[f] })} aria-label={`${FATE[f].label}: ${counts(f)} parts, ${show[f] ? "shown" : "hidden"}`}>
                      <span className="flex items-center gap-2 text-[12px] font-medium text-muted"><i className="h-2 w-2 rounded-full" style={{ background: FATE[f].color }} />{FATE[f].label}</span>
                      <span className="num text-[20px] font-medium leading-none">{counts(f)}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* parts */}
              <div>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="text-[15px] font-semibold">Parts</h3>
                  <Segmented value={grouping} onChange={setGrouping} options={[{ value: "layer", label: "By layer" }, { value: "fate", label: "By fate" }]} />
                </div>
                <div className="flex flex-col gap-4">
                  {groups.map((g) => (
                    <section key={g.key} aria-label={`${g.title} ${g.hint}`}>
                      <p className="mb-2 flex items-baseline gap-2 text-[12px] text-muted">
                        <span className="font-medium text-text">{g.title}</span>
                        <span>{g.hint}</span>
                        <span className="num ml-auto">{g.parts.length}</span>
                      </p>
                      <ul className="scan-group">
                        {g.parts.map((p) => {
                          const open = sel === p.id;
                          return (
                            <li key={p.id} id={`part-${p.id}`} className="scan-part">
                              <button type="button" className="scan-row" onClick={() => setSel(open ? null : p.id)} aria-expanded={open}>
                                <span className="scan-swatch" style={{ background: p.color ?? FATE[p.fate].color }} aria-hidden />
                                <span className="min-w-0 flex-1">
                                  <span className="flex items-center gap-2 text-[14px] leading-5">
                                    <span className="truncate">{p.name}</span>
                                    {p.placed === "photo" && <span title="Seen in the photo" className="inline-flex shrink-0 text-ok"><Icon name="eye" className="h-3.5 w-3.5" /><span className="sr-only">, seen in the photo</span></span>}
                                  </span>
                                  <span className="block truncate text-[12px] leading-4 text-muted">{kindLabel(p.kind)} · <span className="num">{fmtMm(p.mm.w, p.mm.h, p.mm.d)}</span></span>
                                </span>
                                <span className="scan-fate" style={tone(p.fate)}><i />{FATE[p.fate].label}</span>
                                <Icon name="chevron" className="chev h-3.5 w-3.5 shrink-0 text-muted" />
                              </button>
                              <div className="expand" data-open={open}>
                                <div>
                                  <dl className="scan-detail">
                                    <div><dt>Why {FATE[p.fate].label.toLowerCase()}</dt><dd>{p.why}</dd></div>
                                    {p.reuse_idea && p.reuse_idea !== "none" && <div><dt>Reuse idea</dt><dd>{p.reuse_idea}</dd></div>}
                                    {p.test && p.test !== "none" && <div><dt>How to test</dt><dd>{p.test}</dd></div>}
                                    {p.material && <div><dt>Material</dt><dd>{p.material}</dd></div>}
                                    <div><dt>Position</dt><dd>{p.placed === "photo" ? "Placed from the photo" : "Estimated"}, {p.where === "inside" ? "inside the device" : "visible from outside"}</dd></div>
                                  </dl>
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  ))}
                </div>
              </div>
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 sm:px-6">
              <Button size="sm" variant="secondary" onClick={scanAnother}><Icon name="scan" />Scan another</Button>
              <Button size="sm" href="#/app/place" arrow>Find a drop-off</Button>
            </footer>
          </>
        )}
      </aside>
    </div>
  );
}
