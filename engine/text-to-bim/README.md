# Text-to-BIM prototype

The web workbench accepts English, Bahasa Melayu or mixed-language text, including
browser speech transcripts. The clinician reviews the original, interpretation,
glosses and status before any video plays.

1. `semantics.mjs` tries complete local constructions, using the provisional
   formulas, phrase-level semantic constructions and compositional grammar.
2. For unresolved input, the existing server-side ILMU endpoint receives the
   source and the manifest-derived registry. It returns a meaning and structured
   clauses; the browser builds the glosses itself. No model filename is used.
3. The browser checks question intent, negation, quantities, time and other
   critical details. A rewrite that passes these checks and independently
   produces the proposed clips can be played after the user confirms its
   meaning against the original. Unverified drafts remain blocked. Requests are time-limited;
   simultaneous identical requests share the same in-flight result without
   retaining completed patient messages in a cache.
4. `playback.mjs` resolves gloss IDs to clips. `SUPPORTED` allows a
   clinician-confirmed prototype preview. `REVIEW_REQUIRED` shows a candidate
   and limitation; `UNSUPPORTED` identifies a missing asset or concept.
   Blocked plans return to editing without playing a partial sequence.

The asset manifest is the registry's source of truth. An optional fourth element
on each manifest row supplies aliases, category, phrases and contextual
restrictions. Metadata never creates a clip. `QUESTION` is an explicit
*soalan* clip used as a demo opener before supported questions. It does not
replace lexical interrogatives or establish that the sequence is validated BIM.
The player does not synthesize sentence-level facial expressions.

The standalone `index.mjs` API still exposes the 15 provisional formulas and
their original candidate gloss notation. It does not authorize playback.
Neither the formulas nor generated sequences are clinically or linguistically
validated. A working video sequence does not establish BIM fluency or accuracy.

Run `npm test` for the engine and the five consultation groups, and run
`npm run test:e2e` against the local app for browser playback and confirmation.
