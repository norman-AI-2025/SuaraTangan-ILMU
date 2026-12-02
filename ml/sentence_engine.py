"""Offline conservative templates over explicitly accepted word IDs.

No model, LLM, diagnosis, treatment or causal inference. Fixed sentence IDs are
kept separate. All templates are candidates until explicitly confirmed.
"""
from dataclasses import dataclass, field
from collections import Counter
from glosses import WORDS, SENTENCES

CATEGORIES = {
    'body_part': {0,1,3,4,5,6,8,9,10,11,12,13,15,17,19,21,39},
    'symptom': {14,20,23,24,25,26,28,29,30,31,32,38},
    'medical_condition': {22,27,37},
    'medical_personnel': {2,7},
    'medication': {35,36},
    'procedure': {16,33},
    'clinical_concept': {18,34},
}
FIXED_SENTENCES = {i+40: {'ms':ms,'en':en} for i,(ms,en) in enumerate(SENTENCES)}
# Anatomical phrases are grammatical inflections of the supplied vocabulary.
LOCATIONS = {0:('body','badan'),1:('shoulder','bahu'),3:('fingers','jari'),
             4:('feet','kaki'),5:('skin','kulit'),6:('neck','leher'),8:('lips','bibir'),
             9:('teeth','gigi'),10:('nose','hidung'),11:('tongue','lidah'),
             12:('eyes','mata'),13:('mouth','mulut'),15:('bones','tulang'),
             17:('rib cage','tulang rusuk'),19:('heart','jantung'),
             21:('kidney','buah pinggang'),39:('stomach','perut')}
SYMPTOMS = {14:('weakness','lemah'),20:('pain','kesakitan'),23:('a cough','batuk'),
            24:('swelling','bengkak'),25:('itching','gatal-gatal'),26:('vomiting','muntah'),
            27:('flu','selesema'),28:('a fever','demam'),29:('a headache','sakit kepala'),
            30:('stomach pain','sakit perut'),31:('waist pain','sakit pinggang'),
            32:('a sore throat','sakit tekak'),38:('tiredness','penat')}


@dataclass(frozen=True)
class SentenceCandidate:
    status: str
    en: str = ''
    ms: str = ''
    clarification: str = ''
    template: str = ''
    groups: list[dict] = field(default_factory=list)
    words: list[int] = field(default_factory=list)


def join(items, conjunction):
    if len(items)<2: return ''.join(items)
    return ', '.join(items[:-1])+f' {conjunction} '+items[-1]


LOCAL_DESCRIPTIONS = {14,20,24,25}


