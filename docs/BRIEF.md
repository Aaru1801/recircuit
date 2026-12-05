# Original brief (verbatim)

> Amendment from the user (2026-12-05): **"we will use gemini ai studio api key"** — the vision-capable AI API is Google Gemini, authenticated with an AI Studio API key.

---

## ReCircuit — Turn old electronics into something your city can use

The standout demo I’d build is this. **Point your camera at an old wired mouse. ReCircuit spots the scroll wheel, helps you test it, and shows how to turn it into a physical dial that zooms a city map.** You measure the mouse, generate a 3D-printable housing, and follow an interactive assembly guide. Then you plug the finished dial into a laptop and let a judge use it to explore a map of Oakville.

That gives you a much stronger ending than a recycling recommendation. Someone can actually use the thing you made.

## Copy-paste build prompt

Build **ReCircuit**, a camera-based web app that helps people turn discarded electronics into working devices for their communities. A user should be able to scan an item, discover which components might still work, test them, choose something useful to build, and follow a 3D guide to assemble it. The final screen should show **where the finished device could be used in their city, who it could help, and what would need to happen to put it there.**

### 1. Make the camera scan feel like an interactive teardown

Let the user point a phone camera at an electronic item or upload a photo. Identify the item as precisely as the image supports. If the exact model matters, ask for a close-up of its label or connector.

Overlay clickable markers on **visible** components. Selecting a marker should highlight the part and explain, in plain language, what it does, why someone might want it, and how to check whether it works. Put components inferred from the device type in a separate **“Likely inside”** view. Ask for a specific follow-up photo or functional test when that would resolve uncertainty.

For example, a photo of a wired mouse can show a wheel and cable. The app can ask the user to plug it in and scroll through five on-screen targets. If all five register, confirm that the **scroll input works**. The exact encoder can stay unidentified until there’s enough evidence. Save tested parts and working assemblies to a reusable inventory.

### 2. Recommend things the user can actually build

After the scan, answer **“What can I make with what I already have?”** Recommend up to three projects, ranked by how much of the user’s inventory they reuse, how many parts are missing, and whether the finished object fits a local use.

Each project card should show:

- What the finished device does and who would use it.
- Which recovered parts it uses, including whether they have passed a test.
- What the user still needs to buy, borrow, or fabricate. Show any costs in CAD.
- Required tools, approximate build time, difficulty, and a test that proves the finished device works.

Let the user set constraints such as **“no soldering,” “no 3D printer,”** or **“only use parts I own.”** Make those choices change the recommendations. Preserve functioning assemblies when that makes a project easier. For the map dial, the original mouse board can already send scroll events over USB, so the user can build the first version without buying or programming a microcontroller.

### 3. Make the 3D guide a tool the user builds with

When the user chooses a project, open a rotatable 3D workbench. Give them an exploded view, a step slider, and a toggle between the recovered parts and the finished device. Selecting a component in the parts list should highlight the same component in the model. At each assembly step, fade the surrounding parts and show **which piece moves, where it goes, and how to tell it fits**.

Let users **generate a missing mechanical part** such as a housing, bracket, knob, or mounting plate. Start from an editable parametric template. Ask for the dimensions that control the fit, show exactly where to measure them, and regenerate the preview when a measurement changes. Clearly label approximate donor geometry and distinguish it from user-measured dimensions.

For the mouse project, let the user generate a **snap-on cradle that holds the mouse steady and leaves the wheel exposed**. Let them adjust the cradle width, wheel clearance, and cable exit. Offer a small printable fit sample before exporting the complete STL. Include a dimensioned cardboard template for the same build so someone can finish it at a hackathon without waiting for a printer.

### 4. Connect each build to a real use in the city

Add a **“Use it in my city”** view, with Oakville as the demo city. Show three distinct kinds of destinations on the map:

| Map layer | What it tells the user |
|---|---|
| **Use the finished device** | A library could use the map dial for a local-history exhibit. A community centre could use it to explore nearby trails. Explain what visitors would actually do with it. |
| **Build or test it** | Show makerspaces, repair cafés, or community workshops where the user could check access to tools, printing, or repair help. |
| **Route the leftovers** | Show appropriate local destinations for the remaining electronics, with accepted items and a source link when verified. |

Make the map work **in reverse** too. A user should be able to select a community need, such as *“We want a physical control for a public map display,”* and see which old electronics they could collect to build it. This makes ReCircuit useful to a school eco-club or city reuse program with a bin of donated devices.

Label suggested applications as **potential uses**. Only show a venue as accepting donations or requesting a device when a source confirms it. Clearly mark sample community requests used in the demo.

### 5. Build one complete, convincing demo

Use **React, TypeScript, Three.js with React Three Fiber, and a Python FastAPI backend**. Use a vision-capable AI API for image interpretation, a small curated component and project database for compatibility, and parametric geometry for printable parts. Keep the first build pathway to intact USB-powered electronics. Route items that require hazardous disassembly to an appropriate collection pathway.

Implement the **wired mouse → physical city-map dial** journey end to end. The user must be able to upload a photo, run the scroll test, select the build, change a dimension, see the 3D cradle update, export the part, and open a working map that responds to the real scroll wheel. Include a sample scan so a presenter can recover quickly if the camera or AI service is unavailable.

**The final demo moment:** Hand the judge the old mouse in its new housing. Let them turn the wheel to zoom into a suggested community use site. On the same screen, show the original scan, which assembly was reused, and the fit dimensions that produced the housing they’re holding.
