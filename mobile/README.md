# Monthwell Mobile

Monthwell is packaged here as an Android Studio project and an iPhone and iPad Xcode project. The app bundles the interface on the device. It includes transactions, budget rules, bills and calendar reminders, debt and savings balances, and the Bangladesh tax estimate.

## Build and run

Install Node.js 22 or newer with npm. Use Android Studio with Android SDK 36 for Android, or Xcode 26 or newer on macOS for iOS. Android sign-in needs Google Play Services. The app targets iOS 16 or newer and works best with a current Android System WebView. [Capacitor environment setup](https://capacitorjs.com/docs/v8/getting-started/environment-setup)

1. Unzip the project and open a terminal in the `Monthwell-Mobile` folder.
2. Run `npm ci`.
3. Run `npm run android` to open the Android project, or `npm run ios` to open the iOS project. Both commands build the interface and sync it into the native project.
4. Choose a simulator or connected device and select **Run**. For an iPhone installation, select your Apple signing team in Xcode. An Android debug APK built with `./gradlew assembleDebug` from the `android` directory is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

The sample dashboard is available before you connect Google. Google sign-in and Drive sync require the setup below. Native installation packages and signing keys are generated in your own build environment.

## Connect the mobile app to Google Drive

Use your existing Google Cloud project `bold-listener-471414-f5` and sign in with the same Google account when you want to access existing Monthwell reports. Keep the Drive API and Sheets API enabled. The app requests Google identity and access to files created or opened with Monthwell through `drive.file`. [Google Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)

1. Copy `google.config.example.json` to `google.config.json`.
2. For **Android**, set `webClientId` to the Web application OAuth client ID from that project. In Google Cloud, also register an **Android** OAuth client for package `com.monthwell.mobile` and the SHA-1 of the certificate that signs your build. Run `./gradlew signingReport` from the `android` directory to find the debug certificate fingerprint. Register the Play signing fingerprint separately if you distribute through Google Play.
3. For **iOS**, register an **iOS** OAuth client for bundle identifier `com.monthwell.mobile`. Put its client ID in `iosClientId`. The build automatically adds its reversed callback scheme to the iOS project.
4. Run `npm run sync` after updating the settings, then rebuild in Android Studio or Xcode. If your Google consent screen is in testing, add the Google accounts that will test it.

The client IDs are public identifiers. Leave client secrets and signing keys out of the app. [Android Google API authorization](https://developer.android.com/identity/authorization) · [Google Sign-In setup for iOS](https://developers.google.com/identity/sign-in/ios/start-integrating)

## Using the app

- **Connect Google** to load your Monthwell folder. Transaction and budget edits sync automatically.
- Bills and debt and savings changes save directly to Drive. Pending monthly changes stay on the device and resume syncing when the same Google account reconnects.
- Reports and calendar reminders use the device share sheet. Bill reminders also appear in Monthwell when you open the app.

The app source is in `web/`. The built interface is in `www/`. Run `npm test` to check the financial calculations, Drive report handling and mobile Google request adapter. Run `npm run sync` to apply source changes to both native projects.