def generate_sentence(word_ids, phrase_groups=None):
    """Ordered phrases, with explicit user grouping for ambiguous relationships."""
    ids=list(word_ids)
    def answer(status, en='', ms='', clarification='', template='', groups=None):
        return SentenceCandidate(status,en,ms,clarification,template,groups or [],ids)
    if not ids:
        return answer('clarification',clarification='Accept at least one recognised word first.')
    if any(type(i) is not int or not 0<=i<40 for i in ids):
        return answer('unsupported',clarification='Only individual word IDs 00-39 can be composed; fixed sentences are separate.')
    others=[i for i in ids if i not in LOCATIONS and i not in SYMPTOMS]
    if others:
        return answer('unsupported' if len(ids)>1 else 'clarification',clarification='Clarify the intended statement about '+', '.join(WORDS[i][1] for i in others)+'. These nouns do not specify an action, diagnosis or intention.')
    groups=[]
    if phrase_groups is not None:
        if not isinstance(phrase_groups,list) or not 1<=len(phrase_groups)<=len(ids):
            raise ValueError('Use one or more phrase groups containing the recognised words.')
        flattened=[]
        for group in phrase_groups:
            if not isinstance(group,dict): raise ValueError('Invalid phrase group')
            bodies=group.get('body_ids',[]); descriptions=group.get('description_ids',[])
            if not isinstance(bodies,list) or not isinstance(descriptions,list): raise ValueError('Invalid phrase words')
            if any(type(i) is not int or i not in LOCATIONS for i in bodies): raise ValueError('Invalid body part')
            if any(type(i) is not int or i not in SYMPTOMS for i in descriptions): raise ValueError('Invalid description')
            if not bodies and not descriptions: continue
            groups.append({'body_ids':bodies.copy(),'description_ids':descriptions.copy()})
            flattened.extend(bodies+descriptions)
        if Counter(flattened)!=Counter(ids):
            raise ValueError('Phrase groups must retain every recognised word, including repeated words.')
    else:
        current=None
        general=[]
        for word in ids:
            if word in LOCATIONS:
                if current is None or current['description_ids']:
                    current={'body_ids':[],'description_ids':[]}; groups.append(current)
                current['body_ids'].append(word)
            elif word in LOCAL_DESCRIPTIONS and current is not None:
                current['description_ids'].append(word)
            else:
                general.append(word)
                if current is not None and not current['description_ids']:
                    current=None
        if general: groups.append({'body_ids':[],'description_ids':general})
    for group in groups:
        bodies=group['body_ids']; descriptions=group['description_ids']
        if len(set(bodies))!=len(bodies) or len(set(descriptions))!=len(descriptions):
            return answer('clarification',clarification='A word repeats within one phrase. Separate repeated descriptions into their intended body-part groups.',groups=groups)
        if bodies and not descriptions:
            return answer('clarification',clarification='Assign a description to each body-part phrase before confirming.',groups=groups)
        if bodies and any(i not in LOCAL_DESCRIPTIONS for i in descriptions):
            return answer('clarification',clarification='Keep general symptoms such as fever and cough in a separate phrase.',groups=groups)
        if phrase_groups is None and len(bodies)>1 and len(descriptions)>1:
            return answer('clarification',clarification='Choose which descriptions belong to each body part. Words in the same phrase apply together.',groups=groups)
    # A second wording of stomach pain must not silently become an extra symptom.
    if any(39 in g['body_ids'] and 20 in g['description_ids'] for g in groups) and 30 in ids:
        return answer('clarification',clarification='Stomach pain appears twice. Clarify whether the second pain describes a different site.',groups=groups)
    # Repeated descriptions across different locations are valid; merge equal
    # description sets for natural coordination without deleting source tokens.
    merged=[]
    for group in groups:
        bodies=group['body_ids']; descriptions=group['description_ids']
        previous=next((g for g in merged if bodies and g['body_ids'] and g['description_ids']==descriptions
                       and not set(g['body_ids'])&set(bodies)),None)
        if previous is not None: previous['body_ids'].extend(bodies)
        else: merged.append({'body_ids':bodies.copy(),'description_ids':descriptions.copy()})
    en_parts=[]; ms_parts=[]; general=[]
    for group in merged:
        bodies=group['body_ids']; descriptions=group['description_ids']
        if not bodies:
            general.extend(descriptions); continue
        en_body=join([LOCATIONS[i][0] for i in bodies],'and')
        ms_body=join([LOCATIONS[i][1] for i in bodies],'dan')
        if len(descriptions)==1:
            local=descriptions[0]
            if local==20:
                en='stomach pain' if bodies==[39] else f'pain in my {en_body}'
                ms=f'sakit {ms_body}'
            elif local==24: en=f'swelling in my {en_body}'; ms=f'bengkak pada {ms_body}'
            elif local==25: en=f'itching on my {en_body}'; ms=f'gatal-gatal pada {ms_body}'
            else: en=f'weakness in my {en_body}'; ms=f'lemah pada {ms_body}'
        else:
            terms={14:('weakness','lemah'),20:('pain','sakit'),24:('swelling','bengkak'),25:('itching','gatal-gatal')}
            en=join([terms[i][0] for i in descriptions],'and')+(' affecting my ' if 25 in descriptions else ' in my ')+en_body
            ms=join([terms[i][1] for i in descriptions],'dan')+' pada '+ms_body
        en_parts.append(en); ms_parts.append(ms)
    if len(set(general))!=len(general):
        return answer('clarification',clarification='A general symptom repeats. Review the phrase groups.',groups=groups)
    en_parts.extend(SYMPTOMS[i][0] for i in general)
    ms_parts.extend(SYMPTOMS[i][1] for i in general)
    if not en_parts:
        return answer('clarification',clarification='Add a description before generating a sentence.',groups=groups)
    if not any(g['body_ids'] for g in merged) and 38 in general and len(general)>1 and not any(i in (14,25,26) for i in general):
        rest=[i for i in general if i!=38]
        en='I have '+', '.join(SYMPTOMS[i][0] for i in rest)+' and feel tired.'
        ms='Saya mengalami '+', '.join(SYMPTOMS[i][1] for i in rest)+' dan berasa penat.'
    else:
        prefix='I am experiencing ' if any(i in (14,25,26,38) for i in general) else 'I have '
        en='I am vomiting.' if ids==[26] else prefix+join(en_parts,'and')+'.'
        ms='Saya mengalami '+join(ms_parts,'dan')+'.'
    return answer('candidate',en,ms,template='ordered_phrase_groups',groups=groups)


class WordBuffer:
    """Edits invalidate both the candidate and its confirmation."""
    def __init__(self):
        self.words=[]
        self.selected=0
        self.candidate=None
        self.confirmed=False

    def invalidate(self):
        self.candidate=None
        self.confirmed=False

    def add(self,word_id):
        if type(word_id) is not int or not 0<=word_id<40:
            raise ValueError('Fixed sentences/unknown labels cannot be added as words.')
        if len(self.words)>=12: raise ValueError('Buffer full (12 words). Compose or clear it first.')
        self.words.append(word_id); self.selected=len(self.words)-1; self.invalidate()

    def remove(self,index=None):
        if not self.words: return
        index=len(self.words)-1 if index is None else index
        if not 0<=index<len(self.words): raise ValueError('Invalid buffer position')
        self.words.pop(index); self.selected=min(self.selected,max(0,len(self.words)-1)); self.invalidate()

    def move(self,delta):
        other=self.selected+delta
        if 0<=other<len(self.words):
            self.words[self.selected],self.words[other]=self.words[other],self.words[self.selected]
            self.selected=other; self.invalidate()

    def clear(self):
        self.words.clear(); self.selected=0; self.invalidate()

    def generate(self):
        self.candidate=generate_sentence(self.words); self.confirmed=False
        return self.candidate

    def confirm(self):
        if self.candidate is None or self.candidate.status!='candidate':
            raise ValueError('Generate a supported candidate and review both languages first.')
        self.confirmed=True
