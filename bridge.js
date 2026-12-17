const send = enabled => window.postMessage({ type: "studio-voice", enabled }, location.origin);
const sync = () => chrome.storage.local.get({ enabled: true }, s => send(s.enabled));
window.addEventListener("message", e => {
  if (e.source === window && e.data?.type === "studio-voice-ready") sync();
});
chrome.storage.onChanged.addListener(sync);
sync();