# Standalone candidate Text-to-BIM engine

```js
import { translate, createTranslator } from './index.mjs';

const result = translate('I have had a fever for three days.');
// gloss: ['3', 'HARI', 'SAYA', 'DEMAM']
// status: 'requires_validation'; readyForPlayback: false
```

Run `npm test` from the project root. Node 22.12+ supports the JSON import attributes used here. There are no runtime dependencies, network calls, patient storage, recognition changes or playback integration.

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
