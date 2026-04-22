/* ═══════════════════════════════════════════════════════════════════
   Regret Meter – background.js  (MV3 Service Worker)
   Handles install events and badge updates.
   ═══════════════════════════════════════════════════════════════════ */

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') {
    // Open the popup automatically isn't possible in MV3,
    // but we can set a badge to prompt the user to set up.
    chrome.action.setBadgeText({ text: 'NEW' });
    chrome.action.setBadgeBackgroundColor({ color: '#7c3aed' });
  }
});

// Clear the badge once the user opens the popup (profile saved)
chrome.storage.local.onChanged.addListener((changes) => {
  if (changes.rmProfile?.newValue) {
    chrome.action.setBadgeText({ text: '' });
  }
});
