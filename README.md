# Dutch-srs-app

## Run locally

From this folder, start a local static file server:

```sh
python3 -m http.server 8000
```

Then open http://127.0.0.1:8000 in a browser. A local server is needed because browsers restrict loading the starter JSON directly from a `file://` page. Without account configuration, card progress is stored in this browser's local storage.

The starter deck is in `data/starter-deck.json`. Back up progress from the Manage view before clearing browser data.

The app opens on an overview with card counts by CEFR level, card type, and topic. These summaries use the saved deck (including imported or added cards); selecting a row opens a review filtered to that group. Review filters, spaced-repetition ratings, and the Manage view remain available from the main navigation.

## Optional Google account sync

The app supports per-user cloud review schedules using Supabase Auth and Postgres. To enable it:

1. Create a Supabase project and run `supabase/schema.sql` in its SQL editor.
2. In Supabase Authentication, enable Google and configure the Google OAuth client ID and secret there. Do not put the Google secret or a Supabase service-role key in this repository.
3. Add the local and deployed app URLs to Supabase's allowed redirect URLs (for example `http://localhost:8000/**`, `http://127.0.0.1:8000/**`, `http://localhost:8001/**`, and `http://127.0.0.1:8001/**`; also add the actual deployment URL). In Google Cloud, add the callback URL shown in Supabase's Google provider settings as an authorized redirect URI.
4. Put the project URL and the project's **publishable/anon key** in `supabase-config.js`. This browser key is public; database row-level security in `supabase/schema.sql` is what protects private progress. Never use a service-role key in the browser.
5. Reload the app and choose **Continue with Google**. Existing local review progress is imported for the first account used in that browser. Later logins load that account's review schedule and review activity. Each rating is saved remotely; failed syncs stay queued locally for retry.

Only review schedules and daily review counts are account-synced. The published cards remain shared content, while cards imported or created in Manage remain in that browser's saved deck. Without Supabase configuration, the app continues to work in local-only mode.

## Account sync tests

Run the account sync tests with Node.js:

```sh
node --test tests/account-sync.test.mjs
```

These tests use an in-memory Supabase mock and do not sign in, contact the configured project, or modify real account data. They cover first-login migration, returning-user restore, account switching, and retrying a review after a failed request.