import manifest from './avatar-manifest.json' with { type: 'json' };
import rules from './rules.json' with { type: 'json' };

export const normalizeMeaning = text => text.normalize('NFKC').toLowerCase()
  .replace(/[’‘]/g, "'").replace(/[-–\s]+/g, ' ').trim();

const categories = { subject: 'subject', owner: 'subject', body: 'body', symptom: 'symptom',
  condition: 'symptom', feeling: 'symptom', medicine: 'medicine', action: 'action', unit: 'time', time: 'time' };

export const vocabulary = manifest.assets.map(([gloss, file, en, metadata = {}]) => {
  const ms = metadata.ms ?? normalizeMeaning(gloss);
  const category = metadata.category ?? Object.keys(categories)
    .find(key => Object.values(rules.lexicons[key]).includes(gloss));
  return {
    concept_id: gloss, gloss, file, en, ms,
    category: categories[category] ?? category ?? (/^\d+$/.test(gloss) ? 'quantity' : 'concept'),
    aliases_en: [...new Set([en, ...(metadata.aliases_en ?? [])])],
    aliases_ms: [...new Set([ms, ...(metadata.aliases_ms ?? [])])],
    phrases: metadata.phrases ?? [],
    restrictions: metadata.restrictions ?? [],
    validation: manifest.validation,
  };
});
