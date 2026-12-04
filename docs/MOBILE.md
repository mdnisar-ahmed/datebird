# Datebird on phones and other browsers

Datebird is a browser extension. Phones run it in a few browsers. Each has its own rules.

## Chrome and Chromium browsers on desktop

1. Download `datebird-vX.Y.Z.zip` from the Releases page and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked**, and choose the unzipped folder.
3. Click the Datebird icon in the toolbar. The side panel opens on the right.

## Firefox (desktop and Android)

Firefox runs extensions on Android. Get the Firefox build: `npm run build:firefox` creates `dist-firefox/`, or use the Firefox zip from the Releases page.

1. Desktop: open `about:debugging#/runtime/this-firefox`, press **Load Temporary Add-on**, and choose `manifest.json` in the folder.
2. Android: install the add-on from addons.mozilla.org when it is published there. Until then, use `about:debugging` on a desktop computer connected to the phone (Firefox remote debugging).
3. Firefox has no side panel. The popup is the screen. On a phone the bottom sheet is the on-page drawer.

Firefox has no offscreen document and no system voice. Recorded alerts play from the background page. Where no voice is available, the spoken line is skipped and the sound and the toast still show.

## Chromium browsers on Android (Quetta, Helium, Edge)

Some Chromium browsers on Android support Chrome extensions. Install the unpacked folder the same way as desktop Chrome, if the browser offers that. Note:

- The side panel and the offscreen document may be missing. Datebird falls back to the popup, and to playing audio from the background page where possible. Check the browser's extension page to see what it supports.
- Check each feature after installing. Fill Credentials and the bottom sheet are the features most worth checking on a phone.

## iOS (Safari)

iOS Safari needs a **Safari Web Extension** built in Xcode, signed with an Apple Developer account. That is out of scope for this release. Datebird on iPhone is not available yet.

## Phone layout

- Under 600 px wide, the on-page drawer becomes a bottom sheet: drag the handle to choose peek, half or full height.
- Under 380 px wide, the sections of the popup and side panel move to a bottom bar.
- Buttons are at least 44 px. Text fields use 16 px so the phone doesn't zoom in.
