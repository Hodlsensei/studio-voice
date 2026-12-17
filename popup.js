const box = document.getElementById("on");
chrome.storage.local.get({ enabled: true }, s => (box.checked = s.enabled));
box.onchange = () => chrome.storage.local.set({ enabled: box.checked });