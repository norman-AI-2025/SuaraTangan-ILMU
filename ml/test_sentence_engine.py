"""Template and accepted-buffer tests: no model predictions are simulated."""
import unittest
from sentence_engine import CATEGORIES, FIXED_SENTENCES, WordBuffer, generate_sentence


class SentenceTests(unittest.TestCase):
    def test_requested_example(self):
        sentence=generate_sentence([39,20,28])
        self.assertEqual(sentence.status,'candidate')
        self.assertEqual(sentence.en,'I have stomach pain and a fever.')
        self.assertEqual(sentence.ms,'Saya mengalami sakit perut dan demam.')

    def test_symptoms_without_body(self):
        sentence=generate_sentence([23,32])
        self.assertEqual(sentence.en,'I have a cough and a sore throat.')
        self.assertEqual(sentence.ms,'Saya mengalami batuk dan sakit tekak.')

    def test_local_swelling(self):
        self.assertEqual(generate_sentence([1,24]).en,'I have swelling in my shoulder.')

    def test_empty_body_only_and_repeated_words_need_clarification(self):
        for words in ([],[39],[28,28],[39,1,20,24],[39,20,30]):
            with self.subTest(words=words):
                self.assertEqual(generate_sentence(words).status,'clarification')

    def test_multiple_descriptions_for_one_body_part(self):
        sentence=generate_sentence([1,20,24])
        self.assertEqual(sentence.en,'I have pain and swelling in my shoulder.')
        self.assertEqual(sentence.ms,'Saya mengalami sakit dan bengkak pada bahu.')
        self.assertEqual(generate_sentence([1,14]).status,'candidate')

    def test_repeated_description_across_different_body_parts(self):
        sentence=generate_sentence([1,20,39,20])
        self.assertEqual(sentence.status,'candidate')
        self.assertEqual(sentence.en,'I have pain in my shoulder and stomach.')
        self.assertEqual(sentence.words,[1,20,39,20])

    def test_order_preserves_body_description_relationships(self):
        sentence=generate_sentence([1,24,5,25,28,23])
        self.assertEqual(sentence.en,'I have swelling in my shoulder, itching on my skin, a fever and a cough.')
        self.assertEqual(sentence.groups[:2],[{'body_ids':[1],'description_ids':[24]}, {'body_ids':[5],'description_ids':[25]}])

    def test_shared_description_for_multiple_body_parts(self):
        self.assertEqual(generate_sentence([1,39,20]).en,'I have pain in my shoulder and stomach.')

    def test_ambiguous_groups_can_be_explicitly_assigned(self):
        ids=[1,39,20,24]
        self.assertEqual(generate_sentence(ids).status,'clarification')
        groups=[{'body_ids':[1],'description_ids':[20]}, {'body_ids':[39],'description_ids':[24]}]
        sentence=generate_sentence(ids,groups)
        self.assertEqual(sentence.en,'I have pain in my shoulder and swelling in my stomach.')
        shared=generate_sentence(ids,[{'body_ids':[1,39],'description_ids':[20,24]}])
        self.assertEqual(shared.status,'candidate')
        self.assertIn('pain and swelling in my shoulder and stomach',shared.en)

    def test_group_edits_cannot_drop_add_or_change_recognized_words(self):
        ids=[1,39,20,24]
        for groups in ([{'body_ids':[1],'description_ids':[20]}],
                       [{'body_ids':[1,39],'description_ids':[20,25]}],
                       [{'body_ids':[1,39],'description_ids':[20,24,28]}]):
            with self.assertRaises(ValueError): generate_sentence(ids,groups)

    def test_general_symptoms_cannot_be_assigned_to_body_part(self):
        sentence=generate_sentence([1,20,28],[{'body_ids':[1],'description_ids':[20,28]}])
        self.assertEqual(sentence.status,'clarification')

    def test_no_invented_medication_procedure_or_cause(self):
        for words in ([7,33,4],[35,20],[26,38,37]):
            with self.subTest(words=words):
                candidate=generate_sentence(words)
                self.assertEqual(candidate.status,'unsupported')
                self.assertFalse(candidate.en)
                self.assertFalse(candidate.ms)

    def test_fixed_sentences_are_separate(self):
        self.assertEqual(len(FIXED_SENTENCES),10)
        for i in range(40,50):
            self.assertEqual(generate_sentence([i]).status,'unsupported')
            with self.assertRaises(ValueError): WordBuffer().add(i)

    def test_category_coverage(self):
        groups=list(CATEGORIES.values())
        self.assertEqual(set.union(*groups),set(range(40)))
        self.assertEqual(sum(map(len,groups)),40)

    def test_confirmation_is_explicit_and_edits_invalidate_it(self):
        buffer=WordBuffer()
        with self.assertRaises(ValueError): buffer.confirm()
        for i in (39,20,28): buffer.add(i)
        buffer.generate()
        self.assertFalse(buffer.confirmed)
        buffer.confirm(); self.assertTrue(buffer.confirmed)
        buffer.move(-1)
        self.assertFalse(buffer.confirmed); self.assertIsNone(buffer.candidate)
        self.assertEqual(buffer.words,[39,28,20])
        buffer.remove(1); self.assertEqual(buffer.words,[39,20])
        buffer.remove(); self.assertEqual(buffer.words,[39])
        buffer.clear(); self.assertEqual(buffer.words,[])

    def test_cannot_confirm_clarification(self):
        buffer=WordBuffer(); buffer.add(39); buffer.generate()
        with self.assertRaises(ValueError): buffer.confirm()

    def test_bounds(self):
        buffer=WordBuffer()
        for bad in (-1,50,True,'00'):
            with self.assertRaises(ValueError): buffer.add(bad)
        for _ in range(12): buffer.add(28)
        with self.assertRaises(ValueError): buffer.add(20)
        with self.assertRaises(ValueError): buffer.remove(99)


if __name__=='__main__': unittest.main()
