<p align="center">
  <img src="docs/logo.png" alt="NumberLens: see what the numbers mean" width="440">
</p>

<p align="center">
  <b>For people with dyscalculia, a bill is just digits.</b><br>
  Show NumberLens a bill, a receipt or a price tag, and it answers with a picture you can count.
</p>

<p align="center">
  <a href="https://youtu.be/O5GNAk4x4XU"><b>Watch the demo (2:52)</b></a> &nbsp;·&nbsp;
  <a href="https://numberlens-aid.web.app"><b>Try the web app</b></a> &nbsp;·&nbsp;
  <a href="https://github.com/gowtham0992/numberlens/releases/latest"><b>Download for Android</b></a> &nbsp;·&nbsp;
  <a href="#how-it-works">How it works</a> &nbsp;·&nbsp;
  <a href="#measured-not-assumed">Results</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/licence-Apache_2.0-16181d" alt="Licence: Apache 2.0">
  <img src="https://img.shields.io/badge/platforms-Web_·_Android-1d4ed8" alt="Platforms: Web and Android">
  <img src="https://img.shields.io/badge/Firebase_AI_Logic-hybrid_inference-1d4ed8" alt="Firebase AI Logic hybrid inference">
  <img src="https://img.shields.io/badge/tests-209_passing-16181d" alt="209 tests passing">
</p>

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/shots/bill.png" alt="A bill answered as Pay $84.20 in 12 days, with a calendar of the days left" width="210"></td>
    <td align="center" width="25%"><img src="docs/shots/share.png" alt="A shared dinner answered as $24.33 each, with one block per person" width="210"></td>
    <td align="center" width="25%"><img src="docs/shots/leave.png" alt="A departure answered as Leave by 3:10 pm, with blocks of time to count" width="210"></td>
    <td align="center" width="25%"><img src="docs/shots/sale.png" alt="A sale price answered as You pay $28, with ten tiles and three taken off" width="210"></td>
  </tr>
  <tr>
    <td align="center"><b>A bill</b><br>How much, and the days left</td>
    <td align="center"><b>A shared dinner</b><br>My part, with the tip</td>
    <td align="center"><b>A departure</b><br>When to leave</td>
    <td align="center"><b>A sale tag</b><br>Ten tiles, three torn away</td>
  </tr>
</table>

