/** Camera streams stay in memory and are stopped at navigation/end. */
export async function openSignCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable. Check browser camera permissions or request assistance.');
  return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', frameRate: { ideal: 60, max: 60 }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
}
export function stopMediaStream(stream: MediaStream | null) { stream?.getTracks().forEach(track => track.stop()); }
