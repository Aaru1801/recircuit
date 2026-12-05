import { useEffect, useRef, type MutableRefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { FACES } from "../layout";
import { FATE, type Fate, type Teardown } from "../teardown";
import { buildPart, contactShadow, skinPlate } from "./parts3d";

/*
  The scanned device as a 3D teardown. Each part is modelled from what Gemini reported (kind, colour,
  shape, material, size and place), the housing is an open tub, and the photographed face is laid on the
  model. Exploding lifts the parts apart layer by layer along the stack axis. Fate shows as a soft tint
  and coloured labels; "colour by fate" paints each part fully green / orange / yellow.
*/

/** Camera presets, relative to the device: iso is the default three-quarter view. */
export type ViewPreset = "iso" | "front" | "side" | "top";

/** Imperative camera moves, used by the hand controls and the viewer toolbar. */
export interface ModelControls {
  rotate: (yaw: number, pitch: number) => void;
  zoom: (logDelta: number) => void;
  pan: (dx: number, dy: number) => void;
  /** glide to a preset view */
  view: (preset: ViewPreset) => void;
  /** back to the starting view, distance and slow spin */
  reset: () => void;
}

interface Props {
  teardown: Teardown;
  explode: number;
  selected: string | null;
  show: Record<Fate, boolean>;
  coded?: boolean;
  /** show the photographed face on the model when the teardown has one (default true) */
  skin?: boolean;
  onPick: (id: string | null) => void;
  controlsRef?: MutableRefObject<ModelControls | null>;
}

type Tinted = { mat: THREE.MeshStandardMaterial; base: THREE.Color; opacity: number; clear: boolean };
type Item = {
  id: string; fate: Fate; fateColor: THREE.Color; group: THREE.Group; label: HTMLDivElement; text: HTMLSpanElement; tinted: Tinted[];
  base: THREE.Vector3; offset: THREE.Vector3; half: THREE.Vector3; opacity: number;
  /** label on screen: anchor, width, how far its text is moved to clear its neighbours and the canvas edge, and whether the name shows */
  sx: number; sy: number; lw: number; dx: number; dy: number; named: boolean;
};
const LABEL_H = 26; // a label's text box plus a little air, px
const NARROW = 520; // stages under this width (the phone layout) name only the hovered or selected part
const EDGE = 4; // labels keep this far inside the canvas, px
const byScreenY = (a: Item, b: Item) => a.sy - b.sy;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const PRESETS: ViewPreset[] = ["iso", "front", "side", "top"];

export function PartsModel3D(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    const el = host.current!;
    const { teardown } = live.current;
    // dev-only test hooks, e.g. #/app/scan?fixture=mac-mini&explode=1&view=side&fate=1&skin=0
    const q = import.meta.env.DEV ? new URLSearchParams(window.location.hash.split("?")[1] ?? "") : null;
    const devExplode = q?.has("explode") ? clamp(Number(q.get("explode")) || 0, 0, 1) : null;
    const devView = PRESETS.find((v) => v === q?.get("view")) ?? null;
    const devFate = q?.get("fate") === "1", devNoSkin = q?.get("skin") === "0";

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.cssText = "width:100%;height:100%;display:block";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = env.texture;
    scene.environmentIntensity = 0.75;
    const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(6, 10, 8); scene.add(key);
    const fill = new THREE.DirectionalLight(0x9db0ff, 0.5); fill.position.set(-8, 2, 6); scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffe2d0, 0.6); rim.position.set(-4, 6, -10); scene.add(rim);

    // scale so the longest side is 10 units
    const { w, h, d } = teardown.size;
    const k = 10 / Math.max(w, h, d);
    const dims = [w * k, h * k, d * k] as const;
    const maxDim = 10;
    const stack = teardown.stack;

    /* ---------- parts ---------- */
    const items: Item[] = [];
    const pickables: THREE.Object3D[] = [];
    const layers = Math.max(1, teardown.layers);
    const gap = layers > 1 ? clamp(1.3 / (layers - 1), 0.14, 0.4) * maxDim : 0;
    const perLayer = new Map<number, number>();
    teardown.parts.forEach((p) => perLayer.set(p.layer, (perLayer.get(p.layer) ?? 0) + 1));

    teardown.parts.forEach((p) => {
      const size: [number, number, number] = [Math.max(0.03, p.w * dims[0]), Math.max(0.03, p.h * dims[1]), Math.max(0.03, p.d * dims[2])];
      const group = buildPart(p, teardown, size, k);
      const base = new THREE.Vector3(p.x * dims[0], p.y * dims[1], p.z * dims[2]);
      group.position.copy(base);
      scene.add(group);
      group.traverse((o) => { if ((o as THREE.Mesh).isMesh) pickables.push(o); });

      // exploded: its layer along the stack axis; the tub also backs off so the internals clear its walls
      const offset = new THREE.Vector3();
      if ((perLayer.get(p.layer) ?? 0) > 1 && !p.hollow) offset.copy(base).multiplyScalar(0.2); // layer-mates drift apart a little
      offset.setComponent(stack, (p.layer - (layers - 1) / 2) * gap - (p.hollow ? p.open * 0.55 * size[stack] : 0));

      // every material in the part, so fate tint, dimming and selection can reach it
      const tinted: Tinted[] = [];
      const seen = new Set<THREE.Material>();
      group.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!m || seen.has(m) || !m.emissive) return;
        seen.add(m);
        m.emissive.set(FATE[p.fate].color);
        m.emissiveIntensity = 0.012;
        // faces of two parts in the same plane (an inset panel in a lid) would flicker: parts win over the tub, layer by layer
        if (!p.hollow) { m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -(1 + (p.layer % 2)); }
        tinted.push({ mat: m, base: m.color.clone(), opacity: m.opacity, clear: m.transparent });
      });

      const label = document.createElement("div");
      label.className = "part-label";
      label.style.setProperty("--c", FATE[p.fate].color);
      label.style.opacity = "0"; // hidden until the first frame places it, so labels never flash in the corner
      const dot = document.createElement("span"); dot.className = "pl-dot";
      const text = document.createElement("span"); text.className = "pl-text"; text.textContent = p.name;
      // full-contrast text on a solid chip, so a name reads over any part
      text.style.cssText = "color:var(--color-text);background:var(--color-well);transition:transform .18s ease-out,opacity .18s ease-out";
      label.append(dot, text);
      labels.current!.appendChild(label);
      items.push({ id: p.id, fate: p.fate, fateColor: new THREE.Color(FATE[p.fate].color), group, label, text, tinted, base, offset, half: new THREE.Vector3(...size).multiplyScalar(0.5), opacity: 1, sx: 0, sy: 0, lw: 0, dx: 0, dy: 0, named: true });
    });
    const byId = new Map(items.map((it) => [it.id, it]));
    let measure = true; // label widths are read on the first frame and after a resize, never per frame
    const shown: Item[] = [];

    /* ---------- photo skin ---------- */
    let skin: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
    let skinHost: Item | null = null;
    let skinTex: THREE.Texture | null = null;
    let force = true; // something changed outside the camera: redraw
    if (teardown.skin?.url) {
      const F = FACES[teardown.skin.face];
      // the outermost flush part that covers the face carries the photo; else the tub
      let best = -Infinity;
      teardown.parts.forEach((p, i) => {
        const c = [p.x, p.y, p.z], s = [p.w, p.h, p.d];
        const outer = c[F.n] * F.ns + s[F.n] / 2;
        if (outer > 0.47 && s[F.a] * s[F.b] >= 0.7 && outer > best) { best = outer; skinHost = items[i]; }
      });
      skinHost ??= items[teardown.parts.findIndex((p) => p.hollow)] ?? null;
      // a hair inside the face, so no photo edge shows past the cover's rounded corners
      const fw = dims[F.a] * 0.99, fh = dims[F.b] * 0.99;
      // the same corner radius buildPart gives the cover plate, clamped to half the short side of this face
      const r = Math.min(Math.min(fw, fh) / 2 * 0.999, F.n === stack ? Math.max(0.02, teardown.corner_mm * k) : Math.min(fw, fh) * 0.1);
      skinTex = new THREE.TextureLoader().load(teardown.skin.url, () => (force = true));
      skinTex.colorSpace = THREE.SRGBColorSpace;
      skinTex.anisotropy = 4;
      // the photo shows as the photo: unlit, no reflections, no tone mapping, so its colours match the picture taken
      const mat = new THREE.MeshBasicMaterial({ map: skinTex, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      skin = new THREE.Mesh(skinPlate(fw, fh, r), mat);
      const X = new THREE.Vector3().setComponent(F.a, F.as), Y = new THREE.Vector3().setComponent(F.b, -F.bs), N = new THREE.Vector3().setComponent(F.n, F.ns);
      skin.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, N));
      skin.position.copy(N).multiplyScalar(dims[F.n] / 2 + 0.3 * k); // 0.3 mm proud of the face
      if (skinHost) skin.position.sub((skinHost as Item).base);
      ((skinHost as Item | null)?.group ?? scene).add(skin);
    }

    /* ---------- camera ---------- */
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 500);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotateSpeed = 0.6;
    controls.minDistance = maxDim * 0.5;
    controls.maxDistance = maxDim * 14;

    // look across the stack axis (not down it) so the layers fan out on screen
    const iso = (stack === 2 ? new THREE.Vector3(0.95, 0.4, 1) : stack === 1 ? new THREE.Vector3(0.8, 0.6, 1) : new THREE.Vector3(1, 0.45, 0.95)).normalize();
    // if the photo is of the back or the left side, start on that side so the photo shows
    if (teardown.skin?.url) {
      const F = FACES[teardown.skin.face];
      if (F.n !== 1 && F.ns < 0) iso.setComponent(F.n, -iso.getComponent(F.n));
    }
    const viewDir: Record<ViewPreset, THREE.Vector3> = {
      iso,
      front: new THREE.Vector3(0, 0, 1),
      side: new THREE.Vector3(1, 0, 0),
      top: new THREE.Vector3(0, 1, 0.02).normalize(), // dead overhead has no "up" for the orbit
    };

    let e = devExplode ?? live.current.explode;
    let autoFit = true; // keep the whole model framed until the user zooms or pans
    let fly: THREE.Vector3 | null = null; // direction the camera is gliding to
    const bc = new THREE.Vector3(), bmin = new THREE.Vector3(), bmax = new THREE.Vector3(), off = new THREE.Vector3(), tmp = new THREE.Vector3();
    /** Centre (bc) and fit distance of everything at the current explode. */
    const fitDistance = () => {
      bmin.setScalar(Infinity); bmax.setScalar(-Infinity);
      for (const it of items) {
        tmp.copy(it.base).addScaledVector(it.offset, e);
        bmin.min(off.copy(tmp).sub(it.half)); bmax.max(off.copy(tmp).add(it.half));
      }
      if (!items.length) { bmin.set(-5, -5, -5); bmax.set(5, 5, 5); }
      bc.copy(bmin).add(bmax).multiplyScalar(0.5);
      const half = Math.min(camera.fov * Math.PI / 360, Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect));
      return (bmin.distanceTo(bmax) / 2 / Math.sin(half)) * 1.2; // margin for the toolbar and labels
    };
    const stopSpin = () => { controls.autoRotate = false; };
    const goTo = (preset: ViewPreset) => { stopSpin(); fly = viewDir[preset]; autoFit = true; force = true; };

    const sph = new THREE.Spherical();
    const api: ModelControls = {
      rotate: (yaw, pitch) => {
        stopSpin(); fly = null;
        off.copy(camera.position).sub(controls.target);
        sph.setFromVector3(off);
        sph.theta -= yaw;
        sph.phi = clamp(sph.phi - pitch, 0.15, Math.PI - 0.15);
        camera.position.copy(controls.target).add(off.setFromSpherical(sph));
      },
      zoom: (dz) => {
        stopSpin(); autoFit = false;
        off.copy(camera.position).sub(controls.target);
        camera.position.copy(controls.target).add(off.setLength(clamp(off.length() * Math.exp(-dz), controls.minDistance, controls.maxDistance)));
      },
      pan: (dx, dy) => {
        stopSpin(); autoFit = false;
        const hh = 2 * camera.position.distanceTo(controls.target) * Math.tan((camera.fov * Math.PI) / 360);
        off.set(-dx * hh * camera.aspect, dy * hh, 0).applyQuaternion(camera.quaternion);
        camera.position.add(off);
        controls.target.add(off);
      },
      view: goTo,
      reset: () => { goTo("iso"); controls.autoRotate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches; },
    };
    if (live.current.controlsRef) live.current.controlsRef.current = api;

    const shadow = contactShadow(maxDim * 0.75);
    scene.add(shadow);

    const resize = () => {
      const cw = el.clientWidth, ch = el.clientHeight;
      renderer.setSize(cw, ch, false);
      camera.aspect = cw / Math.max(1, ch);
      camera.updateProjectionMatrix();
      force = measure = true;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    // first frame: already framed, no glide
    camera.position.copy(viewDir[devView ?? "iso"]).multiplyScalar(fitDistance()).add(bc);
    controls.target.copy(bc);
    // the slow idle spin is decoration: skip it for people who asked for less motion
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    controls.autoRotate = !devView && !calm;

    /* ---------- pointer ---------- */
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let hovered: string | null = null;
    let down = { x: 0, y: 0 };
    let touches = 0;
    const hit = (ev: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const vis = pickables.filter((m) => { const it = byId.get(m.userData.id); return !!it && live.current.show[it.fate]; });
      return (ray.intersectObjects(vis, false)[0]?.object.userData.id as string) ?? null;
    };
    const onMove = (ev: PointerEvent) => {
      const now = hit(ev);
      if (now !== hovered) { hovered = now; force = true; renderer.domElement.style.cursor = hovered ? "pointer" : "grab"; }
    };
    const onDown = (ev: PointerEvent) => {
      down = { x: ev.clientX, y: ev.clientY };
      // a pan or a pinch is the user choosing their own framing
      if (++touches > 1 || ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey) autoFit = false;
    };
    const onUp = (ev: PointerEvent) => {
      touches = Math.max(0, touches - 1);
      if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 5) live.current.onPick(hit(ev));
    };
    const onCancel = () => { touches = 0; };
    const onWheel = () => { autoFit = false; stopSpin(); };
    const onStart = () => { stopSpin(); fly = null; };
    const dom = renderer.domElement;
    dom.addEventListener("pointermove", onMove);
    dom.addEventListener("pointerdown", onDown);
    dom.addEventListener("pointerup", onUp);
    dom.addEventListener("pointercancel", onCancel);
    dom.addEventListener("wheel", onWheel, { passive: true });
    controls.addEventListener("start", onStart);

    // nothing is drawn while the canvas is off screen or the tab is hidden
    let onScreen = true;
    const io = new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; force = true; });
    io.observe(el);

    /* ---------- frame loop: only draws when something changed ---------- */
    let raf = 0;
    let seen: { selected: string | null; show: Props["show"] | null; coded: boolean | null; skin: boolean | null; hovered: string | null } = { selected: null, show: null, coded: null, skin: null, hovered: null };
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!onScreen || document.hidden) return;
      const P = live.current;
      const target = devExplode ?? P.explode, coded = devFate || (P.coded ?? false), skinOn = P.skin !== false && !devNoSkin && !coded;
      let dirty = force;
      force = false;

      if (Math.abs(target - e) > 0.0005) { e += (target - e) * 0.1; dirty = true; } else if (e !== target) { e = target; dirty = true; }

      // "colour by fate": repaint once when the toggle changes
      if (seen.coded !== coded) {
        for (const it of items) for (const t of it.tinted) { t.mat.color.copy(t.base); if (coded) t.mat.color.lerp(it.fateColor, 0.85); }
        dirty = true;
      }
      if (dirty || seen.selected !== P.selected || seen.show !== P.show || seen.skin !== skinOn || seen.hovered !== hovered) {
        dirty = true;
        for (const it of items) {
          it.group.position.copy(it.base).addScaledVector(it.offset, e);
          const on = P.show[it.fate];
          const focus = P.selected === it.id || hovered === it.id;
          const dim = !on || (P.selected !== null && !focus);
          it.opacity = !on ? 0.06 : dim ? 0.3 : 1;
          for (const t of it.tinted) {
            t.mat.opacity = t.opacity * it.opacity;
            t.mat.transparent = t.clear || it.opacity < 1;
            t.mat.depthWrite = !dim;
            t.mat.emissiveIntensity = focus ? 0.45 : coded ? 0.16 : 0.012; // real colours stay real: only a trace of fate tint
          }
          it.label.dataset.focus = String(focus);
        }
        if (skin) {
          const o = skinHost ? (skinHost as Item).opacity : 1;
          skin.visible = skinOn && o > 0.1;
          skin.material.opacity = o;
          skin.material.transparent = o < 1;
          skin.material.depthWrite = o === 1;
        }
        seen = { selected: P.selected, show: P.show, coded, skin: skinOn, hovered };
      }

      // keep the model framed while it explodes, and glide to preset views
      const want = fitDistance();
      if (autoFit || fly) {
        off.copy(camera.position).sub(controls.target);
        const dist = off.length();
        off.divideScalar(dist || 1);
        if (fly) {
          if (off.dot(fly) < -0.98) off.x += 0.2; // straight through the model: nudge so the glide has a side to take
          off.lerp(fly, 0.14).normalize();
          if (off.dot(fly) > 0.99999) { off.copy(fly); fly = null; }
          dirty = true;
        }
        if (autoFit && (Math.abs(want - dist) > 0.002 || controls.target.distanceToSquared(bc) > 1e-6)) {
          controls.target.lerp(bc, 0.14);
          camera.position.copy(controls.target).addScaledVector(off, dist + (want - dist) * 0.14);
          dirty = true;
        } else if (dirty) camera.position.copy(controls.target).addScaledVector(off, dist);
      }
      if (controls.update()) dirty = true;
      if (!dirty) return;

      shadow.position.set(bc.x, bmin.y - maxDim * 0.06, bc.z);
      const cw = el.clientWidth, ch = el.clientHeight;
      const narrow = cw < NARROW;
      for (const it of items) {
        const focus = it.label.dataset.focus === "true";
        tmp.copy(it.group.position).project(camera);
        const visible = it.opacity > 0.1 && (e > 0.25 || focus) && tmp.z < 1;
        it.label.style.opacity = visible ? String(focus ? 1 : Math.min(1, (e - 0.25) * 2.5) * (it.opacity < 1 ? 0.35 : 1)) : "0";
        if (!visible) continue;
        it.sx = (tmp.x * 0.5 + 0.5) * cw; it.sy = (-tmp.y * 0.5 + 0.5) * ch;
        it.label.style.transform = `translate(${it.sx.toFixed(1)}px, ${it.sy.toFixed(1)}px)`;
        // a narrow stage has no room for every name: the rest keep only their dot
        const named = focus || !narrow;
        if (named !== it.named) { it.named = named; it.text.style.opacity = named ? "1" : "0"; }
        if (named) shown.push(it);
      }
      // labels that would sit on top of each other: top one stays, the ones below step down (the dot stays on its part);
      // one that would run off the right edge flips to the left of its dot, and none leaves the canvas
      if (measure && shown.length) { measure = false; for (const it of items) it.lw = it.label.offsetWidth + 6; }
      shown.sort(byScreenY);
      for (let i = 0; i < shown.length; i++) {
        const a = shown[i];
        let dx = 0, dy = 0;
        if (a.sx + a.lw > cw - EDGE) { dx = -(a.lw + 4); if (a.sx + dx < EDGE) dx = cw - EDGE - a.lw - a.sx; }
        dx = Math.round(dx);
        const ax = a.sx + dx;
        for (let j = 0; j < i; j++) {
          const b = shown[j], bx = b.sx + b.dx;
          if (ax < bx + b.lw && bx < ax + a.lw && a.sy + dy < b.sy + b.dy + LABEL_H) dy = b.sy + b.dy + LABEL_H - a.sy;
        }
        dy = Math.round(clamp(dy, EDGE + 14 - a.sy, ch - EDGE - 12 - a.sy));
        if (dx !== a.dx || dy !== a.dy) { a.dx = dx; a.dy = dy; a.text.style.transform = `translate(${dx}px, ${dy - 14}px)`; }
      }
      shown.length = 0;
      renderer.render(scene, camera);
    };
    fitDistance();
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      dom.removeEventListener("pointermove", onMove);
      dom.removeEventListener("pointerdown", onDown);
      dom.removeEventListener("pointerup", onUp);
      dom.removeEventListener("pointercancel", onCancel);
      dom.removeEventListener("wheel", onWheel);
      controls.removeEventListener("start", onStart);
      items.forEach((it) => it.label.remove());
      if (live.current.controlsRef?.current === api) live.current.controlsRef.current = null;
      // free everything this teardown put on the GPU
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
      });
      skinTex?.dispose();
      env.dispose();
      controls.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // browsers cap live WebGL contexts; every new scan would otherwise hold one until GC
      el.removeChild(dom);
    };
  }, [props.teardown]);

  return (
    <div className="relative h-full w-full">
      <div ref={host} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  );
}
