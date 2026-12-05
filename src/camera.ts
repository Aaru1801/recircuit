/*
  One place to open the camera, with a plain-language reason when it fails.
  Browsers only allow the camera on https:// pages or http://localhost, and some embedded
  previews (like an app's built-in browser pane) block it entirely.
*/

export async function openCamera(prefer: "environment" | "user" = "environment"): Promise<MediaStream> {
  if (!window.isSecureContext) {
    throw new Error(`Cameras only work on secure pages. Open https://${location.host}${location.pathname} (run "npm run dev:phone"), or use http://localhost on this computer.`);
  }
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser doesn't support camera access. Try Chrome, Edge or Safari.");
  try {
    return await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: prefer }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    const name = (e as DOMException).name;
    if (name === "NotAllowedError" || name === "SecurityError")
      throw new Error("Camera permission was blocked. Click the camera icon in the address bar and choose Allow, then try again. In an app's built-in preview pane, open this page in Chrome or Edge instead.");
    if (name === "NotFoundError" || name === "OverconstrainedError") throw new Error("No camera found. Plug one in, or upload a photo instead.");
    if (name === "NotReadableError") throw new Error("The camera is busy in another app (Zoom, Teams, Camera). Close it and try again.");
    throw new Error(`Couldn't start the camera (${name}).`);
  }
}

export const stopStream = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());
