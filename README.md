# NumberLens

**See what the numbers mean.** NumberLens is an aid for people with dyscalculia. Show it a price tag, a receipt, a timetable or a bill and it turns the numbers into a picture: a bar you can see, squares you can count, a sentence in plain words.

Live demo: https://numberlens-aid.web.app

Built for [#BuildHybridAI 2026](https://firebasehybridaihackathon.devpost.com/) with the Firebase AI Logic hybrid inference SDK.

## The problem

Dyscalculia is a specific difficulty with numbers: sizes, sums, percentages and time do not "land" the way they do for most people. It is not about intelligence, and a calculator does not fix it, because a calculator answers with another number. Everyday moments are the hard part:

- "30% off" on a tag, or "was $16, now $11": is that a lot? What do I pay?
- "3 for $5" or "$1.89 each": which is cheaper?
- A basket and a ten in my hand: do I have enough, and what do I hand over?
- "Departs 3:30 pm": how long is that from now, or did I just miss it?
- A bill on the doormat: how much, by when, and is it more than usual?

NumberLens answers those five questions, and answers each one as a picture first.

## How it works

1. **Read.** A model reads the numbers out of a photo or a sentence and returns them as structured data. It is told to copy, never to calculate.
2. **Check.** Every figure the model returns is re-parsed and range-checked in code ([`src/engine/interpret.ts`](src/engine/interpret.ts)). A figure that does not hold up is left blank and its box is marked "I could not read this". Nothing is filled in with a guess: no default quantity, no default currency, no default time.
3. **Compute.** All arithmetic is plain, tested TypeScript ([`src/engine/engine.ts`](src/engine/engine.ts)). No model ever does a sum.
4. **Show.** The answer is drawn as a length, an area or a count, with the digits as labels: a split bar for a discount, notes and coins to hand over at a till, one circle per hour of waiting, one square per day until a bill is due. Amounts are also compared to the person's own yardsticks ("$28 is about 2 hours of your work").
5. **Verify.** The photo stays on screen next to the fields that were read from it, and every field can be corrected. When a receipt prints its own total, the app checks its lines against it and says so either way.

## Hybrid inference: which job runs where, and why

The routing is one object, [`src/ai/routes.ts`](src/ai/routes.ts). It selects the inference mode for every read and also renders the "Where does this run?" table inside the app, so the explanation shown to the user cannot drift from what the code does. All four inference modes are used, each for a reason:

| Job | Inference mode | Why |
|---|---|---|
| Read a photo | `ONLY_ON_DEVICE` | A photo of a bill, a payslip or a receipt is private. It is read on the device and never uploaded, and it works with no signal. |
| Read text while "Keep it on this device" is on | `ONLY_ON_DEVICE` | Pasted text from a bill or a bank message gets the same promise as a photo. |
| Read a photo on a device with no built-in model | `ONLY_IN_CLOUD`, after a per-photo yes | Phones and older computers cannot run a model. The app asks before each photo is sent instead of falling back silently. |
| Read a short sentence | `PREFER_ON_DEVICE` | Free and private when the device can do it; falls back to the cloud so it works on any phone. |
| Read a long pasted document | `PREFER_IN_CLOUD` | The on-device model holds only a few thousand words; long text goes to the larger cloud model and still works offline on-device. |
| All the sums, and the words of the answer | No model | See below. |

"Keep it on this device" is a switch the person controls. It is on by default wherever the device has a built-in model. With it on, nothing they show is sent anywhere, and if the device cannot do the read, the app says so and nothing leaves.

Every answer carries a short trail saying where its numbers were read: this device, the cloud, or typed by hand.

### Privacy guard

`ONLY_ON_DEVICE` is a promise, so the app enforces it twice in [`src/ai/models.ts`](src/ai/models.ts): it refuses to call the SDK when the browser has no `LanguageModel`, and it discards any response whose `inferenceSource` is not `ON_DEVICE`. This guards against [firebase-js-sdk#10635](https://github.com/firebase/firebase-js-sdk/issues/10635), where `ONLY_ON_DEVICE` can reach the cloud on browsers without a built-in model.

### Photos

Every photo is shrunk to 1600 px and re-encoded as JPEG in the browser before any model sees it. That keeps a 12 MB phone photo from being uploaded to read a price tag, and it means HEIC and WebP photos work on-device, where the adapter accepts only JPEG and PNG.

## Measured, not assumed

Open the app with `?eval` to run the evaluation page ([`src/eval/`](src/eval/)). It sends the same 32 cases down the cloud path and the on-device path separately. A case passes only when every checked figure is exactly right.

| Path | Typed text (16) | Synthetic images (6) | Real photos (10) | Median time per read |
|---|---|---|---|---|
| Cloud (`gemini-3.5-flash-lite`) | 16 / 16 | 6 / 6 | 7 / 10 | 2.4 s |
| On-device (Gemini Nano in Chrome, MacBook) | 15 / 16 | 5 / 6 | 8 / 10 | 7.1 s |

The real photos are ten freely licensed photographs from Wikimedia Commons ([`test-images/real/SOURCES.md`](test-images/real/SOURCES.md)): four shop receipts from Curaçao, Italy, Poland and the Netherlands, three shelf labels, and three station departure boards. The right answers were read off each photo by hand.

What went wrong on real photos, and what the app did about it:

- **A creased Dutch receipt** printed "5 x 0,75" under an item. Both models listed it as a sixth item. The lines then disagreed with the receipt's printed total, so the app flagged the list instead of showing a wrong total. The code now recognises that kind of working-out line and drops it when doing so makes the lines match the printed total.
- **A shelf label reading "$11" beside "was $16"**: the on-device model read only one of the two prices. The app showed the box it could not fill, and no answer.
- **A station sign listing two trains**: the cloud model read the departure time but not the clock on the sign.
- **One cloud failure was not a misread**: the model returned "high demand, try again later".
- **On-device results vary between runs.** In an earlier run with a shorter prompt it passed all 22 text and synthetic cases; in this run it missed one of each.

Read the table with these limits in mind:

- **Ten real photos is a small sample**, and none is a bill or a payslip: people do not publish those, so the bill mode has only been tested on a synthetic letter.
- **The real photos were used to improve the app.** The first run on them scored 6 / 10 in the cloud and 4 / 10 on-device. They exposed four gaps that were then fixed: single price labels had no home, "was / now" prices with no percent, discount lines printed as minus amounts, and tax printed as already included. Because fixes were made after seeing these photos, this is a development set, not a blind test. A blind test needs new photos.
- **One text case** (the app's own placeholder sentence) is also an example in the prompt. The other prompt examples differ from every case.

## What we tried and removed

An earlier version asked the model to rephrase the answer in one friendly sentence, with a filter that rejected any sentence containing a number the engine had not produced. On-device, the model wrote that *saving $30* was "about a week's worth of groceries" when the engine's answer was that the *$90 price* was. Every number was real, so the filter passed it, but it was attached to the wrong thing. For someone who cannot sanity-check a figure, that is the worst kind of error. The feature was removed, and every sentence is now built by code.

## Works with no signal

NumberLens is an installable web app with an offline shell ([`public/sw.js`](public/sw.js)). After one visit it opens with no connection, and on-device reads keep working because they never needed the network.

## Firebase products used

- **Firebase AI Logic** (`firebase/ai`): hybrid inference with Gemini Nano in Chrome and a Gemini cloud model, all four inference modes, structured output with the same schema on both paths.
- **App Check**: reCAPTCHA Enterprise in production, debug token in development. Started at page load so the token is ready before the first read.
- **Remote Config**: `cloud_model` changes the cloud model without a redeploy (read fresh on every call), and `cloud_photo_enabled` is a kill switch for the consented cloud photo route.
- **Hosting**: the live demo.

## Accessibility of the app itself

Text meets WCAG AA contrast. The question tabs follow the ARIA tabs pattern (arrow keys, Home, End). Every picture carries the full answer as its accessible name. Fields that are wrong say what is wrong, in words, under the field. The typeface is Atkinson Hyperlegible Next, chosen because its digits are built to be told apart. Times are shown in 12-hour form only, and a time typed without am or pm is read as the next one coming, with a note saying how it was read.

## Run it

Requirements: Node 20+, and a Firebase project with AI Logic (Gemini Developer API) enabled.

```bash
npm install
cp .env.example .env.local   # fill in your Firebase web config and reCAPTCHA site key
npm run dev
```

For local development, register an App Check debug token and put it in `.env.development.local` (see `.env.example`). That file is only loaded by the dev server, so the token cannot end up in a production build.

On-device reading needs desktop Chrome with the built-in Gemini Nano model available. Without it, text falls back to the cloud and photos ask for consent first. Open `http://localhost:5173/?eval` to run the evaluation.

```bash
npm test         # tests for the arithmetic and the reading checks
npm run build    # production build
```

## Status and honest limits

- It has not yet been tried by people with dyscalculia. The design choices (pictures before digits, a typeface with distinct numerals, no model-written numbers) are informed guesses until it has.
- Accuracy on real photos has been measured on ten photographs only, and they were also used to improve the app (see above).
- On-device reading needs desktop Chrome. On a phone, the same code uses the cloud paths, with consent for each photo. That is the wrong way round for a shop or a bus stop, and it is a limit of where the on-device model runs today, not a choice.
- An on-device read takes about 6 seconds on a recent laptop, and the first one in a session is slower while the model loads.
- The cloud model's free tier allows 15 reads a minute. When that is used up the app says the cloud reader is busy.
- Offline loading was built but has not been tested with the network switched off.
- Cash suggestions cover USD, CAD, AUD, GBP, EUR, INR and JPY. Tax is a single percentage the person types in.
- NumberLens is an aid, not advice. Important amounts should be checked with someone you trust.

## What was built during the submission period

Everything in this repository was written during the hackathon, with an AI coding assistant. No pre-existing code is included beyond open-source dependencies (React, Vite, the Firebase JS SDK, and the Atkinson Hyperlegible Next typeface).

## Licence

[Apache 2.0](LICENSE)
