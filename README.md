# NumberLens

**See what the numbers mean.** NumberLens is an aid for people with dyscalculia. Show it a price tag, a receipt or a timetable and it turns the numbers into a picture: a bar you can see, blocks you can count, a sentence in plain words.

Live demo: https://numberlens-aid.web.app

Built for [#BuildHybridAI 2026](https://firebasehybridaihackathon.devpost.com/) with the Firebase AI Logic hybrid inference SDK.

## The problem

Dyscalculia is a specific difficulty with numbers: sizes, sums, percentages and time do not "land" the way they do for most people. It is not about intelligence, and a calculator does not fix it, because a calculator answers with another number. Everyday moments are the hard part:

- "30% off" on a tag: is that a lot? What do I pay?
- Two pack sizes on a shelf: which is cheaper?
- A basket and a ten in my hand: do I have enough?
- "Departs 3:30 pm": how long is that from now?

NumberLens answers those four questions, and answers each one as a picture first.

## How it works

1. **Read.** A model reads the numbers out of a photo or a sentence and returns them as structured data. It is told to copy, never to calculate.
2. **Check.** Every figure the model returns is re-parsed and range-checked in code. Anything that does not hold up is dropped, and the app says it could not read the photo rather than guessing.
3. **Compute.** All arithmetic is plain, tested TypeScript ([`src/engine/engine.ts`](src/engine/engine.ts)). No model ever does a sum.
4. **Show.** The answer is drawn as a length, an area or a count, with the digits as labels. Amounts are also compared to the person's own yardsticks ("$28 is about 2 hours of your work").
5. **Correct.** Everything the model read is shown in an editable form, so a misread can be fixed in one tap.

## Hybrid inference: which job runs where, and why

The routing is one object, [`src/ai/routes.ts`](src/ai/routes.ts). It creates the model instances and also renders the "Where does this run?" table inside the app, so the explanation shown to the user cannot drift from what the code does.

| Job | Inference mode | Why |
|---|---|---|
| Read numbers from a photo | `ONLY_ON_DEVICE` | Payslips, bank screens and prescriptions are private. The photo never leaves the device, and it works with no signal. |
| Read a photo when the device has no built-in model | `ONLY_IN_CLOUD`, after a per-photo yes | Some devices cannot run a model. The app asks before each photo is sent instead of falling back silently. |
| Read numbers from typed or pasted text | `PREFER_ON_DEVICE` | Fast and free on-device; falls back to the cloud so it works everywhere. |
| All the sums | No model | Small models get arithmetic wrong, and this audience should never have to check a machine's maths. |
| The words of the answer | No model | See "What we tried and removed". |

Every answer carries a short trail saying where its numbers were read (this device, the cloud, or typed by hand).

### Privacy guard

`ONLY_ON_DEVICE` is a promise, so the app enforces it twice in [`src/ai/models.ts`](src/ai/models.ts): it refuses to call the SDK when the browser has no `LanguageModel`, and it discards any response whose `inferenceSource` is not `ON_DEVICE`. This guards against [firebase-js-sdk#10635](https://github.com/firebase/firebase-js-sdk/issues/10635), where `ONLY_ON_DEVICE` can reach the cloud on browsers without a built-in model.

## What we tried and removed

An earlier version asked the model to rephrase the answer in one friendly sentence, with a filter that rejected any sentence containing a number the engine had not produced. On-device, the model wrote that *saving $30* was "about a week's worth of groceries" when the engine's answer was that the *$90 price* was. Every number was real, so the filter passed it, but it was attached to the wrong thing. For someone who cannot sanity-check a figure, that is the worst kind of error. The feature was removed, and every sentence is now built by code.

## Firebase products used

- **Firebase AI Logic** (`firebase/ai`): hybrid inference with Gemini Nano in Chrome and a Gemini cloud model, structured output on both paths.
- **App Check**: reCAPTCHA Enterprise in production, debug token in development.
- **Remote Config**: the cloud model name can be changed without a redeploy.
- **Hosting**: the live demo.

## Run it

Requirements: Node 20+, and a Firebase project with AI Logic (Gemini Developer API) enabled.

```bash
npm install
cp .env.example .env.local   # fill in your Firebase web config and reCAPTCHA site key
npm run dev
```

For local development, register an App Check debug token and put it in `.env.development.local` (see `.env.example`). That file is only loaded by the dev server, so the token cannot end up in a production build.

On-device reading needs desktop Chrome with the built-in Gemini Nano model available. Without it, text falls back to the cloud and photos ask for consent first.

```bash
npm test         # arithmetic engine tests
npm run build    # production build
```

## Status and honest limits

- Tested so far with typed sentences and clean, synthetic test images (`test-images/`). It has not yet been measured on real camera photos.
- It has not yet been tried by people with dyscalculia. The design choices (pictures before digits, a typeface with distinct numerals, no model-written numbers) are informed guesses until it has.
- The first on-device read in a session is slow (tens of seconds) while the model loads.
- Web only. On-device inference in Chrome is desktop-only today; on a phone the same code uses the cloud paths.
- NumberLens is an aid, not advice. Important amounts should be checked with someone you trust.

## What was built during the submission period

Everything in this repository was written during the hackathon, with an AI coding assistant. No pre-existing code is included beyond open-source dependencies (React, Vite, the Firebase JS SDK, and the Atkinson Hyperlegible Next typeface).

## Licence

[Apache 2.0](LICENSE)
