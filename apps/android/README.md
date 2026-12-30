# Cohort for Android

The app opens https://procohort.com full screen (a Trusted Web Activity), using the phone's own Chrome. Website updates reach the app at once; a new app version is needed only for changes in this folder. Decisions: AP1-AP8 in `docs/DECISIONS.md`.

- App id: `com.procohort.app`. It can never change once published.
- The address bar is hidden only while `apps/web/public/.well-known/assetlinks.json` lists the fingerprint of the key that signed the installed app.

## Build
`./gradlew assembleRelease bundleRelease` (needs the Android SDK), or run the "Android app" workflow on GitHub and download `cohort-android`. Release files are unsigned.

## Sign
The key and its password are kept outside this public repository, in the project's files under `build/android/signing/`. Never commit them.
```
zipalign -p -f 4 app-release-unsigned.apk aligned.apk
apksigner sign --ks cohort-upload.jks --ks-key-alias cohort --out Cohort.apk aligned.apk     # to install directly
jarsigner -keystore cohort-upload.jks -sigalg SHA256withRSA -digestalg SHA-256 app-release.aab cohort   # for Google Play
```

## Google Play
1. Upload the `.aab`. Raise `versionCode` in `app/build.gradle.kts` for each upload.
2. Google signs the store copy with its own key. In Play Console, open the app signing page, copy the SHA-256 fingerprint of the **app signing key**, and add it next to the existing one in `assetlinks.json`. Until that is live, the store copy shows an address bar.
3. Account deletion address for the Data safety form: https://procohort.com/delete-account
