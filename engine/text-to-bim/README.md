# Standalone candidate Text-to-BIM engine

The candidate engine now also powers the web text-to-BIM workbench through
[playback.mjs](playback.mjs). Its [asset manifest](avatar-manifest.json) covers all
69 supplied avatar clips. `prototypePreviewAvailable` is separate from
`readyForPlayback`: the former permits an explicitly unvalidated, doctor-reviewed
preview with complete clips and no missing concepts; the latter remains
false. ILMU can propose a catalogue entry or a dictionary-only composition, but
cannot bypass missing assets, source/paraphrase validation or doctor review. The original standalone API
and fifteen provisional formulas remain unchanged.

## Manual question marker

Question intent is carried **manually**: every question (formula or ILMU
semantic path) signs a dedicated `QUESTION` avatar clip first, before the
clause content — e.g. `Do you have a fever?` → `QUESTION AWAK DEMAM`.
This replaces facial-cue gating: a single-clip-per-word avatar cannot raise
eyebrows per sentence, so the question signal lives in the hands. Negation
works the same way — `TIDAK` is already a manual sign, so negated sentences
play. Non-manual markers (raised-eyebrows, headshake, directive expression)
are kept as **review annotations** shown to the confirming doctor; they no
longer block playback. Until the `QUESTION` clip is added to the manifest, all
questions correctly report it as a missing asset and stay blocked — recording
and registering that one clip activates the whole question register.

## ILMU-powered semantic translation

[semantics.mjs](semantics.mjs) adds a semantic architecture for natural input
that the regex-based rules reject. ILMU receives the complete animation
manifest, available vocabulary, and grammar constraints, and returns
**structured semantic entities** — intent (statement/question/instruction),
polarity, tense, and clauses with subject, action, signs, quantities,
negation, connector, purpose and time — instead of a paraphrase that must
re-parse identically. Those entities feed the local BIM grammar and animation
construction engine (`constructGloss`), which assembles the gloss sequence and
non-manual markers from verified concepts alone.

A structured semantic validation layer (`interpretSemantics`) then checks,
without requiring exact wording or identical regex parsing:

- every reported sign ID exists in the manifest (hallucinated IDs block);
- quantities in the source (digits and English/Malay number words) survive
  into the analysis, and are 1-10 only;
- negation and question intent match the source, in both directions;
- severity and other unsupported clinical detail is reported, never dropped;
- unsupported subjects, actions, connectors and tenses are rejected;
- missing assets and facial markers still block playback (`planPlayback`).

Synonyms, paraphrases and mixed English/Malay wording are accepted as long as
the meaning-level entities are verified. The local translator remains the
offline fallback and is always tried first; ILMU semantic extraction runs only
for input the local rules cannot parse, and any extractor failure or unusable
analysis falls back to the local draft, clearly labelled. Predefined complete
phrase animations (e.g. `HELLO-AWAK-SAKIT-APA`) resolve before anything else.

## Input-specific composition

[composition.mjs](composition.mjs) adds finite present-tense constructions around
the actual dictionary: subjects, need/want/can, take/go/have/feel/understand,
explicit quantities, today, purpose, and conjunction/causal clauses. Examples:

- `I need an x-ray and surgery.` → `SAYA PERLU SINAR-X DAN BEDAH`
- `I can understand.` → `SAYA BOLEH FAHAM`
- `Saya perlu sinar x dan pil.` → `SAYA PERLU SINAR-X DAN PIL`

The `/api/bim/language/compose` endpoint sends the server-owned dictionary to ILMU.
The model can use existing signs and phrases rather than only selecting one
preset reply. Every ID must exist in the manifest. The client independently parses
the entire source and returned paraphrase; both must produce the same gloss and
marker sequence as the proposal. Unknown fragments, unsupported scope, changed
numbers, missing clips and missing facial cues block the whole sentence. This
expands supported constructions; it does not make arbitrary English/Malay or the
resulting BIM grammar validated. A local draft remains available when ILMU is
unavailable, clearly labelled on confirmation.

