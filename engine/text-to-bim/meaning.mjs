import { normalizeMeaning, vocabulary } from './vocabulary.mjs';

const aliases = new Map();
for (const entry of vocabulary) {
  for (const alias of [...entry.aliases_en, ...entry.aliases_ms, ...entry.phrases]) {
    const key = normalizeMeaning(alias);
    if (!aliases.has(key)) aliases.set(key, new Set());
    aliases.get(key).add(entry.gloss);
  }
}

export function conceptFor(phrase) {
  const candidates = aliases.get(normalizeMeaning(phrase));
  return candidates?.size === 1 ? [...candidates][0] : null;
}

const commands = new Set(['DUDUK', 'REHAT', 'TUNGGU', 'BERDIRI']);
function command(text) {
  if (text === 'take seat') return ['DUDUK'];
  const concept = conceptFor(text);
  if (commands.has(concept)) return [concept];
  if (/^(?:open (?:your )?mouth|buka mulut)$/.test(text)) return ['BUKA', 'MULUT'];
  if (/^(?:(?:drink|consume) (?:(?:a )?small amount of |small amounts of )?water|minum air(?: sedikit)?)$/.test(text)) {
    return ['MINUM', 'AIR', ...(/small amount|sedikit/.test(text) ? ['SEDIKIT-QUANTITY'] : [])];
  }
  if (/^(?:breathe in slowly|tarik nafas perlahan)$/.test(text)) return ['TARIK', 'NAFAS', 'PERLAHAN'];
  if (/^(?:show me where it hurts|tunjuk mana sakit)$/.test(text)) return ['TUNJUK', 'SAKIT', 'MANA'];
  const take = text.match(/^(?:take|ambil) (this medicine|ubat ini|(?:\d+|one|two|three|satu|dua|tiga) (?:pills?|pil))$/);
  if (take) {
    if (/medicine|ubat/.test(take[1])) return ['AMBIL', 'UBAT', 'INI'];
    const count = conceptFor(take[1].split(' ')[0]) ?? ({satu:'1',dua:'2',tiga:'3'})[take[1].split(' ')[0]];
    if (count && /^\d+$/.test(count)) return ['AMBIL', count, 'PIL'];
  }
  return null;
}

