// The desk is a persistent extension window. It owns the stream when the source
// tab loses focus and when Chrome suspends this service worker.
let opening = Promise.resolve();

chrome.action.onClicked.addListener((tab) => {
  opening = opening.then(() => openDesk(tab)).catch((error) => {
    console.error("Could not open Caption Relay", error.message);
  });
});

async function openDesk(tab) {
  const url = chrome.runtime.getURL("desk.html");
  if (tab.url !== url) {
    const supported = /^(https?:|file:)\/\//i.test(tab.url || "");
    let label = "Open a media tab";
    if (supported) {
      label = tab.url.startsWith("file:") ? "Local media file" : new URL(tab.url).hostname;
    }
    await chrome.storage.session.set({ candidate: { id: tab.id, label, supported } });
  }

  const contexts = await chrome.runtime.getContexts({ documentUrls: [url] });
  const desk = contexts.find((context) => context.windowId >= 0);
  if (desk) {
    const win = await chrome.windows.get(desk.windowId);
    if (win.state === "minimized") {
      await chrome.windows.update(win.id, { state: "normal" });
    }
    await chrome.windows.update(win.id, { focused: true });
    return;
  }
  await chrome.windows.create({ url, type: "popup", width: 430, height: 658 });
}
