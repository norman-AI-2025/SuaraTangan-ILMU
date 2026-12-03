import rules from './rules.json' with { type: 'json' };

const anchors = {
  'last night': 'last-night', 'malam semalam': 'last-night', 'malam tadi': 'last-night',
  yesterday: 'yesterday', semalam: 'yesterday', today: 'today', 'hari ini': 'today',
  now: 'now', sekarang: 'now',
};
const anchorGloss = { 'last-night': 'SEMALAM', yesterday: 'SEMALAM', today: 'HARI-INI', now: 'SEKARANG' };
const unit = rules.lexicons.unit;
const quantities = rules.lexicons.quantity;
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const anchorPattern = new RegExp(`\\b(?:(since|sejak) )?(${Object.keys(anchors).join('|')})\\b`, 'g');
const durationPattern = new RegExp(`\\b(?:(?:for|selama|sudah|dah) )?(\\d+|${Object.keys(quantities).filter(word => word !== 'a' && word !== 'an').join('|')}) (${Object.keys(unit).join('|')})\\b`, 'g');

export function sourceTime(text) {
  const input = normalize(text);
  if (/\b(?:ago|tomorrow|esok|this morning|pagi tadi|last week|minggu lepas)\b/.test(input)) return false;
  const times = [...input.matchAll(anchorPattern)].map(([, since, value]) => ({
    relation: since ? 'since' : 'at', value: anchors[value],
  }));
  for (const [, number, units] of input.matchAll(durationPattern)) {
    times.push({ relation: 'duration', quantity: Number(quantities[number] ?? number), unit: unit[units] });
  }
  const sinceCount = [...input.matchAll(/\b(?:since|sejak)\b/g)].length;
  if (sinceCount > times.filter(time => time.relation === 'since').length || times.length > 1) return false;
  return times[0] ?? null;
}

export function normalizeTime(value) {
  if (value == null) return null;
  if (typeof value === 'string') return Object.hasOwn(anchorGloss, value) ? { relation: 'at', value } : false;
  if (['at', 'since'].includes(value.relation) && Object.hasOwn(anchorGloss, value.value)) {
    return { relation: value.relation, value: value.value };
  }
  if (value.relation === 'duration' && Number.isInteger(value.quantity) && value.quantity >= 1
    && value.quantity <= 10 && Object.values(unit).includes(value.unit)) {
    return { relation: 'duration', quantity: value.quantity, unit: value.unit };
  }
  return false;
}

export function timeGloss(time) {
  if (!time) return [];
  if (time.relation === 'duration') return [String(time.quantity), time.unit];
  return time.relation === 'since' ? [anchorGloss[time.value], 'SEJAK'] : [anchorGloss[time.value]];
}

export function isLastNight(text) {
  return /\b(?:last night|malam semalam|malam tadi)\b/i.test(normalize(text));
}
