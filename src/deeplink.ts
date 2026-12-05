import { normalize, SAMPLE_TEARDOWNS, toJpeg, withPhoto, type Teardown } from "./teardown";

/*
  Deep links into the Scan page, read from the query after the hash route:
    #/app/scan?sample=phone                      a built-in sample (works everywhere; handy for demos)
    #/app/scan?fixture=iphone-x                  dev only: a saved Gemini answer from scripts/fixtures
    #/app/scan?fixture=iphone-x&photo=/_test/iphone-x.png   ...with the photo it came from, for the skin
    #/app/scan?photo=/_test/iphone-x.png         dev only: run a real scan on a same-origin image
  The dev-only links exist so the 3D model and the scan flow can be checked without a camera.
*/

const query = () => new URLSearchParams(window.location.hash.split("?")[1] ?? "");
const sameOrigin = (path: string | null): path is string => !!path && path.startsWith("/") && !path.startsWith("//");

async function dataUrl(path: string): Promise<string> {
  const blob = await (await fetch(path)).blob();
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

/** Dev only: a saved Gemini answer run through the real normalize + layout, optionally with its photo. */
export async function loadFixture(name: string, photoPath?: string | null): Promise<Teardown | null> {
  if (!import.meta.env.DEV || !/^[a-z0-9-]+$/.test(name)) return null;
  try {
    const f = (await (await fetch(`/scripts/fixtures/${name}.json`)).json()) as { teardown: unknown; model?: string; imageAspect?: number };
    if (!sameOrigin(photoPath ?? null)) return normalize(f.teardown, "gemini", f.model, f.imageAspect ?? null);
    const photo = await toJpeg(await dataUrl(photoPath!));
    return withPhoto(normalize(f.teardown, "gemini", f.model, photo.aspect), photo, f.teardown);
  } catch {
    return null;
  }
}

/** The teardown a link asks to open, if any. Called once before the app renders. */
export async function deepLinkTeardown(): Promise<Teardown | null> {
  const q = query();
  const sample = q.get("sample");
  if (sample === "phone" || sample === "mouse") return SAMPLE_TEARDOWNS[sample];
  const fixture = q.get("fixture");
  return fixture ? loadFixture(fixture, q.get("photo")) : null;
}

/** Dev only: the photo a link asks to scan for real, as a data URL. The Scan page calls this once on mount. */
export async function deepLinkPhoto(): Promise<string | null> {
  const q = query();
  if (!import.meta.env.DEV || q.get("fixture") || !sameOrigin(q.get("photo"))) return null;
  try { return await dataUrl(q.get("photo")!); } catch { return null; }
}
