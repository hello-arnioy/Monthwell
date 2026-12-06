# Monthwell

- The web app is in this directory. Run `npm run dev` to preview it and `npm test` to run its tests.
- The Android and iOS source projects are in [mobile/](mobile/). See the [mobile build and Google setup instructions](mobile/README.md).
- The [Android test APK](release/Monthwell-Test.apk) and [Google Play listing materials](release/google-play/) are in [release/](release/).

Open the app and choose **Connect Google**. Choose a Google account and grant access to the files Monthwell creates. On the first successful sync, Monthwell creates a private **Monthwell** folder under My Drive. Each report is saved as a Google Sheet named `Monthwell · YYYY-MM`. Connecting Google loads all saved reports from that folder into **All months**. Select a month to open its transactions, or use the month selector from other views. Transactions and budget edits sync automatically. If a change is still pending when you close the app, Monthwell keeps it on this device and resumes syncing after you reconnect with the same Google account.

Budget calculations use take-home income, essential spending, discretionary spending, emergency savings and high-interest debt. The initial currency is BDT. Change it in **Budget inputs** before entering transactions.

## Bangladesh tax estimate

Choose **Bank account** or **Cash in hand** when recording income. The **Bangladesh tax** view totals bank income across the July–June income year using the Finance Act 2026 individual slabs for assessment years 2026–27 through 2030–31. Use the optional BDT tax amount for gross eligible salary, foreign-currency receipts or an adjusted ordinary taxable amount. Cash and older unclassified entries are excluded from this estimate. Cash income can still be taxable under Bangladesh law. Monthly Sheets keep the receipt method and BDT tax amount.

## Google setup

In a Google Cloud project, enable **Google Drive API** and **Google Sheets API**. Set up the Google Auth Platform consent screen for an external audience. The app requests only `openid`, `email` and `https://www.googleapis.com/auth/drive.file`. Create a **Web application** OAuth client and add the public site origin under **Authorized JavaScript origins**. The default browser flow can reuse a current token within the same tab. For automatic reconnect across browser sessions, add the public site origin plus `/auth/google/callback` as an authorized redirect URI.

Set the public client ID in the Sites runtime as `GOOGLE_OAUTH_CLIENT_ID` and deploy. Use **In production** on the consent screen for general availability, and complete Google’s branding and domain verification where required. Use the public `/privacy` URL for the privacy policy. To enable automatic reconnect, set `GOOGLE_OAUTH_CLIENT_SECRET` and `MONTHWELL_SESSION_KEY` as private runtime secrets. Generate the session key as 32 random bytes encoded with Base64URL and no padding. The browser receives an encrypted cookie that expires after 30 days.

For development, run `node scripts/preview.mjs`. To test real Google sign-in locally, register the local origin with a separate development client. Run `node scripts/build.mjs` to validate the deployment bundle.
