# ReCircuit

Point your camera at any old electronic device. Gemini identifies it and every part inside, a 3D exploded model shows what to **reuse** (green), **recycle** (orange) or handle as **hazardous** (yellow), and a map shows real drop-off locations around Oakville. Built for Hack the Ridge 2026.

## Run it

```bash
npm install
cp .env.example .env.local   # then paste your Gemini key after GEMINI_API_KEY=
npm run dev                  # http://localhost:5173
```

- The Gemini key is read by the dev server only (`server/teardown.ts`) and never sent to the browser. Never commit `.env.local`.
- Cameras only work on `localhost` or HTTPS. To scan with a phone on the same Wi-Fi: `npm run dev:phone` and open the `https://` Network address.
- Hand tracking (MediaPipe, on-device) runs from the mini camera docked in the corner of the Scan page.

## Where things are

| Path | What |
|---|---|
| `src/pages/Landing.tsx` | Home page: a 3D device that opens into layers, how it works, the drop-off map |
| `src/pages/Scan.tsx` | Camera / photo → Gemini (progress streams in) → 3D parts model |
| `src/components/PartsModel3D.tsx`, `parts3d.ts` | The 3D teardown: parts drawn by kind, colour and real size, a hollow housing, explode by layer, your photo on the model's face |
| `src/layout.ts` | Layout solver: places visible parts from the photo, keeps internals inside the housing, separates overlaps, sorts parts into layers |
| `src/teardown.ts` | Gemini's answer → `Teardown` (`normalize`), the scan client (`analyzePhoto`) and the two built-in samples |
| `server/teardown.ts` | `/api/teardown`: streams Gemini's answer as NDJSON; fastest model first, falls back when a model is busy or retired |
| `src/pages/Place.tsx`, `src/data.ts` | Drop-off map with sourced locations (Recycle My Electronics, Halton Region) |
| `src/components/Figures.tsx` | Isometric line figures ([Hairline](https://github.com/lucasmarkes/hairline)) |
| `src/hands/` | MediaPipe hand tracking: pinch to capture, pinch to rotate / zoom the model |
| `scripts/check-layout.ts`, `scripts/fixtures/` | Saved real Gemini answers and hostile inputs, run through the layout solver |

## Check it

```bash
npm run check:layout   # layout solver against the saved scans
npx tsc --noEmit
npm run build
```

## Links for demos and testing

- `#/app/scan?sample=phone` or `?sample=mouse`: a built-in sample, no key or network needed.
- Dev server only: `#/app/scan?fixture=iphone-x` opens a saved scan from `scripts/fixtures/`; add `&photo=/some-image.png` to show that photo on the model; `#/app/scan?photo=/some-image.png` alone runs a real scan on a same-origin image.
- Dev server only, on any of those: `&explode=1`, `&view=front|side|top|iso`, `&fate=1`, `&skin=0` set the model's first view.