Built for [#BuildHybridAI 2026](https://firebasehybridaihackathon.devpost.com/) with the Firebase AI Logic hybrid inference SDK.

## For judges: 60 seconds, any browser

1. Open **[numberlens-aid.web.app](https://numberlens-aid.web.app)** and tap the example **A sale tag**. You get "You pay $28" and ten tiles with three taken off.
2. Tap **Count with me** to hear the picture counted piece by piece.
3. Tap **How it works** at the top. It shows the routing table the code uses: which inference mode runs for each kind of read, and why.
4. Tap **Show it something** and choose a photo from [`test-images/`](test-images/). In a browser with no built-in model, the app stops and asks before the photo is sent.

No account is needed. If you cannot run it, the [video](https://youtu.be/O5GNAk4x4XU) shows each path on real hardware: on-device read at 0:22, airplane mode at 0:43, ask-before-upload at 1:07, cloud read on the phone at 1:23.

| Judging criterion | Where to look | The proof |
|---|---|---|
| Technological implementation | [Hybrid inference](#hybrid-inference-which-read-runs-where), [`src/ai/routes.ts`](src/ai/routes.ts), [`src/ai/models.ts`](src/ai/models.ts) | Four inference modes chosen by one table; a guard that discards any `ONLY_ON_DEVICE` answer not served on the device; 209 tests |
| Design | [Design](#design-built-from-what-people-with-dyscalculia-say) | Pictures you can count, no clock face, nothing to type; two changes made the day a tester asked for them |
| Potential impact | [What the first person to try it said](#what-the-first-person-to-try-it-said), [Results](#measured-not-assumed) | A person with dyscalculia, quoted; 78 on-device reads on a Pixel 11 Pro, with the wrong ones counted |
| Quality of the idea | [How it works](#how-it-works) | The AI is read-only: it reads numbers, and code does every sum and writes every sentence |

**What ran where**

| Path | Inference mode | Hardware | When | Result |
|---|---|---|---|---|
| Photo read, private | `ONLY_ON_DEVICE` | Pixel 11 Pro, Gemini Nano through AICore | 21 and 26 November | Served on the device; 78 scored reads in [`eval-results/`](eval-results/) |
| The same, with no network | `ONLY_ON_DEVICE` | Pixel 11 Pro, airplane mode, Wi-Fi off, app closed and reopened | 26 November | Bill read on the device ([video, 0:43](https://youtu.be/O5GNAk4x4XU)) |
| Photo read, switch off | `PREFER_IN_CLOUD` | Pixel 11 Pro, signed release build | 21 and 26 November | Served by the cloud through App Check with Play Integrity |
| Photo read, no model on the device | `ONLY_IN_CLOUD`, after a yes | Desktop Chrome with no built-in model | 26 November | Consent dialog, then served by the cloud ([video, 1:07](https://youtu.be/O5GNAk4x4XU)) |
| Typed text, private | `ONLY_ON_DEVICE` | Desktop Chrome, Gemini Nano | November | Served on the device |
| On-device read on iPhone | not built | | | NumberLens has no iOS app |

## Why it exists

Dyscalculia is a specific difficulty with numbers: sizes, sums, percentages and time do not "land" the way they do for most people. It is not about intelligence. Estimates range from 3 to 7 people in every 100 ([Haberstroh and Schulte-Körne, 2019](https://pubmed.ncbi.nlm.nih.gov/30905334/)). A calculator or a search engine does not help, because they answer a number with another number.

NumberLens answers the questions numbers raise in a day:

| You have | You want to know | The answer is drawn as |
|---|---|---|
| A bill | How much, by when, is it more than usual? | A calendar of the days left, and a bar against what you usually pay |
| A basket or a receipt | Do I have enough? What do I hand over? | Your money against the total, then the notes and coins |
| A restaurant bill | What is my part, with the tip? | One block per person, yours marked "You" |
| "30% off" | What do I pay? | Ten tiles, with the ones taken off striped |
| "3 for $5" or "$1.89 each" | Which is cheaper? | Both sides built up to the same amount |
| "Departs 3:30 pm" | When do I leave? Did I miss it? | "Leave by 3:10 pm", and blocks of time to count |

Every answer can be read aloud, and **Count with me** steps through the picture piece by piece.

## What the first person to try it said

A friend of the developer who has dyscalculia tried the web app: the examples, a bill, a shared dinner and a bus time. He asked not to be named.

> "It said '$24.33 each' and told me the tip was already in there. That's exactly what I'd want to know at the table."

> "I liked seeing the amount and how many days were left in one big line. The calendar underneath helped too. I could see today and the day it was due without having to count the squares."

> On "Leave by 3:15 pm": "I'd use that." And: "I didn't feel rushed."

He also asked for two changes, and both were made the same day:

- **"Then" became a whole phrase.** The bus time was labelled "Then". "I had to look back up to remember what happened then. 'Your bus leaves at 3:30' would feel more like someone answering me." Every time is now introduced in full: "The bus is at 3:30 pm".
- **No "put it back" on a shared meal.** Under the dinner, the app invited him to tap an item to put it back. "We'd already eaten the dinner!" A shared bill is now a plain list of what was on it.

This is one person, and a friend, not a study.

## How it works

**The AI is read-only.** It reads numbers. It never does a sum, never writes a sentence, and a number that fails a check is left blank, not filled in.

```mermaid
flowchart LR
    A["A photo or<br/>a sentence"] --> B["Gemini reads<br/>numbers only"]
    B --> C["Code checks<br/>every number"]
    C --> D["Code does<br/>the sums"]
    D --> E["A picture<br/>you can count"]
    C -. "in doubt" .-> F["The box is<br/>left blank"]
```

1. **Read.** A model reads the numbers out of a photo or a sentence and returns them as structured data. It is told to copy, never to calculate.
2. **Check.** Every figure is re-parsed and range-checked in code ([`src/engine/interpret.ts`](src/engine/interpret.ts)). A figure that does not hold up is left blank and its box is marked "I could not read this". Nothing is filled in with a guess: no default quantity, unit, currency or time.
3. **Compute.** All arithmetic is plain, tested TypeScript ([`src/engine/engine.ts`](src/engine/engine.ts)).
4. **Show.** One sentence and one picture that can be counted. Amounts are also compared to the person's own yardsticks ("$28 is about 2 hours of your work").
5. **Verify.** The photo stays on screen beside the fields read from it, and every field can be corrected. When a receipt prints its own total, the app checks its lines against it and says so either way.

Two real failures show why the checks matter. The phone's model once turned "due 3 December" into "2024-03-03"; the check refused it, and for typed text the date is now taken from the sentence by code. The cloud model once turned "15% tip" into a $15 item; the tip is now worked out by code.

**How it differs from a chatbot or a search engine**

- **The answer can be counted.** Not "$28", but ten tiles with three taken off.
- **The sums are done by code.** People who cannot check a sum should not be handed one a model made up.
- **It says when it could not read something,** and leaves that box blank with the photo beside it.
- **Private papers can stay on the device.**

## Hybrid inference: which read runs where

One switch, **Keep it on this device**, decides the trade. It is on by default wherever the device has a built-in model.

| When | Inference mode | Why |
|---|---|---|
| The switch is on | `ONLY_ON_DEVICE` | A bill, a payslip or a bank message is private. It is read on the device and never uploaded. If the device cannot do the read, the app says so and nothing leaves. |
| The switch is off, on a device with a model | `PREFER_IN_CLOUD` | The person said this one is not private, so it takes the faster, more accurate path (about 2 to 3 seconds against 7 in our tests). If the cloud cannot be reached, it is read on the device. |
| No model on the device, a photo | `ONLY_IN_CLOUD`, after a yes for that photo | The app asks before each photo is sent. Remote Config can switch this route off. |
| No model on the device yet, typed text | `PREFER_ON_DEVICE` | If the model finishes downloading while the app is open, the next read stays on the device. |
| Always: the sums and the words | No model | See [What we tried and removed](#what-we-tried-and-removed). |

The routing is one object, [`src/ai/routes.ts`](src/ai/routes.ts). It selects the mode for every read and also renders the "How it works" panel inside the app, so what users are told cannot drift from what the code does. Every answer says where its numbers were read: this device, the cloud, or typed by hand.

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/shots/pixel-home.png" alt="The Android home screen on a Pixel 11 Pro with Keep it on this phone switched on" width="220"></td>
    <td align="center" width="33%"><img src="docs/shots/pixel-on-device.png" alt="An answer on the Pixel showing This phone lit and Nothing was uploaded" width="220"></td>
    <td align="center" width="33%"><img src="docs/shots/android-consent.png" alt="The app asking before sending a photo to the cloud" width="220"></td>
  </tr>
  <tr>
    <td align="center"><b>On a Pixel 11 Pro</b><br>The privacy switch turns itself on</td>
    <td align="center"><b>"Read on this phone"</b><br>Every answer says where it was read</td>
    <td align="center"><b>No model on the device</b><br>It asks before a photo leaves</td>
  </tr>
</table>

**Privacy guard.** `ONLY_ON_DEVICE` is a promise, so the app enforces it twice in [`src/ai/models.ts`](src/ai/models.ts). It refuses to call the SDK unless the browser reports the on-device model as available, and it discards any response whose `inferenceSource` is not `ON_DEVICE`. This guards against [firebase-js-sdk#10635](https://github.com/firebase/firebase-js-sdk/issues/10635), where `ONLY_ON_DEVICE` can reach the cloud on browsers without a built-in model.

## Measured, not assumed

All 26 test photographs were run through the Android app on a real Pixel 11 Pro, in `ONLY_ON_DEVICE` mode with schema-constrained output, three times each.

| 78 on-device reads on a Pixel 11 Pro | Right | Declined or flagged | Wrong answer shown |
|---|---|---|---|
| Receipts, price labels, bills and single signs (20 photos, 60 reads) | 56 | 1 | 3 |
| Station departure boards (6 photos, 18 reads) | 12 | 6 | 0 |
| **All** | **68** | **7** | **3** |

A read is **right** when every checked figure is exact, **declined** when the app shows no answer or flags a number, and **wrong** when it would show an answer that is not right.

- **The three wrong answers are one photo:** a shelf label showing 419 with the pence as a tiny raised "99".
- **Departure boards are the hard case.** Two busy boards are flagged on every run rather than answered.
- **Each photo gave the same result on every run.**

**This is not a blind test.** These photographs were also used to improve the app. The same photographs first scored far lower: ten of them, unseen at the time, were read correctly 5 times out of 10 in the cloud and 2 to 4 out of 10 in desktop Chrome's on-device model. A fair score needs photographs the app has never seen. Real paper receipts have been read correctly on the Pixel (see [Limits](#limits)), but they are not part of this scored set.

The raw model outputs are in [`eval-results/pixel-11-pro-on-device.json`](eval-results/pixel-11-pro-on-device.json), [`eval-results/phone.test.ts`](eval-results/phone.test.ts) scores them with the app's own checks, and `npm test` prints the table. All photographs are freely licensed, from Wikimedia Commons: [development set](test-images/real/SOURCES.md), [later set](test-images/blind/SOURCES.md).

## Two platforms, one set of sums

| | Web (Chrome) | Android |
|---|---|---|
| On-device model | Gemini Nano through Chrome's built-in AI | Gemini Nano through AICore |
| SDK | Firebase AI Logic for web (`firebase/ai`) | Firebase AI Logic for Android (`firebase-ai` + `firebase-ai-ondevice`) |
| Where on-device runs | Desktop Chrome | Recent phones (Pixel 10 and 11, Galaxy S25 and S26, and others) |
| Interface | React | Jetpack Compose with Material 3, CameraX |
| App Check | reCAPTCHA Enterprise | Play Integrity |

**The Android app has its own screens** ([`Screens.kt`](android/app/src/main/java/com/numberlens/app/Screens.kt)): the home screen, the privacy switch and the state of the on-device model, the list of saved bills, the camera ([`CaptureActivity.kt`](android/app/src/main/java/com/numberlens/app/CaptureActivity.kt)), and the top bar and Back navigation. Every read runs in Kotlin through the Firebase AI Logic Android SDK ([`MainActivity.kt`](android/app/src/main/java/com/numberlens/app/MainActivity.kt)), with output constrained by a schema generated from [`Reading.kt`](android/app/src/main/java/com/numberlens/app/Reading.kt).

**One part is shared with the web app:** the answer, with its countable picture, shown inside the native screens. That is a deliberate trade. The routing table, the prompt, the checks, the arithmetic and the pictures exist once and are tested once, so the phone and the browser cannot give different answers to the same numbers. Inside the app, the shared page can load nothing but the app's own files.

**What you can do with an answer**

- **Count with me.** A ring steps across the picture, saying each piece aloud. The numbers on screen never move; only the ring travels.
- **Put something back.** With money in hand, tap an item to set it aside and see whether the rest fits.
- **Share a bill.** Tap how many people and a tip, or type "dinner came to $84.60 for 4 of us". A number only counts as people when the words say so: "split 2 pizzas" and "split 50/50" do not divide the bill by 2 pizzas or by 50.
- **Know when to leave.** Tap how long it takes you to get there.
- **Save a bill.** A list kept only on the device, soonest first, with the days left as a bar.
- **Keep the photo in view.** After a read, the photo stays with its answer.

## Design: built from what people with dyscalculia say

Beyond the one person who has tried it, the design leans on first-hand accounts and published guidance. Three things in the app changed because of it.

- **There is no clock face.** In first-hand accounts, and in the British Dyslexia Association's list of adult difficulties, reading an analogue clock and judging how long something takes are among the difficulties that come up most often. The first version drew the wait as a clock with two hands. It now gives the time to leave in words, with blocks to count. Nothing counts down.
- **Nothing has to be typed to get an answer.** Government guidance for dyscalculia says not to make people remember or retype numbers. Travel time, people sharing and the tip are one-tap choices.
- **Pictures come in small groups.** Adults with dyscalculia take in about three things at a glance rather than four ([Gliksman and Henik, 2019](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6634361/)). Shares of a bill sit in threes, and four people as two and two. Two groupings are larger on purpose because they match something familiar: quarter hours in fours, and the ten price tiles in two fives.

The wording is adapted from the same sources: 12-hour times, "midday" and "midnight" by name, "6 hours 30 minutes" not "6.5 hrs", and a sentence beside every picture ([NHS service manual](https://service-manual.nhs.uk/content/numbers-measurements-dates-time), [DWP and HMRC dyscalculia poster](https://github.com/abbott567/dyscalculia-poster), [W3C cognitive accessibility guidance](https://w3c.github.io/coga/content-usable/)).

One caution: the evidence for countable pictures is from adults with low numeracy in general ([a 2009 study of icon arrays for medical risks](https://pmc.ncbi.nlm.nih.gov/articles/PMC2775772)), not from people with dyscalculia, and we found no trial of an aid like this in adults with dyscalculia.

**Accessibility of the app itself.** Text meets WCAG AA contrast. The five questions follow the ARIA tabs pattern. Dialogs are native `<dialog>` elements. Every picture carries the full answer as its accessible name. Meaning never rests on colour alone: what is taken off is striped, and a warning always has a word next to it. The typeface is Atkinson Hyperlegible Next, on the web and in the Android screens, chosen because its digits are built to be told apart.

## What we tried and removed

- **A friendly AI sentence.** An earlier version asked the model to rephrase the answer in one sentence, with a filter that rejected any number the engine had not produced. On-device, the model wrote that *saving $30* was "about a week's worth of groceries" when that was true of the *$90 price*. Every number was real, so the filter passed it, attached to the wrong thing. For someone who cannot sanity-check a figure, that is the worst kind of error. Every sentence is now assembled by code; the only words that come from the model are names and the currency code.
- **The clock face.** The picture meant to help was one that many of the people it was for could not read.
- **A fifth inference route** for long pasted documents. Nothing in the product needed it.

## Firebase products used

- **Firebase AI Logic:** hybrid inference with Gemini Nano on-device and a Gemini cloud model, four inference modes each chosen for a stated reason, and schema-constrained output on both platforms. On Android, only an on-device-only read may retry without the schema if the phone's model rejects it; the shared code checks every field either way.
- **App Check:** enforced for Firebase AI Logic, with **replay protection** also enforced. Both apps ask for limited-use tokens (`useLimitedUseAppCheckTokens`), so each cloud request carries a token that can be spent once. reCAPTCHA Enterprise on the web, Play Integrity in the Android release build, a debug token in development.
- **Remote Config:** `cloud_model` changes the cloud model without a release, and `cloud_photo_enabled` is a kill switch for the cloud photo route.
- **Hosting:** the live web app.

## Run it

Requirements: Node 20 or later, and a Firebase project with AI Logic (Gemini Developer API) enabled.

```bash
npm install
cp .env.example .env.local   # fill in your Firebase web config and reCAPTCHA site key
npm run dev
```

```bash
npm test         # 209 tests for the arithmetic and the reading checks
npm run build    # production build
```

For local development, register an App Check debug token and put it in `.env.development.local` (see `.env.example`). That file is only loaded by the dev server, so the token cannot end up in a production build. Open `http://localhost:5173/?eval` to run the evaluation page.

<details>
<summary><b>Build the Android app</b></summary>

Requirements: Android Studio (or its JDK and the Android SDK), and an Android app registered in the same Firebase project with its `google-services.json` placed in `android/app/`.

```bash
npm run android:web
```

```bash
cd android && ./gradlew :app:assembleDebug
```

The first command builds the shared answer screen into the app's assets; the second builds the app. In a debug build App Check uses the debug provider: the token it prints in Logcat has to be registered under App Check in the Firebase console.

A release build (`./gradlew :app:assembleRelease`) is signed with the key named in `android/keystore.properties`, which is not in the repository, and uses Play Integrity for App Check. The debug App Check provider is compiled into debug builds only. The app is not on Google Play, so the project's App Check settings accept an app that Play does not recognise, as the Firebase guide describes for apps distributed outside Play.

</details>

<details>
<summary><b>Testing notes: what was run, and where</b></summary>

**On a real Pixel 11 Pro (Android 17).** The phone offered Gemini Nano 4 (`nano-v4-full`) and the app started in private mode by itself. Typed text, a photo from the camera, a photo picked from the gallery and a photo shared in from Google Photos were each read with `ONLY_ON_DEVICE` and reported by the SDK as served on-device, in about 6 seconds. "Hear it" and the Back button were tried by hand.

**The build with the native Compose screens,** on the Pixel on 21 November. The home screen opened with "Keep it on this phone" switched on by itself. All 26 test photos were read on-device through it, each with the same result as in the table above. A bill typed into the native field was read on-device, saved, shown on the native bills list, and opened again from it. The camera was opened from the home screen and from the top bar, and its photo was read on-device.

**The signed release build,** on the Pixel on 21 November. A bill typed in was read on-device (`ONLY_ON_DEVICE`), and with the switch off another was read in the cloud (`PREFER_IN_CLOUD`), which means App Check accepted the build through Play Integrity with replay protection enforced. The file on the [releases page](https://github.com/gowtham0992/numberlens/releases) is a later build of the same app, with the new icon and two wording changes. It was installed on the Pixel on 26 November, and every phone shot in the [demo video](https://youtu.be/O5GNAk4x4XU) was recorded on it.

**On a Pixel 10 Pro emulator,** which has no on-device model: `PREFER_ON_DEVICE` fell back to the cloud, and the camera screen's handling of a refused permission was checked. The release build's cloud read is refused there, because Play Integrity cannot vouch for an emulator.

**Online order pages.** The camera was tried on the Pixel with two online order pages on a laptop screen. The first answer was wrong: the model took an offered add-on for something bought. The second was first declined; the app now falls back to the order's own printed total and flags the list, and on a re-read it answered $16.39, which is right. Order pages, with offers and discounts mixed in, are clearly harder than paper receipts.

**The offline shell.** NumberLens is an installable web app ([`public/sw.js`](public/sw.js)). It was tested by serving the production build, opening it once in Chrome, then stopping the server and reloading: the app loaded and read a typed bill on-device. The computer itself was still online, so this shows the app needs nothing from its own server, not that it survives airplane mode.

**Airplane mode,** on the Pixel on 26 November. Airplane mode was switched on and Wi-Fi off, and the phone was confirmed to have no route to the internet. The app was force-stopped and reopened, and a photo of a bill was read on the device in about five seconds. The run is in the demo video at 0:43.

**A half-hidden number.** A test bill was made with a stain covering part of the amount. The phone read "$84.20" as "$8" and showed an answer. The checks catch a number that does not hold up; they cannot catch one that is plausible and wrong. That is why the photo stays beside every answer.

**Not yet tested:** the model download on a phone that does not already have it, a screen reader, large text, and a camera in use by another app.

</details>

## Limits

- **Tried by one person with dyscalculia, a friend of the developer.** He used the web app's examples and typed sentences, not photos. The rest of the design follows first-hand accounts and published guidance, which is not the same as many people using it.
- **Real paper receipts work, but they are not in the scored table.** The developer photographed his own receipts with the Pixel and they were read correctly on the device. The photos are not published, because real receipts and bills are private, so the scored results above use freely licensed test photographs instead.
- **A number that is partly hidden can be misread and still shown.** A blank box means a check failed; it does not mean every wrong read is caught. Keep the photo in view.
- **Busy departure boards** are flagged for checking more often than they are answered. Frame one line of the board.
- **On-device reading** needs the Android app on a phone with Gemini Nano, or desktop Chrome. In a phone's browser the same interface uses the cloud, with consent for each photo.
- **Cash suggestions** cover USD, CAD, AUD, GBP, EUR, INR and JPY. Tax is one percentage the person types in.
- NumberLens is an aid, not advice. Important amounts should be checked with someone you trust.

## What was built during the submission period

Everything in this repository was written during the hackathon, with an AI coding assistant; the first commit is dated 16 November 2026. No pre-existing code is included beyond open-source dependencies (React, Vite, the Firebase JS and Android SDKs, AndroidX and CameraX, and the Atkinson Hyperlegible Next typeface).

## Licence

[Apache 2.0](LICENSE)
