# Barely Tracking Stuff

A time tracker for BTS staff that exports to the ECRI-AIMS bulk labour upload format.

## Where Your Data Lives

- Everything you log stays on your own PC, inside Microsoft Edge.
- Backups are saved to a folder you pick, normally in your OneDrive.
- This website only serves the app's code. The app does not send your time, name or employee number anywhere, and the page's security policy (Content Security Policy) blocks it from connecting to any other site.
- Please do not type patient details into the action field.

## Using the App

1. Open the app link in Microsoft Edge.
2. Click the **Install** icon in the address bar (or **...** > **Apps** > **Install this site as an app**) so it gets its own window and taskbar icon.
3. Follow the first-time setup. When it asks for a backup folder, pick a folder in your OneDrive.

### Moving Over From the Zip Version

1. Open the app link and go through the first-time setup.
2. When it asks for a backup folder, pick the **same** folder you used before. The app finds your backup and asks if you want to restore it. Click **Restore**.
3. If you use the Outlook sync or the taskbar icon, go to **Settings** and run **Set Up** again once, so they point to the new link.

## Publishing (for the maintainer)

1. Create a GitHub repository and upload everything in this folder, including the `.nojekyll` file.
2. In the repository go to **Settings** > **Pages**, set **Source** to **Deploy from a branch**, pick `main` and `/ (root)`, then click **Save**.
3. After a minute or two the app is live at `https://<your-username>.github.io/<repository-name>/`.

### Releasing an Update

1. Change the files.
2. Bump `APP_VERSION` in `app.js` and `VERSION` in `sw.js` (the app only picks up changes when these change).
3. Optionally add a line to `WHATS_NEW` in `extras.js` so staff see what changed.
4. Commit to `main`. Open copies of the app show a **Reload** banner within 30 minutes, or straight away the next time the app is opened.

Note: test changes on a copy first, as every update goes to everyone at once. To roll back, revert the commit and bump the version numbers again.
