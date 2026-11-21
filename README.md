<p align="center"><img src="docs/logo.png" alt="NumberLens: see what the numbers mean" width="420"></p>

# NumberLens

**See what the numbers mean.** NumberLens is a private number translator for people with dyscalculia. Show it a bill, a bank letter, a receipt or a price, and it turns the numbers into a picture you can count: days on a calendar, notes and coins, tiles, blocks of time.

Live demo: https://numberlens-aid.web.app · Android app: [download the APK](https://github.com/gowtham0992/numberlens/releases)

Built for [#BuildHybridAI 2026](https://firebasehybridaihackathon.devpost.com/) with the Firebase AI Logic hybrid inference SDK.

## Who it is for

Dyscalculia is a specific difficulty with numbers: sizes, sums, percentages and time do not "land" the way they do for most people. It is not about intelligence, and a calculator or a search engine does not fix it, because they answer a number with another number.

NumberLens answers the questions numbers raise in a day:

- A bill: how much, by when, and is it more than usual?
- A basket or a receipt: do I have enough, what do I hand over, and what if I put something back?
- "30% off", or "was $16, now $11": what do I pay?
- "3 for $5" or "$1.89 each": which is cheaper?
- A restaurant bill: what is my part, with the tip?
- "Departs 3:30 pm": when do I leave, or did I just miss it?

On an Android phone with Gemini Nano, and in desktop Chrome, the photo or text is read on the device and never uploaded. Elsewhere it is read in the cloud, and the app asks before any photo is sent.

## What the first person to try it said

A friend of the developer who has dyscalculia tried the web app: the examples, a bill, a shared dinner and a bus time. He asked not to be named. In his words:

> "I liked seeing the amount and how many days were left in one big line. The calendar underneath helped too. I could see today and the day it was due without having to count the squares."

> "It said '$24.33 each' and told me the tip was already in there. That's exactly what I'd want to know at the table."

> On "Leave by 3:15 pm": "I'd use that."

> "I didn't feel rushed."

He also asked for two changes, and both were made the same day:

- The bus time was labelled "Then". "I had to look back up to remember what happened then. 'Your bus leaves at 3:30' would feel more like someone answering me." Every time is now introduced by a whole phrase: "The bus is at 3:30 pm".
- Under the shared dinner, the app invited him to tap an item to put it back. "We'd already eaten the dinner!" A shared bill is now a plain list of what was on it.

This is one person, and a friend, not a study.

## What the design is based on

One person with dyscalculia has tried NumberLens so far (above). Beyond that, the design leans on what people with dyscalculia have written about their days, and on published guidance. Three things in the app changed because of it.

- **There is no clock face.** In the first-hand accounts we read, and in the British Dyslexia Association's list of adult difficulties, reading an analogue clock and judging how long something takes are among the everyday difficulties that come up most often, alongside money. The first version drew the wait as a clock with two hands. It now gives the time to leave in words ("Leave by 3:10 pm"), with the wait as blocks to count: fives, quarter hours or hours. Nothing counts down.
- **Nothing has to be typed to get an answer.** Government guidance for dyscalculia says not to make people remember or retype numbers. Minutes to get there, people sharing a bill and the tip are one-tap choices, and a photo fills in the rest.
- **Pictures come in small groups.** Adults with dyscalculia take in about three things at a glance rather than four ([Gliksman and Henik, 2019](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6634361/)). Blocks of five minutes and shares of a bill sit in threes (four people as two and two). Two groupings are larger than that on purpose, because they match something familiar: quarter hours sit in fours, one group to the hour, and the ten price tiles sit in two fives.

The wording is adapted from the same sources: 12-hour times with am and pm, "midday" and "midnight" by name, "6 hours 30 minutes" not "6.5 hrs", and every picture with a sentence beside it ([NHS service manual](https://service-manual.nhs.uk/content/numbers-measurements-dates-time), [DWP and HMRC dyscalculia poster](https://github.com/abbott567/dyscalculia-poster), [W3C cognitive accessibility guidance](https://w3c.github.io/coga/content-usable/)).

Two cautions. The evidence for countable pictures is from adults with low numeracy in general ([a 2009 study of icon arrays for medical risks](https://pmc.ncbi.nlm.nih.gov/articles/PMC2775772), not prices or time), not from people with dyscalculia, and we found no trial of any aid like this in adults with dyscalculia. Estimates of how common dyscalculia is range from 3 to 7 in every 100 people ([Haberstroh and Schulte-Körne, 2019](https://pubmed.ncbi.nlm.nih.gov/30905334/)).

## Two platforms, one set of sums

| | Web (Chrome) | Android |
|---|---|---|
| On-device model | Gemini Nano through Chrome's built-in AI | Gemini Nano through AICore |
| SDK | Firebase AI Logic for web (`firebase/ai`) | Firebase AI Logic for Android (`firebase-ai` + `firebase-ai-ondevice`) |
| Where on-device runs | Desktop Chrome | Recent phones (Pixel 10 and 11, Galaxy S25 and S26, and others) |
| App Check | reCAPTCHA Enterprise | Play Integrity |

The Android app ([`android/`](android/)) has its own screens, written in Jetpack Compose with Material 3 ([`Screens.kt`](android/app/src/main/java/com/numberlens/app/Screens.kt)): the home screen, the switch that keeps reads on the phone and the state of the on-device model, the list of saved bills with the days left as a bar, the camera ([`CaptureActivity.kt`](android/app/src/main/java/com/numberlens/app/CaptureActivity.kt), CameraX), and the top bar and Back navigation. They use the same typeface as the web app, bundled in the app. Every read runs in Kotlin through the Firebase AI Logic Android SDK ([`MainActivity.kt`](android/app/src/main/java/com/numberlens/app/MainActivity.kt)).

One part is shared with the web app and shown inside the native screens: the answer, with its countable picture. That is a deliberate trade. The routing table, the prompt, the checks on what the model returns, all the arithmetic and the pictures exist once and are tested once, so the phone and the browser cannot give different answers to the same numbers. The native screens send taps to that shared code ("read this text", "open that bill") and are told what to show. Inside the app the shared page can load nothing but the app's own files. What is native beyond the screens: inference with output constrained by a schema generated from [`Reading.kt`](android/app/src/main/java/com/numberlens/app/Reading.kt) (`generateObject`), App Check, Remote Config, the on-device model's download and status, speech through Android's own text-to-speech, and "share a photo to NumberLens" from other apps.

Android matters for more than the platform count. A phone is where receipts and price tags are, and on Android the on-device model can read a photo there. On the web, on-device reading is limited to a desktop.

**Tested on a real Pixel 11 Pro (Android 17):** the phone offered Gemini Nano 4 (`nano-v4-full`) and the app started in private mode by itself. Typed text, a photo from the in-app camera, a photo picked from the gallery and a photo shared in from Google Photos were each read with `ONLY_ON_DEVICE` and reported by the SDK as served on-device, in about 6 seconds. "Hear it" (Android text-to-speech) and the Back button were tried by hand. Measured results are below.

**Tested on a Pixel 10 Pro emulator**, which has no on-device model: `PREFER_ON_DEVICE` logged that the model was not available and fell back to the cloud.

The native camera screen was tried on the Pixel with two online order pages on a laptop screen, read on-device. The first answer was wrong (the model took an offered add-on for something bought). The second order was first declined: the model missed the product price and read only the discount and fees. The app now falls back to the order's own printed total in that case and flags the list; on a re-read of the same photo it answered $16.39, which is right, with the list flagged for checking. Online order pages, with offers and discounts mixed in, are clearly harder than paper receipts. One more pass of all 26 test photos through the current photo code gave the same per-photo results as the table below.

The current build was checked on the Pixel on 21 November: one more pass of all 26 test photos read on-device with the same per-photo results as the table below, and two typed sentences were read on-device and answered with a shared bill ("$21.15 each" for four) and a time to leave ("Leave by 1:10 am").

The build with the native Compose screens was checked on the Pixel on 21 November. The home screen opened with "Keep it on this phone" switched on by itself. All 26 test photos were read on-device through it, each with the same result as in the table below (23 right, 2 flagged, 1 wrong in that pass). A bill typed into the native field was read on-device, saved, and shown on the native bills list, and opened again from it. The camera was opened from the native home screen and from the top bar, and its photo was read on-device.

Two things that run found were fixed. The phone's model turned "due 3 December" into "2024-03-03"; the app flagged the date rather than use it, and for typed text the date is now taken from the sentence by plain code. And a photo with nothing readable in it used to leave the previous answer on screen above the new photo; a new photo now starts from an empty answer.

**Not yet tested on Android:** a cold start in airplane mode, and the model download on a phone that does not already have it. A screen reader, large text, and a camera in use by another app have not been exercised.

## How it differs from asking a chatbot or a search engine

- **The answer can be counted.** Not "$28", but ten tiles with three taken off.
- **The sums are done by code.** A model reads the numbers; tested TypeScript does all the arithmetic. People who cannot check a sum should not be handed one a model made up.
- **It says when it could not read something** and leaves that box blank, with the photo beside it, instead of filling in a plausible figure.
- **Private papers can stay on the device.**

Whether that difference matters in daily life has been tried by one person with dyscalculia, not tested with many. See [Limits](#limits).

## Things you can do with the answer

- **Count with me.** One button steps a ring across the picture, piece by piece, saying each one aloud: the running price across the tiles, each note and coin, each day until a bill is due. The numbers on screen never move or flicker; only the ring travels.
- **Put something back.** In "Do I have enough", tap any item to set it aside and see at once whether the rest fits, and what to hand over.
- **Share a bill.** Tap how many people are paying and a tip, or type "dinner came to $84.60 for 4 of us". The answer is your part, drawn as one block per person with yours marked, and "do I have enough" is then about your part. A number only counts as people when the words say so: "split 2 pizzas" and "split 50/50" do not divide the bill by 2 pizzas or by 50. Each part is rounded up so the bill is always covered. The split is picked out and worked out by code, not by the model.
- **Know when to leave.** Tap how many minutes it takes you to get there, and "how long until" becomes "Leave by 3:10 pm", with the time that is yours solid and the time spent getting there striped.
- **See where it was read.** Every answer shows two places, this device and the cloud, with one lit, and says in words whether anything was sent.
- **Point the camera.** On Android this is the app's own camera screen (CameraX): a frame to fill, one large shutter that freezes the picture the moment you tap, and a way to pick a photo instead. On the web it is a live viewfinder in a dialog.
- **Keep the photo in view.** After a read, the photo stays above its answer, with a link to check the numbers against it.
- **Save a bill.** A bill can be saved to a list kept only on this device, soonest first, with the days left drawn as a bar and a "Paid" button to clear it.

## How it works

1. **Read.** A model reads the numbers out of a photo or a sentence and returns them as structured data. It is told to copy, never to calculate.
2. **Check.** Every figure the model returns is re-parsed and range-checked in code ([`src/engine/interpret.ts`](src/engine/interpret.ts)). A figure that does not hold up is left blank and its box is marked "I could not read this". Nothing is filled in with a guess: no default quantity, no default unit, no default currency, no default time.
3. **Compute.** All arithmetic is plain, tested TypeScript ([`src/engine/engine.ts`](src/engine/engine.ts)). No model ever does a sum.
4. **Show.** The answer fills the screen as one sentence and one picture that can be counted:
   - a sale price is ten tiles, with the ones taken off shown striped;
   - "which is cheaper" builds the same amount from each pack, side by side, with what each costs;
   - "do I have enough" shows the basket against your money, then the notes and coins to hand over and the change to expect;
   - a wait is the time to leave in words, plus blocks of time to count;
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
| The device has no built-in model (phone browsers, older phones and computers) | Read a photo | `ONLY_IN_CLOUD`, after a per-photo yes | The app asks before each photo is sent instead of sending it silently. Remote Config can switch this route off. |
| The device has no built-in model yet | Read typed text | `PREFER_ON_DEVICE` | If the model finishes downloading while the app is open, the next read stays on the device with no change for the person. |
| Always | The sums, and the words of the answer | No model | See "What we tried and removed". |

An earlier version had a fifth route for long pasted documents. Nothing in the product needed it, so it was removed rather than kept to make the list longer.

Every answer says where its numbers were read: this device, the cloud, or typed by hand.

### Privacy guard

`ONLY_ON_DEVICE` is a promise, so the app enforces it twice in [`src/ai/models.ts`](src/ai/models.ts): it refuses to call the SDK unless the browser reports the on-device model as available (having the API is not enough: a model still downloading could let the request reach the network), and it discards any response whose `inferenceSource` is not `ON_DEVICE`. This guards against [firebase-js-sdk#10635](https://github.com/firebase/firebase-js-sdk/issues/10635), where `ONLY_ON_DEVICE` can reach the cloud on browsers without a built-in model.

### Photos

Every photo is shrunk to 1600 px and re-encoded as JPEG in the browser before any model sees it. That keeps a 12 MB phone photo from being uploaded to read a price tag, and it means WebP photos work on-device, where the adapter accepts only JPEG and PNG.

## Measured, not assumed

All 26 test photographs were run through the Android app on a real Pixel 11 Pro, in `ONLY_ON_DEVICE` mode with schema-constrained output, three times each. The raw model outputs are in [`eval-results/pixel-11-pro-on-device.json`](eval-results/pixel-11-pro-on-device.json); [`eval-results/phone.test.ts`](eval-results/phone.test.ts) scores them with the app's own checks, and `npm test` prints the table.

A read is **right** when every checked figure is exact, **declined** when the app shows no answer or flags a number for checking, and **wrong** when it would show an answer that is not right.

| 78 on-device reads on a Pixel 11 Pro | Right | Declined or flagged | Wrong answer shown |
|---|---|---|---|
| Receipts, price labels, bills and single signs (20 photos, 60 reads) | 56 | 1 | 3 |
| Station departure boards (6 photos, 18 reads) | 12 | 6 | 0 |
| **All** | **68** | **7** | **3** |

- **The three wrong answers are one photo:** a shelf label showing 419 with the pence as a tiny raised "99". The model read 419 each time.
- **Departure boards** are the hard case. Two busy boards are flagged on every run rather than answered: the app marks a departure photo when the clock and the departure come out the same, or when no clock was read, and shows no wait until the person has checked.
- **Each photo gave the same result on every run.** One read timed out and is counted as declined.

**This is not a blind test.** These photographs were also used to improve the app, and several rules in the code exist because of them. The same photographs first scored far lower: ten of them, unseen at the time, were read correctly 5 times out of 10 in the cloud and 2 to 4 out of 10 in desktop Chrome's on-device model. That earlier run, and the fixes that followed, are in the git history. A fair score needs photographs the app has never seen, including real bills, which have not been tested at all.

The evaluation page (`?eval` on the web app) runs the same cases, plus 16 typed sentences, down the cloud and the Chrome on-device paths. All photographs are freely licensed, from Wikimedia Commons: [development set](test-images/real/SOURCES.md), [later set](test-images/blind/SOURCES.md).

## What we tried and removed

An earlier version asked the model to rephrase the answer in one friendly sentence, with a filter that rejected any sentence containing a number the engine had not produced. On-device, the model wrote that *saving $30* was "about a week's worth of groceries" when the engine's answer was that the *$90 price* was. Every number was real, so the filter passed it, but it was attached to the wrong thing. For someone who cannot sanity-check a figure, that is the worst kind of error. The feature was removed. Every number is now worked out by code and every sentence is assembled by code. The only words that come from the model are names (an item, a shop) and the currency code; they are checked, shown as read, and can be edited.

The wait until a departure was first drawn as a clock face with two hands and a shaded slice. Reading an analogue clock is among the everyday difficulties adults with dyscalculia describe most often, so the picture meant to help was one that many of them could not read. It was replaced with the time to leave in words and blocks to count.

## Works with no signal

NumberLens is an installable web app with an offline shell ([`public/sw.js`](public/sw.js)).

The page itself is never cached by the host, so a new release shows at once; the saved copy is only used when the server cannot be reached.

This was tested by serving the production build, opening it once in Chrome, then stopping the server and reloading. The first attempt showed a blank page: the saved script was being skipped because the cache lookup honoured the `Vary` header. With that fixed, the app loaded with the server unreachable and read a typed bill on-device ("Numbers read on this device").

The limit of that test: the computer itself was still online, so it shows the app needs nothing from its own server, not that it survives airplane mode. Firebase start-up with the network fully off has not been tested.

## Firebase products used

- **Firebase AI Logic** (`firebase/ai`): hybrid inference with Gemini Nano in Chrome and a Gemini cloud model, four inference modes each chosen for a stated reason, and schema-constrained output on both platforms (the same fields; on Android the schema is generated from `Reading.kt`, and only an on-device-only read may retry without the schema if the phone's model rejects it; the shared code checks every field either way).
- **App Check**: enforced for Firebase AI Logic, with **replay protection** also enforced: both apps ask for limited-use tokens (`useLimitedUseAppCheckTokens`), so each cloud request carries a token that can be spent once. reCAPTCHA Enterprise on the web, Play Integrity in the Android release build, a debug token in development. Started at page load so the token is ready before the first read.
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

A release build (`./gradlew :app:assembleRelease`) is signed with the key named in `android/keystore.properties`, which is not in the repository, and uses Play Integrity for App Check. The debug App Check provider is compiled into debug builds only. The app is not on Google Play, so the project's App Check settings accept an app that Play does not recognise, as the Firebase guide describes for apps distributed outside Play. **Status:** the signed release build was run on a real Pixel 11 Pro on 21 November. A bill typed in was read on-device (`ONLY_ON_DEVICE`), and with the switch off another was read in the cloud (`PREFER_IN_CLOUD`), which means App Check accepted the build through Play Integrity with replay protection enforced. That build is the download on the [releases page](https://github.com/gowtham0992/numberlens/releases). On an emulator the cloud read is refused, because Play Integrity cannot vouch for an emulator.

On-device reading needs desktop Chrome with the built-in Gemini Nano model available. Without it, text falls back to the cloud and photos ask for consent first. Open `http://localhost:5173/?eval` to run the evaluation.

```bash
npm test         # tests for the arithmetic and the reading checks
npm run build    # production build
```

## Limits

- **Tried by one person with dyscalculia, a friend of the developer.** He used the web app's examples and typed sentences, not photos. The rest of the design follows first-hand accounts and published guidance, which is not the same as many people using it.
- **No real bill or payslip has been tested**, only a synthetic letter and typed sentences.
- **Busy departure boards** are flagged for checking more often than they are answered. Frame one line of the board.
- **On-device reading** needs the Android app on a phone with Gemini Nano, or desktop Chrome. In a phone's browser the same interface uses the cloud, with consent for each photo.
- **Cash suggestions** cover USD, CAD, AUD, GBP, EUR, INR and JPY. Tax is one percentage the person types in.
- NumberLens is an aid, not advice. Important amounts should be checked with someone you trust.

## What was built during the submission period

Everything in this repository was written during the hackathon, with an AI coding assistant; the first commit is dated 16 November 2026. No pre-existing code is included beyond open-source dependencies (React, Vite, the Firebase JS and Android SDKs, AndroidX and CameraX, and the Atkinson Hyperlegible Next typeface).

## Licence

[Apache 2.0](LICENSE)