/** Full-clause patterns over concepts: unmatched words are never discarded. */
export function matchMeaning(source) {
  const text = normalizeMeaning(source).replace(/[.!?؟]$/, '').trim();
  const question = /[?؟]\s*$/.test(source);
  if (!question) {
    if (text === 'please sit and wait') return { gloss: ['TOLONG', 'DUDUK', 'TUNGGU'] };
    const body = text.match(/^(?:my skin is|kulit saya) (swollen|bengkak|itchy|gatal)$/);
    if (body) return { gloss: ['SAYA', 'KULIT', /itchy|gatal/.test(body[1]) ? 'GATAL-GATAL' : 'BENGKAK'] };
    const symptoms = text.match(/^(i have |i feel |saya (?:ada |rasa )?)(.+)$/);
    if (symptoms) {
      const concepts = symptoms[2].split(/ (?:and|dan) /).map(part => conceptFor(part.replace(/^an? /, '')));
      const symptomsOnly = concepts.every(sign => vocabulary.some(entry => entry.gloss === sign && entry.category === 'symptom'));
      if (symptomsOnly && concepts.length <= 4) {
        return { gloss: ['SAYA', ...concepts.flatMap((sign, index) => index ? ['DAN', sign] : [sign])] };
      }
    }
    if (/^(?:this cream is for your itchy skin|krim ini untuk kulit awak yang gatal)$/.test(text)) {
      return { gloss: ['KRIM', 'INI', 'UNTUK', 'AWAK', 'KULIT', 'GATAL-GATAL'] };
    }
    const need = text.match(/^(?:you (?:need|require)|awak perlu) (?:an? )?(.+)$/);
    if (need && conceptFor(need[1]) === 'SINAR-X') return { gloss: ['AWAK', 'PERLU', 'SINAR-X'] };
    const request = text.match(/^i (?:would like|want) (?:to (?:get|have) )?(?:an? )?(.+?)(?: done)?$/);
    if (request && conceptFor(request[1]) === 'SINAR-X') {
      return { gloss: ['SAYA', 'MAHU', 'SINAR-X'] };
    }
    if (/^(?:you need emergency help now|awak perlu bantuan kecemasan sekarang)$/.test(text)) {
      return { gloss: ['AWAK', 'PERLU', 'BANTUAN', 'KECEMASAN', 'SEKARANG'] };
    }
    const may = text.match(/^(?:you (?:can|may)|awak boleh) (.+?)( now| sekarang)?$/);
    if (may && command(may[1])) return { gloss: ['AWAK', 'BOLEH', ...command(may[1]), ...(may[2] ? ['SEKARANG'] : [])] };
    const polite = text.match(/^(please|sila|jemput|tolong) (.+)$/);
    const negative = (polite?.[2] ?? text).match(/^(?:do not|don't|jangan) (.+)$/);
    const parts = (negative?.[1] ?? polite?.[2] ?? text).split(/ (?:and|dan) /);
    const clauses = parts.map(command);
    if (clauses.every(Boolean) && (!negative || clauses.length === 1)) {
      return { gloss: [...(polite ? ['TOLONG'] : []), ...(negative ? ['JANGAN'] : []),
        ...clauses.flatMap((clause, index) => index ? ['DAN', ...clause] : clause)] };
    }
  }
  const fever = text.match(/^(?:do you have (?:a )?fever|are you running (?:a )?fever|adakah awak demam)( today| hari ini)?$/);
  if (text === 'where does it hurt') {
    return { gloss: ['AWAK', 'SAKIT', 'MANA'], kind: 'where-question' };
  }
  // Scripted demo sequences. Keep the original question as the playback caption
  // for details the individual clips cannot express (choice, range, completion).
  if (text === 'is it your left or right leg') {
    return { gloss: ['KAKI', 'KIRI', 'KANAN'], kind: 'choice-question' };
  }
  if (/^how severe is your pain,? from (?:one|1) to (?:ten|10)$/.test(text)) {
    return { gloss: ['SAKIT', 'BERAPA', '1', '10'], kind: 'quantity-question' };
  }
  if (text === 'have you taken your medicine') {
    return { gloss: ['AWAK', 'AMBIL', 'UBAT'], kind: 'yes-no-question' };
  }
  const onset = text.match(/^(?:when did your (.+) start|since when have you been experiencing (.+))$/);
  if (/^(?:when did your skin start itching|bila kulit awak mula gatal)$/.test(text)) {
    return { gloss: ['BILA', 'SEJAK', 'AWAK', 'KULIT', 'GATAL-GATAL'], kind: 'when-question' };
  }
  const onsetConcept = onset && conceptFor(onset[1] ?? onset[2]);
  if (onsetConcept === 'SAKIT-PERUT') return { gloss: ['BILA', 'SEJAK', 'AWAK', onsetConcept], kind: 'when-question' };
  let gloss;
  if (fever) gloss = [...(fever[1] ? ['HARI-INI'] : []), 'AWAK', 'DEMAM'];
  else if (/^(?:are you tired|adakah awak penat)$/.test(text)) gloss = ['AWAK', 'PENAT'];
  else if (/^(?:is your shoulder swollen|adakah bahu awak bengkak)$/.test(text)) gloss = ['AWAK', 'BAHU', 'BENGKAK'];
  else if (/^(?:are you (?:having|experiencing) difficulty breathing|adakah awak susah nafas)$/.test(text)) gloss = ['AWAK', 'SUSAH', 'NAFAS'];
  else if (/^(?:is your skin swollen|have you noticed swelling on your skin|adakah kulit awak bengkak)$/.test(text)
    || (question && text === 'kulit awak bengkak')) gloss = ['AWAK', 'KULIT', 'BENGKAK'];
  else if (/^can you (?:stand|drink water)$/.test(text)) gloss = ['AWAK', 'BOLEH', ...command(text.slice(8).trim())];
  return gloss ? { gloss, kind: 'yes-no-question' } : null;
}
