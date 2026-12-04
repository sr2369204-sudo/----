# tasmi3-worker

Transcribes one recitation recording and returns the text. The app then compares
that text with the words of the mushaf **on the device**; this Worker only listens.

## Why it exists

A speech API key inside an app that ships as an OTA update can be pulled out of
the bundle. This Worker calls the model through the account's own Workers AI
binding, so there is no key anywhere: not in the app, not in the repo, not in the
environment.

## Cost and limits (free plan, no card)

- Workers AI free allowance: **10,000 neurons per day**.
- `@cf/openai/whisper-large-v3-turbo`: 46.63 neurons per audio minute.
- That is about **214 minutes of recitation per day**, free.
- Workers free plan: 100,000 requests/day, 100 MB request body, 10 ms CPU per
  request (waiting on the model does not count).
- When the daily allowance is used up, the model call fails; the Worker answers
  `429`, and the app says "التصحيح مشغول دلوقتي" and keeps the recording saved.
  Nothing is charged and nothing breaks: the next day the allowance resets at
  00:00 UTC.

## Deploy (one time, ~3 minutes)

```bash
cd server/tasmi3-worker
npx wrangler login          # free Cloudflare account, no payment method
npx wrangler deploy
```

Wrangler prints the address (`https://tasmi3-worker.<account>.workers.dev`).
Put it in `src/features/tasmi3/config.ts` as `TASMI3_ENDPOINT`, then the app's
next OTA update has the check switched on.

Check it is alive:

```bash
curl https://tasmi3-worker.<account>.workers.dev/health
# {"ok":true,"model":"@cf/openai/whisper-large-v3-turbo"}
```

## API

`POST /` with the recording as `multipart/form-data` in the field `audio`
(m4a/mp4 straight from the phone's recorder), or as the raw request body.

```json
{ "text": "...", "model": "@cf/openai/whisper-large-v3-turbo" }
```

Errors: `400` unreadable or empty recording, `413` over 12 MB, `429` daily
allowance reached, `502` model failure.

`APP_KEY` (optional secret) adds a shared-key header check. It is a speed bump
against casual abuse only: anything in the app can be read out of it.

## Live checking: what the numbers mean

The app sends the recitation in segments of about 9 seconds while the user
keeps reciting, so a mistake is marked a few seconds after it is said.

- **Cost does not change with chunking.** Billing is per audio minute, so
  ~214 minutes of recitation a day is ~214 minutes whether it arrives as one
  file or as 1400 segments.
- **Requests are not the limit.** 9-second segments are about 7 requests a
  minute, roughly 420 an hour, against the 100,000 requests a day on the free
  plan.
- **One thing to check on the first real session:** whether a segment shorter
  than a minute is billed as a whole minute. If it is, a 9-second segment costs
  a minute of quota and the daily allowance drops from ~214 minutes of audio to
  ~36 minutes of recitation. The dashboard shows neurons used per request;
  raise `CHUNK_MS` in `Tasmi3Panel.tsx` if it turns out to round up.
- **A segment that is slow is dropped, not queued.** If a check is still
  running when the next segment closes, that segment's check is skipped so the
  recorder never stalls. The audio is still saved; the words are just not
  marked.
