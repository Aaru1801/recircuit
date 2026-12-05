import { useEffect, useRef, useState, type CSSProperties } from "react";
import { PartsModel3D, type ModelControls } from "../components/PartsModel3D";
import { HandDock } from "../hands/HandDock";
import { Button, Icon, PageHead, Segmented } from "../components/ui";
import { openCamera, stopStream } from "../camera";
import { useStore } from "../store";
import { analyzePhoto, FATE, SAMPLE_TEARDOWNS, TeardownError, type Fate } from "../teardown";

type Stage = "empty" | "camera" | "analyzing" | "result";
const FATES: Fate[] = ["reuse", "recycle", "hazardous"];

export function Scan() {
  const { s, setTeardown } = useStore();
  const [stage, setStage] = useState<Stage>(s.teardown ? "result" : "empty");
  const [photo, setPhoto] = useState<string | null>(null);
  const [view, setView] = useState<"model" | "photo">("model");
  const [err, setErr] = useState<{ msg: string; code?: string } | null>(null);
  const [explode, setExplode] = useState(0.55);
  const [sel, setSel] = useState<string | null>(null);
  const [show, setShow] = useState<Record<Fate, boolean>>({ reuse: true, recycle: true, hazardous: true });
  const [coded, setCoded] = useState(false); // realistic materials by default; tap to paint by fate
  const stream = useRef<MediaStream | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [over, setOver] = useState(false); // a file is being dragged over the viewer
  const fileInput = useRef<HTMLInputElement>(null);
  const td = s.teardown;

  // seconds counter while Gemini works (busy models can take 30s+)
  useEffect(() => {
    if (stage !== "analyzing") return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [stage]);

  const stopCam = () => { stopStream(stream.current); stream.current = null; };
  useEffect(() => stopCam, []);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const bindVideo = (el: HTMLVideoElement | null) => {
    if (el && stream.current && el.srcObject !== stream.current) { el.srcObject = stream.current; el.play().catch(() => {}); }
    if (el !== videoEl) setVideoEl(el);
  };

  // the docked mini camera drives the 3D model through this
  const modelControls = useRef<ModelControls | null>(null);

  const startCam = async () => {
    setErr(null);
    try {
      stopCam();
      stream.current = await openCamera("environment");
      setStage("camera");
    } catch (e) { setErr({ msg: (e as Error).message, code: "camera" }); }
  };

  const analyze = async (dataUrl: string) => {
    setPhoto(dataUrl);
    setErr(null);
    setSel(null);
    setStage("analyzing");
    try {
      const t = await analyzePhoto(dataUrl);
      if (!t.is_electronic || t.parts.length === 0) {
        setErr({ msg: `That looks like ${t.name ? `a ${t.name.toLowerCase()}` : "something without electronics"}. Try a device with a circuit in it.`, code: "not_electronic" });
        setStage(td ? "result" : "empty");
        return;
      }
      setTeardown(t);
      setView("model");
      setStage("result");
    } catch (e) {
      const te = e as TeardownError;
      setErr({ msg: te.message, code: te.code });
      setStage(td ? "result" : "empty");
    }
  };

  const capture = () => {
    const v = document.querySelector<HTMLVideoElement>("#scan-video");
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    stopCam();
    analyze(c.toDataURL("image/jpeg", 0.9));
  };

  const onFile = (f?: File) => {
    if (!f) return;
    stopCam();
    const r = new FileReader();
    r.onload = () => analyze(r.result as string);
    r.readAsDataURL(f);
  };

  const useSample = (d: "phone" | "mouse") => {
    stopCam();
    setErr(null); setSel(null); setPhoto(null);
    setTeardown(SAMPLE_TEARDOWNS[d]);
    setView("model");
    setStage("result");
  };

  const counts = (f: Fate) => td?.parts.filter((p) => p.fate === f).length ?? 0;
  const part = td?.parts.find((p) => p.id === sel) ?? null;

  const busy = stage === "analyzing";
  const status =
    stage === "camera" ? { dot: "bg-ok via-on", t: "Live camera" }
    : busy ? { dot: "bg-cu via-on", t: `Gemini is looking · ${elapsed}s` }
    : stage === "result" ? { dot: "bg-cu", t: td?.source === "sample" ? "3D model · sample" : `3D model · ${td?.model ?? "Gemini"}` }
    : { dot: "bg-text/30", t: "Waiting for a device" };

  return (
    <div className="page-in">
      <HandDock mode={stage === "camera" ? "capture" : stage === "result" && view === "model" ? "model" : "idle"} controls={modelControls} onCapture={capture} />
      <input ref={fileInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
      <PageHead
        eyebrow="Step 1 · Scan & identify"
        title={<>Show us anything with <em className="text-gradient">a circuit in it.</em></>}
        sub="Point your camera at an old device. Gemini identifies it and takes it apart into a 3D model, coloured by what to reuse, recycle, or handle with care."
        aside={
          <div className="hidden items-center gap-2 rounded-full bg-text/[0.04] py-1 pl-4 pr-1 sm:flex text-[13px] text-text/60 ring-1 ring-inset ring-text/[0.08]">
            <span className="hidden md:inline">No device handy?</span>
            <Button size="sm" variant="secondary" className="!rounded-full" onClick={() => useSample("phone")}><Icon name="phone" className="h-3.5 w-3.5" />Sample phone</Button>
            <Button size="sm" variant="secondary" className="!rounded-full" onClick={() => useSample("mouse")}><Icon name="mouse" className="h-3.5 w-3.5" />Sample mouse</Button>
          </div>
        }
      />

      <div className="mt-10 grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(360px,1fr)]">
        {/* left: camera → analysis → 3D */}
        <section
          className="panel flex flex-col overflow-hidden"
          onDragOver={(e) => { if (busy) return; e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) onFile(e.dataTransfer.files?.[0]); }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-text/[0.07] px-4 py-3">
            {stage === "result" && photo ? (
              <Segmented value={view} onChange={setView} options={[{ value: "model", label: "3D model" }, { value: "photo", label: "Your photo" }]} />
            ) : (
              <span className="flex items-center gap-2.5 text-[13px] text-text/75">
                <span className={`h-2 w-2 rounded-full ${status.dot}`} />
                {status.t}
              </span>
            )}
            <div className="flex items-center gap-2">
              {stage === "camera" ? (
                <>
                  <Button size="sm" variant="ghost" onClick={() => { stopCam(); setStage(td ? "result" : "empty"); }}>Cancel</Button>
                  <Button size="sm" onClick={capture}><Icon name="scan" className="h-3.5 w-3.5" />Capture</Button>
                </>
              ) : stage !== "empty" && (
                <>
                  <Button size="sm" variant="secondary" onClick={startCam} disabled={busy}><Icon name="camera" className="h-3.5 w-3.5" />{stage === "result" ? "Scan another" : "Camera"}</Button>
                  <Button size="sm" variant="secondary" onClick={() => fileInput.current?.click()} disabled={busy}><Icon name="upload" className="h-3.5 w-3.5" />Upload</Button>
                </>
              )}
            </div>
          </div>

          <div className="relative min-h-[600px] flex-1">
            {stage === "empty" && (
              <div className="absolute inset-4 flex flex-col items-center justify-center px-6 text-center dropzone" data-over={over}>
                <div className="relative grid h-20 w-20 place-items-center rounded-2xl bg-cu/10 text-cu ring-1 ring-inset ring-cu/25">
                  <Icon name="scan" className="h-9 w-9" />
                  <span className="absolute -inset-3 rounded-[22px] border border-cu/10" />
                </div>
                <h2 className="mt-7 font-display text-[40px] leading-none">Show a device</h2>
                <p className="mt-3 max-w-sm text-[14px] leading-relaxed text-text/60">A phone, a mouse, a router, a controller, a remote: anything electronic. Whole device in frame, good light.</p>
                <div className="mt-7 flex flex-wrap justify-center gap-2.5">
                  <Button size="lg" onClick={startCam}><Icon name="camera" />Use camera</Button>
                  <Button size="lg" variant="secondary" onClick={() => fileInput.current?.click()}><Icon name="upload" />Upload a photo</Button>
                </div>
                <p className="mt-4 text-[12px] text-text/45">or drop an image anywhere here</p>

                <div className="mt-10 flex w-full max-w-md items-center gap-3 text-[11px] uppercase tracking-[0.14em] text-text/40">
                  <span className="h-px flex-1 bg-text/10" />try a sample<span className="h-px flex-1 bg-text/10" />
                </div>
                <div className="mt-4 grid w-full max-w-md grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {([["phone", "Old smartphone", "8 parts · battery inside"], ["mouse", "Wired mouse", "Switches, sensor, cable"]] as const).map(([d, t, sub]) => (
                    <button key={d} type="button" onClick={() => useSample(d)}
                      className="group flex items-center gap-3 rounded-xl bg-text/[0.03] p-3 text-left ring-1 ring-inset ring-text/10 transition-all hover:bg-text/[0.06] hover:ring-cu/40">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-raise text-text/80 ring-1 ring-inset ring-text/10 group-hover:text-cu"><Icon name={d} className="h-5 w-5" /></span>
                      <span className="min-w-0">
                        <span className="block text-[14px] font-medium">{t}</span>
                        <span className="block truncate text-[12px] text-text/50">{sub}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {stage === "camera" && (
              <>
                <video id="scan-video" ref={bindVideo} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
                <div className="pointer-events-none absolute inset-[12%] rounded-3xl">
                  {["left-0 top-0 border-l-2 border-t-2 rounded-tl-3xl", "right-0 top-0 border-r-2 border-t-2 rounded-tr-3xl", "bottom-0 left-0 border-b-2 border-l-2 rounded-bl-3xl", "bottom-0 right-0 border-b-2 border-r-2 rounded-br-3xl"].map((c) => (
                    <span key={c} className={`absolute h-10 w-10 border-white/80 ${c}`} />
                  ))}
                </div>
                <div className="absolute inset-x-0 bottom-6 flex flex-col items-center gap-3">
                  <button type="button" onClick={capture} aria-label="Capture"
                    className="grid h-16 w-16 place-items-center rounded-full bg-white/15 ring-4 ring-white/70 backdrop-blur transition-transform active:scale-90">
                    <span className="h-11 w-11 rounded-full bg-white" />
                  </button>
                  <span className="rounded-full bg-shell/80 px-3.5 py-1.5 text-[12px] text-text/75 backdrop-blur">Tap to capture, or pinch and hold in the hand camera</span>
                </div>
              </>
            )}

            {busy && photo && (
              <>
                <img src={photo} alt="Your device" className="absolute inset-0 h-full w-full object-contain p-8 opacity-60" />
                <div className="scan-loop pointer-events-none absolute inset-x-8 top-0 h-full">
                  <div className="h-px w-full bg-gradient-to-r from-transparent via-cu to-transparent shadow-[0_0_18px_2px_rgb(217_140_95/0.6)]" />
                </div>
                <div className="absolute inset-x-0 bottom-6 flex justify-center px-4">
                  <span className="flex items-center gap-2.5 rounded-full bg-shell/85 px-4 py-2 text-[13px] text-text/80 ring-1 ring-inset ring-text/10 backdrop-blur">
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-cu border-t-transparent" />
                    Taking it apart… <span className="font-mono text-text/50">{elapsed}s</span>
                    {elapsed > 20 && <span className="text-text/50">· busy, trying a backup model</span>}
                  </span>
                </div>
              </>
            )}

            {stage === "result" && td && (
              view === "photo" && photo ? (
                <img src={photo} alt="Your device" className="absolute inset-0 h-full w-full object-contain p-8" />
              ) : (
                <>
                  <div className="absolute inset-0"><PartsModel3D teardown={td} explode={explode} selected={sel} show={show} coded={coded} onPick={setSel} controlsRef={modelControls} /></div>
                  <span className="pointer-events-none absolute left-4 top-4 rounded-full bg-shell/70 px-3 py-1 text-[11px] text-text/55 ring-1 ring-inset ring-text/10 backdrop-blur">Drag to turn · scroll to zoom · click a part</span>
                  <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-shell/80 px-4 py-3 ring-1 ring-inset ring-text/10 backdrop-blur-xl">
                    <label className="flex min-w-[140px] flex-1 items-center gap-3 text-[13px] text-text/70">
                      Explode
                      <input type="range" min={0} max={100} value={explode * 100} onChange={(e) => setExplode(+e.target.value / 100)} />
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {FATES.map((f) => (
                        <button key={f} type="button" onClick={() => setShow({ ...show, [f]: !show[f] })} aria-pressed={show[f]}
                          className={`flex h-8 items-center gap-2 rounded-full px-3 text-[12px] ring-1 ring-inset transition-all ${show[f] ? "bg-text/[0.06] text-text ring-text/15" : "text-text/40 ring-text/[0.08] line-through decoration-text/30"}`}>
                          <span className="h-2 w-2 rounded-full" style={{ background: FATE[f].color, opacity: show[f] ? 1 : 0.4 }} />
                          {FATE[f].label} <span className="font-mono text-text/50">{counts(f)}</span>
                        </button>
                      ))}
                    </div>
                    <Segmented value={coded ? "fate" : "real"} onChange={(v) => setCoded(v === "fate")} options={[{ value: "real", label: "Realistic" }, { value: "fate", label: "By fate" }]} />
                  </div>
                </>
              )
            )}

            {err && (
              <div className="rise absolute inset-x-4 top-4 z-10 flex gap-3 rounded-xl bg-shell/95 p-4 ring-1 ring-inset ring-warn/30 backdrop-blur">
                <Icon name="warn" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                <div className="flex-1">
                  <p className="text-[13px] leading-relaxed text-warn">{err.msg}</p>
                  {err.code === "no_key" && <p className="mt-1 text-[12px] text-text/55">Meanwhile, the sample phone and mouse show exactly how it works.</p>}
                  {photo && err.code !== "no_key" && err.code !== "not_electronic" && <div className="mt-2"><Button size="sm" variant="secondary" onClick={() => analyze(photo)}>Try again</Button></div>}
                </div>
                <button type="button" onClick={() => setErr(null)} aria-label="Dismiss" className="h-6 w-6 shrink-0 rounded-md text-text/50 hover:bg-text/10 hover:text-text"><Icon name="close" className="mx-auto h-3.5 w-3.5" /></button>
              </div>
            )}
          </div>
        </section>

        {/* right: what it is, and every part */}
        <section className="panel flex max-h-[820px] flex-col overflow-hidden">
          {busy ? (
            <div className="space-y-4 p-6">
              <div className="flex items-center gap-2 font-mono text-[12px] text-cu"><span className="h-1.5 w-1.5 rounded-full bg-cu via-on" />analyzing your photo</div>
              <div className="h-9 w-2/3 animate-pulse rounded-lg bg-text/[0.07]" />
              <div className="h-4 w-full animate-pulse rounded bg-text/[0.05]" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-text/[0.05]" />
              <div className="grid grid-cols-3 gap-2 pt-2">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-text/[0.05]" />)}</div>
              {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-11 animate-pulse rounded-lg bg-text/[0.04]" />)}
            </div>
          ) : !td ? (
            <div className="flex flex-1 flex-col p-7">
              <h2 className="font-display text-[32px] leading-tight">How it works</h2>
              <ol className="relative mt-6 space-y-7">
                <span className="absolute bottom-3 left-[13px] top-3 w-px bg-gradient-to-b from-cu/60 via-text/10 to-transparent" />
                {[
                  ["Show it", "Camera or photo. Any electronic device works."],
                  ["Gemini takes it apart", "It names the device and lists the parts you can see and the ones almost certainly inside."],
                  ["See every part in 3D", "Each part is sorted by what should happen to it next."],
                ].map(([t, b], i) => (
                  <li key={t} className="relative flex gap-4">
                    <span className="relative grid h-7 w-7 shrink-0 place-items-center rounded-full bg-shell font-mono text-[11px] text-cu ring-1 ring-inset ring-cu/40">{i + 1}</span>
                    <div className="pt-0.5"><div className="text-[15px] font-medium">{t}</div><p className="mt-1 text-[13px] leading-relaxed text-text/60">{b}</p></div>
                  </li>
                ))}
              </ol>
              <div className="mt-auto space-y-2 pt-8">
                {FATES.map((f) => (
                  <div key={f} className="fate-tile flex items-center gap-3 rounded-xl px-4 py-3" style={{ "--c": FATE[f].color } as CSSProperties}>
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: FATE[f].color, boxShadow: `0 0 12px ${FATE[f].color}` }} />
                    <span className="text-[14px] font-medium" style={{ color: FATE[f].color }}>{FATE[f].label}</span>
                    <span className="text-[13px] text-text/55">{FATE[f].hint}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="border-b border-text/[0.07] p-6">
                <div className="flex items-center justify-between gap-3">
                  <span className="rounded-full bg-text/[0.05] px-2.5 py-1 font-mono text-[11px] text-text/60 ring-1 ring-inset ring-text/10">
                    {td.source === "sample" ? "sample teardown" : `identified by ${td.model ?? "Gemini"}`}
                  </span>
                  <span className="flex items-center gap-2 text-[12px] text-text/60">
                    <span className="h-1.5 w-16 overflow-hidden rounded-full bg-text/10"><span className="block h-full rounded-full bg-cu" style={{ width: `${td.confidence * 100}%` }} /></span>
                    <span className="font-mono text-text/80">{Math.round(td.confidence * 100)}%</span> sure
                  </span>
                </div>
                <h2 className="mt-4 font-display text-[36px] leading-[1.05]">{td.name}</h2>
                {td.model_guess && <p className="mt-1 text-[13px] text-text/55">{td.model_guess}</p>}
                <p className="mt-3 text-[14px] leading-relaxed text-text/70">{td.summary}</p>
                <div className="mt-5 grid grid-cols-3 gap-2">
                  {FATES.map((f) => (
                    <div key={f} className="fate-tile rounded-xl px-3.5 py-3" style={{ "--c": FATE[f].color } as CSSProperties}>
                      <div className="font-display text-[32px] leading-none" style={{ color: FATE[f].color }}>{counts(f)}</div>
                      <div className="mt-1.5 text-[12px] text-text/65">{FATE[f].label}</div>
                    </div>
                  ))}
                </div>
                {td.safety && (
                  <p className="mt-4 flex gap-2.5 rounded-xl bg-warn/[0.07] px-3.5 py-3 text-[13px] leading-relaxed text-warn ring-1 ring-inset ring-warn/25">
                    <Icon name="warn" className="mt-0.5 h-4 w-4 shrink-0" />{td.safety}
                  </p>
                )}
              </div>

              <ul className="thin-scroll flex-1 overflow-y-auto">
                {FATES.filter((f) => counts(f) > 0).map((f) => (
                  <li key={f}>
                    <div className="sticky top-0 z-[1] flex items-center gap-2 border-b border-text/[0.07] bg-[#0f0f11]/95 px-6 py-2.5 text-[12px] backdrop-blur">
                      <span className="h-2 w-2 rounded-full" style={{ background: FATE[f].color }} />
                      <span className="font-medium" style={{ color: FATE[f].color }}>{FATE[f].label}</span>
                      <span className="text-text/50">· {FATE[f].hint}</span>
                    </div>
                    {td.parts.filter((p) => p.fate === f).map((p) => {
                      const open = sel === p.id;
                      return (
                        <div key={p.id} className="border-b border-text/[0.05]">
                          <button type="button" onClick={() => setSel(open ? null : p.id)} aria-expanded={open}
                            className={`flex w-full items-center gap-3 px-6 py-3 text-left transition-colors ${open ? "bg-text/[0.05]" : "hover:bg-text/[0.03]"}`}>
                            <span className="h-6 w-0.5 rounded-full transition-opacity" style={{ background: FATE[f].color, opacity: open ? 1 : 0.35 }} />
                            <span className="flex-1 text-[14px]">{p.name}</span>
                            <span className="rounded-full px-2 py-0.5 text-[11px] text-text/55 ring-1 ring-inset ring-text/10">{p.where === "inside" ? "inside" : "visible"}</span>
                            <Icon name="chevron" className="chev h-3.5 w-3.5 text-text/40" />
                          </button>
                          <div className="expand" data-open={open}>
                            <div>
                              <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-6 pb-4 pl-[38px] text-[13px] leading-relaxed">
                                <dt className="text-text/45">Why</dt><dd className="text-text/80">{p.why}</dd>
                                {p.material && <><dt className="text-text/45">Material</dt><dd className="text-text/80">{p.material}</dd></>}
                                {p.reuse_idea !== "none" && <><dt className="text-text/45">Reuse idea</dt><dd className="text-ok">{p.reuse_idea}</dd></>}
                                {p.test !== "none" && <><dt className="text-text/45">Check it</dt><dd className="text-text/80">{p.test}</dd></>}
                              </dl>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </li>
                ))}
              </ul>

              <div className="flex items-center justify-between gap-3 border-t border-text/[0.07] bg-shell/40 p-4">
                <span className="flex min-w-0 items-center gap-2 text-[12px] text-text/50"><Icon name="info" className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{part ? part.name : "Layout is an estimate, not a scan."}</span></span>
                <Button size="md" href="#/app/place" arrow><Icon name="pin" />Where to drop it off</Button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
