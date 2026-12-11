# My Collections — hierarchical photo folders (PWA)

Plain HTML/CSS/JS, no build step for the web version. Photos are copied into IndexedDB (database `my-collections-folders`: stores `folders`, `photos`, `settings`).

## Project structure
```
index.html  styles.css  app.js  manifest.json  service-worker.js
capacitor.config.json  package.json  README.md
assets/icon.svg
.github/workflows/pages.yml   ← automatic GitHub Pages deployment
```

## Deploy on GitHub Pages (do these steps in order)
1. Create a **Public** repository on github.com (e.g. `my-collections`).
2. Extract the ZIP and upload **the contents of the `My-Collections` folder** to the repository root, **including the hidden `.github` folder**. Easiest way: install Git and run
   ```bash
   cd My-Collections
   git init -b main && git add -A && git commit -m "My Collections"
   git remote add origin https://github.com/<user>/<repo>.git && git push -u origin main
   ```
   (The GitHub web "Upload files" page often skips hidden folders such as `.github`. If you use it, check afterwards that `.github/workflows/pages.yml` exists in the repo; if not, use **Add file → Create new file**, type `.github/workflows/pages.yml` as the name and paste the file's content.)
3. **Settings → Pages → Build and deployment → Source: choose “GitHub Actions”.** This one-time step is required; without it the workflow fails at `actions/configure-pages` with “Get Pages site failed … Not Found”.
4. Open the **Actions** tab. The workflow runs on every push to `main` (or click **Run workflow**). When it is green, the site is at `https://<user>.github.io/<repo>/`.
5. On Android open the link in Chrome → ⋮ → **Install app / Add to Home screen**.

If the first run failed because step 3 was not done, do step 3, then open the failed run → **Re-run all jobs**.

## Run locally
`python3 -m http.server 8080` → `http://localhost:8080` (camera, service worker and persistence need HTTPS or localhost).

## Android APK (Capacitor)
Needs Node 18+, JDK 17, Android Studio.
```bash
npm install
npm run android:add     # once
npm run sync            # builds www/ and syncs into android/
npm run android:open    # Android Studio → Build → Build APK(s)
```
Add to `android/app/src/main/AndroidManifest.xml` above `<application>`:
```xml
<uses-permission android:name="android.permission.CAMERA"/>
<uses-feature android:name="android.hardware.camera" android:required="false"/>
```
Export ZIP uses `@capacitor/filesystem` + `@capacitor/share` inside the APK (see `saveBlob()` in `app.js`). The APK launcher icon is set in Android Studio (**Image Asset**), starting from `assets/icon.svg`.

## Backup format
`data.json` (folders with parentId, photos with folderId, names, descriptions, keywords, dates) + `photos/<id>.<ext>`. Importing restores the exact hierarchy; importing the same file twice adds nothing (matched by unique IDs). ZIP64 (>4 GB) is not supported.

## Notes
- Data lives in the browser/app on that device; clearing site data or uninstalling deletes it. Export a ZIP regularly.
- This version uses a new database; data from the earlier “collections” version is not migrated.
- HEIC is not supported. Android's Back button is not mapped to folder navigation (use ← or the breadcrumbs).
