# Outlay

Outlay is a personal expense tracker for phone receipt capture and laptop review. It runs in a browser and can be added to a phone’s home screen. The app uses free services for hosting and optional device sync.

## Run locally

Install Node.js 22.12 or later, then run:

```sh
npm ci
npm run dev
```

Without a cloud connection, entries and receipt images are stored in this browser’s IndexedDB. Use the same browser profile and site URL to see them again.

## Set up private phone-to-laptop sync

1. Create a free [Supabase](https://supabase.com/dashboard) project. Open **SQL Editor**, paste [supabase/schema.sql](supabase/schema.sql), and run it. The schema creates the expense table and a private receipt bucket with owner-only access.
2. In **Authentication → Users**, choose **Add user → Create new user**. Enter your own email and a strong password. Use **Auto Confirm User** if offered. Disable public account creation in the project’s authentication settings, since this tracker only needs your account.
3. Copy the project URL and the **publishable key** from the project’s **Connect** dialog or API settings. These two values can be public. Keep the secret or service-role key out of the site and repository.
4. For local development, copy `.env.example` to `.env.local`, fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, and restart Vite.
5. Open **Settings** in Outlay and sign in with the user you created. Use the same account and deployed site on both devices. If you already entered expenses while signed out, use **Copy device expenses** on each device with entries to bring over.

Changes and photos are saved on the device first. The app syncs when connected and retries on returning to the app. A receipt already viewed on a device remains available there offline. Open **Activity → Unchecked** to find receipts you have yet to verify. Mark a receipt checked from its expense details, or save and mark it checked together when editing. The checked status syncs with the expense.

## Publish with GitHub Pages

1. Push this project to `main` in a public GitHub repository to use Pages on GitHub Free. The repository contains app code. Your ledger and receipt images stay in your browser and private Supabase project.
2. In the repository’s **Settings → Pages**, select **GitHub Actions** under **Build and deployment**.
3. For sync, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` under **Settings → Secrets and variables → Actions → Variables**.
4. Open **Actions → Deploy Outlay to GitHub Pages** and select **Run workflow**. Use the Pages URL from the successful deployment. For the configured `ShinMasada/expense-tracker` repository, the usual URL is `https://shinmasada.github.io/expense-tracker/`.
5. On iPhone, open the deployed site in Safari and choose **Share → Add to Home Screen**. On Android, use Chrome’s **Install app** or **Add to Home screen** menu. Open the same URL on your laptop.

## Receipt reading and exchange rates

- Receipt reading uses PaddleOCR with a Tesseract.js fallback for Japanese and English. Your browser downloads the reader on first use. It isolates the paper where the edges are visible, corrects perspective and rotation, and strengthens faint print. Text positions help pair labels with the right-hand price column. The reader checks the total against supporting amounts or a second read of the price. Photos are read on your device.
- Outlay fills in the merchant, purchase date, total paid, currency, payment method, and category when it can read them. If the amount is unclear, the photo is saved for manual review. A scanned receipt needs a confirmed total, currency, and purchase date before it is included in the USD totals. Open an older receipt and select **Read receipt again** to see new suggestions, then save to apply them. If the automatic reading misses an angled photo, open **Straighten photo** and adjust the rotation before reading it again.
- Frankfurter supplies historical JPY-to-USD rates. Outlay uses the purchase date or the most recent published rate on or before it and stores the rate with the expense. A pending conversion is retried when connected.
- The Supabase free tier has storage limits and may pause inactive projects. If a project pauses, restore it in the dashboard to resume device sync. Before throwing away an important receipt, check that the saved image is readable and visible on your second device.
