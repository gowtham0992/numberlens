# NumberLens

**See what the numbers mean.** NumberLens is a private number translator for people with dyscalculia. Show it a bill, a bank letter, a receipt or a price, and it turns the numbers into a picture you can count: days on a calendar, notes and coins, tiles, a clock.

Live demo: https://numberlens-aid.web.app

Built for [#BuildHybridAI 2026](https://firebasehybridaihackathon.devpost.com/) with the Firebase AI Logic hybrid inference SDK.

## Who it is for, and where it fits

Dyscalculia is a specific difficulty with numbers: sizes, sums, percentages and time do not "land" the way they do for most people. It is not about intelligence, and a calculator or a search engine does not fix it, because they answer a number with another number.

NumberLens is built first for **paperwork at a computer**: the bill on the doormat, the rent notice, the card statement, the price on a shopping site. That is deliberate. A photo of a private paper can be read without leaving the machine in desktop Chrome, and without leaving the phone in the Android app on a recent phone. In a phone's browser, or on an older phone, the same interface works through the cloud, asking before each photo is sent.

The questions it answers:

- A bill: how much, by when, and is it more than usual?
- A basket or a receipt: do I have enough, what do I hand over, and what if I put something back?
- "30% off", or "was $16, now $11": what do I pay?
- "3 for $5" or "$1.89 each": which is cheaper?
- "Departs 3:30 pm": how long is that from now, or did I just miss it?

## Two platforms, one set of sums

| | Web (Chrome) | Android |
|---|---|---|
| On-device model | Gemini Nano through Chrome's built-in AI | Gemini Nano through AICore |
| SDK | Firebase AI Logic for web (`firebase/ai`) | Firebase AI Logic for Android (`firebase-ai` + `firebase-ai-ondevice`) |
| Where on-device runs | Desktop Chrome | Recent phones (Pixel 10 and 11, Galaxy S25 and S26, and others) |
| App Check | reCAPTCHA Enterprise | Play Integrity |

The Android app ([`android/`](android/)) shows the same interface as the web app, loaded from the app's own files, and runs every read in Kotlin through the Firebase AI Logic Android SDK ([`MainActivity.kt`](android/app/src/main/java/com/numberlens/app/MainActivity.kt)). The routing table, the prompt, the checks on what the model returns and all the arithmetic are the one shared TypeScript codebase, so the phone and the browser cannot give different answers to the same numbers. Kotlin is told which inference mode to use for each read and reports back which path served it.

That is a deliberate trade: the pictures and the tested arithmetic are shared rather than rewritten, and the parts that are native are the ones that have to be: inference with schema-constrained output, App Check, Remote Config, the on-device model's download and status, speech through Android's own text-to-speech, the camera permission, the Back button, and "share a photo to NumberLens" from other apps. It is honest to call the Android app a native shell around a shared interface, not a hand-built Android interface.

Android matters for more than the platform count. A phone is where receipts and price tags are, and on Android the on-device model can read a photo there. On the web, on-device reading is limited to a desktop.

**Tested so far on Android:**

- On a Pixel 10 Pro emulator, which has no on-device model: a typed sentence was read end to end. The SDK logged "on-device model is not available" and fell back to the cloud, as `PREFER_ON_DEVICE` should.
- On a real Pixel 11 Pro (Android 17): the phone reported its on-device model as available, `nano-v4-full` (Gemini Nano 4), and the app started in private mode by itself.
  - A typed sentence was read with `ONLY_ON_DEVICE`, and the SDK reported the answer as served on-device.
  - Three real photographs were read on the phone with `ONLY_ON_DEVICE`, each in about 6 seconds and each served on-device: a Swiss restaurant receipt (CHF 54.50, matching its printed total), an Italian supermarket receipt (€11.85, matching), and a station sign at night (35 minutes from 11:10 pm to 11:45 pm).
  - Output is constrained on Android by a schema generated from [`Reading.kt`](android/app/src/main/java/com/numberlens/app/Reading.kt) (`generateObject`), on-device and in the cloud, mirroring the web schema.
  - The first attempt at the Swiss receipt took the price of one coffee instead of the line's total. The lines then disagreed with the printed total, and the app said so. Two changes followed: the prompt now asks for each line's own total, and when lines disagree with a receipt's printed total the answer is the printed total, with a note to check the list. So that receipt is not a blind result.

  - A photo taken with the in-app camera viewfinder (an order receipt for a pair of headphones) was read on-device in about 6 seconds: one item and a tax line, adding up to the receipt's printed total of $45.65.

  - A photo picked from the phone's gallery (the Swiss receipt again) was read on-device and gave the same correct CHF 54.50.

  - Tried by hand on the phone and working: "Hear it" through Android's text-to-speech, the Back button closing an open dialog, and sharing a photo in from Google Photos.

**Not yet tested on Android:** the model download on a phone that does not have it yet, and a release build with Play Integrity.

## How it differs from asking a chatbot or a search engine

- **The answer can be counted.** Not "$28", but ten tiles with three taken off.
- **The sums are done by code.** A model reads the numbers; tested TypeScript does all the arithmetic. People who cannot check a sum should not be handed one a model made up.
- **It says when it could not read something** and leaves that box blank, with the photo beside it, instead of filling in a plausible figure.
- **Private papers can stay on the device.**

Whether that difference matters in daily life has not been tested with people who have dyscalculia. See "Status and honest limits".

## Things you can do with the answer

- **Count with me.** One button steps a ring across the picture, piece by piece, saying each one aloud: the running price across the tiles, each note and coin, each day until a bill is due. The numbers on screen never move or flicker; only the ring travels.
- **Put something back.** In "Do I have enough", tap any item to set it aside and see at once whether the rest fits, and what to hand over.
- **See where it was read.** Every answer shows two places, this device and the cloud, with one lit, and says in words whether anything was sent.
- **Point the camera.** A live viewfinder freezes the frame the moment you tap, then shows that frame being read.

## How it works

1. **Read.** A model reads the numbers out of a photo or a sentence and returns them as structured data. It is told to copy, never to calculate.
2. **Check.** Every figure the model returns is re-parsed and range-checked in code ([`src/engine/interpret.ts`](src/engine/interpret.ts)). A figure that does not hold up is left blank and its box is marked "I could not read this". Nothing is filled in with a guess: no default quantity, no default unit, no default currency, no default time.
3. **Compute.** All arithmetic is plain, tested TypeScript ([`src/engine/engine.ts`](src/engine/engine.ts)). No model ever does a sum.
4. **Show.** The answer fills the screen as one sentence and one picture that can be counted:
   - a sale price is ten tiles, with the ones taken off shown striped;
   - "which is cheaper" builds the same amount from each pack, side by side, with what each costs;
   - "do I have enough" shows the basket against your money, then the notes and coins to hand over and the change to expect;
   - a wait is a clock face with the slice shaded, plus one circle per hour;
   - a bill is a calendar from today to the due day, and a bar against what you usually pay.

   Amounts are also compared to the person's own yardsticks ("$28 is about 2 hours of your work").
5. **Verify.** The photo stays on screen next to the fields read from it, and every field can be corrected. When a receipt prints its own total, the app checks its lines against it and says so either way.

## Hybrid inference: which job runs where, and why

The routing is one object, [`src/ai/routes.ts`](src/ai/routes.ts). It selects the inference mode for every read and also renders the "How it works" panel inside the app, so the explanation shown to the user cannot drift from what the code does.

One switch, **Keep it on this device**, decides the trade. It is on by default wherever the device has a built-in model.

| When | Job | Inference mode | Why |
|---|---|---|---|
| The switch is on | Read a photo or text | `ONLY_ON_DEVICE` | A bill, a payslip or a bank message is private. It is read on the device and never uploaded, and it works with no signal. If the device cannot do the read, the app says so and nothing leaves. |
| The switch is off, on a device with a built-in model | Read a photo or text | `PREFER_IN_CLOUD` | The person said this one is not private, so it takes the faster, more accurate path (about 2 to 3 seconds against 7, and better scores, in the tests below). With no signal it is still read on the device. |
| The device has no built-in model (phones, older computers) | Read a photo | `ONLY_IN_CLOUD`, after a per-photo yes | The app asks before each photo is sent instead of sending it silently. Remote Config can switch this route off. |
| The device has no built-in model yet | Read typed text | `PREFER_ON_DEVICE` | If the model finishes downloading while the app is open, the next read stays on the device with no change for the person. |
| Always | The sums, and the words of the answer | No model | See "What we tried and removed". |

An earlier version had a fifth route for long pasted documents. Nothing in the product needed it, so it was removed rather than kept to make the list longer.

Every answer says where its numbers were read: this device, the cloud, or typed by hand.

### Privacy guard

`ONLY_ON_DEVICE` is a promise, so the app enforces it twice in [`src/ai/models.ts`](src/ai/models.ts): it refuses to call the SDK when the browser has no `LanguageModel`, and it discards any response whose `inferenceSource` is not `ON_DEVICE`. This guards against [firebase-js-sdk#10635](https://github.com/firebase/firebase-js-sdk/issues/10635), where `ONLY_ON_DEVICE` can reach the cloud on browsers without a built-in model.

### Photos

Every photo is shrunk to 1600 px and re-encoded as JPEG in the browser before any model sees it. That keeps a 12 MB phone photo from being uploaded to read a price tag, and it means WebP photos work on-device, where the adapter accepts only JPEG and PNG.

## Measured, not assumed

Open the app with `?eval` to run the evaluation page ([`src/eval/`](src/eval/)). It sends each case down the cloud path and the on-device path separately. A case passes only when every checked figure is exactly right.

**The number that matters is the blind test.** Ten new photographs were chosen and labelled after the reading code and prompt were frozen, and scored without changing anything:

| Blind test: 10 unseen real photos | Right | Notes |
|---|---|---|
| Cloud (`gemini-3.5-flash-lite`) | 5 / 10 | one run |
| On-device (Gemini Nano in Chrome, MacBook) | 4, 4 and 2 / 10 | three runs; it varies |

What happened on the ones it got wrong:

- **Two card slips that print only a total.** The model read the total correctly, but the app had no line items and showed nothing.
- **A receipt in Korean** with tax lines the app did not recognise. The lines disagreed with the printed total, so the list was flagged rather than shown as an answer.
- **A station clock read as "6 51"**, which the app could not parse.
- **A wall of departure screens**: nothing was read in the cloud. On one on-device run it was misread as a time of 0:02, which the app would have shown. That is the one case of a wrong answer being displayed.
- **On-device only:** two single-price signs were taken for discounts (the percent box was flagged and no answer shown), and one run mislabelled a receipt as a bill.

For an aid like this, the result that matters most is not "right" against "not right" but whether a miss is **declined** or **shown as a wrong answer**:

| Blind test | Right | Declined or flagged | Wrong answer shown |
|---|---|---|---|
| Cloud, 10 results | 5 | 5 | 0 |
| On-device, 30 results | 10 | 17 to 19 | 1 to 3 |

The on-device range is honest uncertainty: one result (a time of 0:02) would certainly have been shown, and two more (a discount with the wrong starting price, a receipt taken for a bill) were not recorded in enough detail to say. In the cloud, one "declined" case read a departure time correctly but missed the station clock.

So on unseen photos the app is right about half the time in the cloud and about a third of the time on-device. Most misses end in "I could not read this" or a flagged list, but not all.

Three of those failures have since been fixed in code (total-only slips, the "6 51" clock, and tax lines in any language, by keeping the leading lines when what follows them is itself a breakdown of the printed total). **Those fixes have not been re-scored as a blind test, because the test is no longer blind.** A fair new score needs new photos.

### On a phone: Gemini Nano 4 on a Pixel 11 Pro

All 26 test photographs were run through the Android app on a real Pixel 11 Pro, in `ONLY_ON_DEVICE` mode with the output constrained to the generated schema, three times each (78 reads). The raw model outputs are saved in [`eval-results/pixel-11-pro-on-device.json`](eval-results/pixel-11-pro-on-device.json) and scored by [`eval-results/phone.test.ts`](eval-results/phone.test.ts) with the same checks as everything else (`npm test` prints the table).

| Photos, 3 runs each | Right | Declined or flagged | Wrong answer shown |
|---|---|---|---|
| Synthetic (6 photos, 18 reads) | 18 | 0 | 0 |
| Development photos (10 photos, 30 reads) | 24 | 3 | 3 |
| Former blind photos (10 photos, 30 reads) | 26 | 4 | 0 |
| **All (78 reads)** | **68** | **7** | **3** |

77 of the 78 reads were served on the phone; one timed out. A read took about 6 seconds, and each photo gave the same result on every run that completed.

What this does and does not show:

- **The phone's model is clearly stronger than the one in desktop Chrome** on these photos.
- **This is not a blind score.** Every one of these photos had been seen before this run, and several rules in the code were written because of them: card slips with only a total, the "6 51" clock, tax lines in any language, line totals instead of unit prices, clock seconds written with a dot, and a per-litre price mistaken for a receipt total. It measures the phone on photos the app has been improved against.
- **The cloud and desktop-Chrome paths have not been re-run on this version of the code**, so the earlier 5 / 10 and 2 to 4 / 10 are not a like-for-like comparison with this table.
- **The three wrong answers are one photo**: a small shelf label showing 419 with the pence as a tiny raised "99". The model read 419 on all three runs, and nothing in the photo let the code catch it.
- **Busy departure screens are now declined, not answered.** An earlier version of this run gave nine wrong answers on three station photos. The app now flags a departure photo when the clock and the departure came out the same, or when no clock was read (the wait would then depend on this device's clock, which is only right for a photo taken just now). The camera screen asks for one line of a board at a time.

The earlier, easier sets, for comparison:

| Path | Typed text (16) | Synthetic images (6) | Development photos (10) | Median time |
|---|---|---|---|---|
| Cloud | 16 / 16 | 6 / 6 | 7 / 10 | 2.4 s |
| On-device | 15 / 16 | 5 / 6 | 8 / 10 | 7.1 s |

These flatter the app and should be read that way:

- **The development photos were used to improve the app**, so scores on them are not a test. The first run on them was 6 / 10 in the cloud and 4 / 10 on-device, which is about what the blind test later showed.
- **The typed sentences are clean and resemble the prompt's examples.** One is an example in the prompt.
- **No real bill or payslip has been tested.** People do not publish those. The bill mode has only been tried on a synthetic letter and typed sentences.

All photographs are freely licensed, from Wikimedia Commons: [development set](test-images/real/SOURCES.md), [blind set](test-images/blind/SOURCES.md).

## What we tried and removed

An earlier version asked the model to rephrase the answer in one friendly sentence, with a filter that rejected any sentence containing a number the engine had not produced. On-device, the model wrote that *saving $30* was "about a week's worth of groceries" when the engine's answer was that the *$90 price* was. Every number was real, so the filter passed it, but it was attached to the wrong thing. For someone who cannot sanity-check a figure, that is the worst kind of error. The feature was removed, and every sentence is now built by code.

## Works with no signal

NumberLens is an installable web app with an offline shell ([`public/sw.js`](public/sw.js)).

The page itself is never cached by the host, so a new release shows at once; the saved copy is only used when the server cannot be reached.

This was tested by serving the production build, opening it once in Chrome, then stopping the server and reloading. The first attempt showed a blank page: the saved script was being skipped because the cache lookup honoured the `Vary` header. With that fixed, the app loaded with the server unreachable and read a typed bill on-device ("Numbers read on this device").

The limit of that test: the computer itself was still online, so it shows the app needs nothing from its own server, not that it survives airplane mode. Firebase start-up with the network fully off has not been tested.

## Firebase products used

- **Firebase AI Logic** (`firebase/ai`): hybrid inference with Gemini Nano in Chrome and a Gemini cloud model, four inference modes each chosen for a stated reason, structured output with the same schema on both paths.
- **App Check**: reCAPTCHA Enterprise in production, debug token in development. Started at page load so the token is ready before the first read.
- **Remote Config**: `cloud_model` changes the cloud model without a release, and `cloud_photo_enabled` is a kill switch for the consented cloud photo route. Both keys are read on the web and, through the Android SDK, in the Android app.
- **Hosting**: the live demo.

## Accessibility of the app itself

Text meets WCAG AA contrast. The five questions follow the ARIA tabs pattern (arrow keys, Home, End). Dialogs are native `<dialog>` elements, so focus is trapped inside them and Escape closes them. Every picture carries the full answer as its accessible name. Meaning never rests on colour alone: what is taken off is striped, and a warning always has a word next to it. Fields that are wrong say what is wrong, in words, under the field. The typeface is Atkinson Hyperlegible Next, chosen because its digits are built to be told apart. Times are shown in 12-hour form only, and a time typed without am or pm is read as the next one coming, with a note saying how it was read.

## Run it

Requirements: Node 20+, and a Firebase project with AI Logic (Gemini Developer API) enabled.

```bash
npm install
cp .env.example .env.local   # fill in your Firebase web config and reCAPTCHA site key
npm run dev
```

For local development, register an App Check debug token and put it in `.env.development.local` (see `.env.example`). That file is only loaded by the dev server, so the token cannot end up in a production build.

### Android

Requirements: Android Studio (or its JDK and the Android SDK), and an Android app registered in the same Firebase project with its `google-services.json` placed in `android/app/`.

```bash
npm run android:web
```

```bash
cd android && ./gradlew :app:assembleDebug
```

The first command builds the shared interface into the app's assets; the second builds the app. In a debug build App Check uses the debug provider: the token it prints in Logcat has to be registered under App Check in the Firebase console.

On-device reading needs desktop Chrome with the built-in Gemini Nano model available. Without it, text falls back to the cloud and photos ask for consent first. Open `http://localhost:5173/?eval` to run the evaluation.

```bash
npm test         # tests for the arithmetic and the reading checks
npm run build    # production build
```

## Status and honest limits

- It has not yet been tried by people with dyscalculia. The design choices (pictures before digits, a typeface with distinct numerals, no model-written numbers) are informed guesses until it has.
- On unseen real photos the web app was right about half the time in the cloud and a third of the time on-device in desktop Chrome. On a Pixel 11 Pro the on-device model did much better on the same photos (see above), but that run was not blind. Busy departure screens are still read wrongly.
- On-device reading needs desktop Chrome, or the Android app on a phone with Gemini Nano. In a phone's browser the same code uses the cloud, with consent for each photo.
- An on-device read takes about 7 seconds on a recent laptop, and the first one in a session is slower while the model loads.
- The cloud model's free tier allows 15 reads a minute. When that is used up the app says the cloud reader is busy.
- Numbers are not marked on the photo itself; the photo is shown beside the fields instead.
- The live camera viewfinder has only been tried where no camera was available (it falls back to choosing a photo). It has not been tried with a real camera yet.
- No real bill or payslip has been tested, although bills are the main use case. That needs photos nobody publishes.
- Cash suggestions cover USD, CAD, AUD, GBP, EUR, INR and JPY. Tax is a single percentage the person types in.
- NumberLens is an aid, not advice. Important amounts should be checked with someone you trust.

## What was built during the submission period

Everything in this repository was written during the hackathon, with an AI coding assistant. No pre-existing code is included beyond open-source dependencies (React, Vite, the Firebase JS SDK, and the Atkinson Hyperlegible Next typeface).

## Licence

[Apache 2.0](LICENSE)
