"""Owner-supplied bilingual mapping, in the supplied 1-based vocabulary order.

Index 0 / export label '00' corresponds to item 1. Preserve export labels and
weights; this is display metadata, not independent linguistic validation.
"""
WORDS = [
    ('Badan','Body'), ('Bahu','Shoulder'), ('Jururawat','Nurse'),
    ('Jari','Fingers'), ('Kaki','Feet'), ('Kulit','Skin'), ('Leher','Neck'),
    ('Doktor','Doctor'), ('Bibir','Lips'), ('Gigi','Teeth'), ('Hidung','Nose'),
    ('Lidah','Tongue'), ('Mata','Eyes'), ('Mulut','Mouth'), ('Lemah','Weak'),
    ('Tulang','Bones'), ('Sinar-X','X-ray'), ('Tulang Rusuk','Rib Cage'),
    ('Darah','Blood'), ('Jantung','Heart'), ('Kesakitan','Pain'),
    ('Buah Pinggang','Kidney'), ('Asma','Asthma'), ('Batuk','Cough'),
    ('Bengkak','Swollen'), ('Gatal-Gatal','Itchy'), ('Muntah','Vomit'),
    ('Selesema','Flu'), ('Demam','Fever'), ('Sakit Kepala','Headache'),
    ('Sakit perut','Stomach'), ('Sakit Pinggang','Waist pain'),
    ('Sakit tekak','Sore throat'), ('Bedah','Surgery'),
    ('Kecemasan','Emergency'), ('Krim','Cream'), ('Pil','Pill'),
    ('Mengandung','Pregnant'), ('Penat','Tired'), ('Perut','Stomach'),
]
SENTENCES = [
    ('Doktor mahu saya pergi buat x-ray','The doctor wants me to go for x-ray'),
    ('Saya muntah dan penat kerana mengandung',"I'm vomiting and tired because I'm pregnant"),
    ('Saya rasa batuk dan sakit tekak','I feel cough and sore throat'),
    ('Saya membuat pembedahan untuk mata','I did eye surgery'),
    ('Badan saya berasa gatal-gatal','My body feels itchy'),
    ('Datuk saya mempunyai jantung yang lemah','My grandfather has a weak heart'),
    ('Doktor akan bedah kaki saya','The doctor is going to operate on my leg'),
    ('Adik saya demam dan selesema kerana terkena hujan lebat','My sister has a fever and flu because of the heavy rain'),
    ('Datuk saya mempunyai bahu bengkak','My grandfather has a swollen shoulder'),
    ('Saya mempunyai darah tinggi','I have high blood pressure'),
]
GLOSSES = WORDS + SENTENCES


def gloss(label):
    try:
        index=int(label)
    except (TypeError,ValueError):
        return {'ms':str(label),'en':'Unmapped label'}
    if not 0<=index<len(GLOSSES): return {'ms':str(label),'en':'Unmapped label'}
    ms,en=GLOSSES[index]
    return {'ms':ms,'en':en}


def display_label(prediction):
    names=gloss(prediction['label'])
    return f"{names['ms']} / {names['en']}"