For independently recognized literal noun lists, the source wording remains the
caption. If ILMU returns exactly the verified list's signs but invents a subject
or verb in its caption, that caption is discarded. Any changed sign, missing
concept, number or question still blocks preview; a list is never upgraded into
a diagnosis, possession statement or instruction.

```js
import { translate, createTranslator } from './index.mjs';

const result = translate('I have had a fever for three days.');
// gloss: ['3', 'HARI', 'SAYA', 'DEMAM']
// status: 'requires_validation'; readyForPlayback: false
```

Run `npm test` from the project root. Node 22.12+ supports the JSON import attributes used here. There are no runtime dependencies, network calls, patient storage, recognition changes or playback integration. The `/api/bim/language/semantics` endpoint (Python service) performs the ILMU extraction server-side; the browser supplies the constrained vocabulary and validates every returned entity locally.

The previously discussed formulas were not supplied in this task or found in the repository. The fifteen patterns in [rules.json](./rules.json) are **provisional replacements**, not a claim to reproduce the earlier discussion or validated BIM grammar. Qualified BIM users must validate lexical choices, signing order, temporal constructions and facial/head markers before use. Gloss labels are notation, not verified animation asset IDs. Non-manual cues are review annotations, not facial animation commands.

| ID | Candidate construction |
| --- | --- |
| F01 | Subject + symptom |
| F02 | Owner + body part + condition |
| F03 | Subject/owner + location + pain |
| F04 | Subject + general body state |
| F05 | Duration + subject + symptom |
| F06 | Onset time + subject + symptom |
| F07 | Subject + symptom + severity |
| F08 | Negated symptom |
| F09 | Negated body condition |
| F10 | Yes/no symptom question |
| F11 | Pain-location question |
| F12 | Symptom-duration question |
| F13 | Medical instruction |
| F14 | Prohibited action |
| F15 | Symptom-onset question |

## Matching and output

Normalization preserves the source and stores slot spans relative to `normalized`. Whole-clause patterns extract semantic roles, match longest phrases and map synonyms to canonical gloss concepts. JSON output ordering constructs the gloss from those roles; it does not iterate over English words to translate them. Questions and negation carry separate non-manual markers with half-open gloss-token ranges (`start`, `end`). Duration quantities and laterality are preserved. Missing medication doses, frequencies or other details are never invented.

Statuses are `unsupported`, `ambiguous`, `requires_validation` and `translated`. Unknown vocabulary is reported explicitly. A known word in an unsupported construction still produces no gloss. Multiple matching interpretations, uncertain statements, unresolved references and compound/conditional clauses require clarification. Statements with a question mark are not silently treated as assertions. Unsupported/ambiguous input has an empty gloss; a candidate awaiting linguistic validation has an explicitly flagged draft gloss. `readyForPlayback` always remains false: even a reviewed linguistic rule does not establish asset coverage or authorize playback.

## Configure rules

Pass a JSON-compatible rules object to `createTranslator(customRules)`. Add multiword synonyms under `lexicons`, complete anchored construction patterns under `formulas`, and contextual rejection patterns under `ambiguityPatterns`. Pattern placeholders such as `{subject}` and `{symptom}` create semantic slots; literal pattern text is trusted regular-expression syntax. `order` references slots, optional slots (`body?`), literal gloss (`=SAKIT`) or the contextual instruction predicate (`$verb`). Quantities support positive integer digits and the explicitly listed number words only.

Configurations are trusted application code, not patient input. Slot and output references, duplicate IDs and validation state are checked when loading. Set `validation` to `validated` only after review and record `validationEvidence` (reviewer, date and evidence/reference); setting the flag alone is rejected. This does not validate playback or make the engine a general-purpose medical translator. No claim is made that unrecognized paraphrases, dose/frequency constructions or arbitrary English are supported.
