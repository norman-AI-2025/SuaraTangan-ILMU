"""Language boundary tests use fake HTTP responses, not invented sign predictions."""
import json
import os
import unittest
import ssl
from pathlib import Path
from unittest.mock import patch, MagicMock
from urllib.error import HTTPError
from ilmu_language import choose, configuration, match_text, refine_sentence, compose_text, analyze_text

VOCABULARY = {'signs': [{'id': gloss, 'meaning': meaning} for gloss, _, meaning, *_ in json.loads(
    Path(__file__).resolve().parents[1].joinpath('engine', 'text-to-bim', 'avatar-manifest.json').read_text())['assets']],
    'subjects': ['SAYA', 'AWAK', 'DIA', 'PESAKIT', 'DOKTOR', 'JURURAWAT'],
    'actions': ['PERLU', 'MAHU', 'BOLEH', 'ADA', 'RASA', 'FAHAM', 'AMBIL', 'PERGI'],
    'connectors': ['and', 'because']}

ANALYSIS = {'meaning': 'I need an x-ray and two pills today.', 'intent': 'statement',
            'polarity': 'positive', 'tense': 'present',
            'clauses': [{'subject': 'SAYA', 'action': 'PERLU',
                         'signs': [{'sign': 'SINAR-X', 'quantity': 'two'}, {'sign': 'PIL', 'quantity': None}],
                         'negated': False, 'connector': None, 'purpose': None, 'time': 'today'}],
            'missing': []}


class IlmuTests(unittest.TestCase):
    def test_no_key_is_offline_and_not_an_error(self):
        with patch.dict(os.environ, {}, clear=True), patch('ilmu_language.urlopen') as request:
            self.assertFalse(configuration()['configured'])
            self.assertEqual(choose('Choose', {}, 2), (None, 'not_configured'))
            result = refine_sentence({'words': [39, 20, 28]})
            self.assertEqual(result['en'], 'I have stomach pain and a fever.')
            self.assertEqual(result['languageSource'], 'local')
            request.assert_not_called()

    def response(self, choice, finish='stop'):
        response = MagicMock()
        response.__enter__.return_value.read.return_value = json.dumps({'choices': [
            {'finish_reason': finish, 'message': {'content': json.dumps(choice)}}]}).encode()
        return response

    def test_request_is_server_side_bounded_and_opts_out_of_capture(self):
        with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', return_value=self.response({'choice': 0})) as request:
            self.assertEqual(choose('Select', {'words': [28]}, 1), (0, 'matched'))
            req = request.call_args.args[0]
            self.assertEqual(req.full_url, 'https://api.ilmu.ai/v1/chat/completions')
            self.assertEqual(req.headers['X-ilmu-no-capture'], 'true')
            self.assertEqual(request.call_args.kwargs['timeout'], 8)
            context = request.call_args.kwargs['context']
            self.assertTrue(context.check_hostname)
            self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
            self.assertGreater(context.cert_store_stats()['x509_ca'], 0)

    def test_bad_response_ids_and_added_text_are_never_accepted(self):
        for value in [{'choice': True}, {'choice': -1}, {'choice': 99}, {'choice': '0'}, {'choice': 0, 'en': 'invented'}]:
            with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', return_value=self.response(value)):
                self.assertEqual(choose('Select', {}, 1), (None, 'invalid_response'))

    def test_catalogue_candidates_have_explicit_indices(self):
        document = {'candidates': [{'id': 'nurse'}, {'id': 'cough'}]}
        with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', return_value=self.response({'choice': 1})) as request:
            self.assertEqual(choose('Select', document, 2), (1, 'matched'))
            payload = json.loads(request.call_args.args[0].data)
            submitted = json.loads(payload['messages'][1]['content'])
            self.assertEqual(submitted['candidates'], [{'id': 'nurse', 'index': 0}, {'id': 'cough', 'index': 1}])
            self.assertNotIn('index', document['candidates'][0])

    def test_refinement_retains_all_ids_and_groups(self):
        with patch('ilmu_language.choose', return_value=(1, 'matched')):
            result = refine_sentence({'words': [39, 20, 28]})
        self.assertEqual(result['words'], [39, 20, 28])
        self.assertEqual(result['en'], 'I am experiencing stomach pain and a fever.')
        self.assertEqual(result['ms'], 'Saya mengalami sakit perut dan demam.')
        self.assertEqual(result['languageSource'], 'ilmu')

    def test_ambiguity_is_never_resolved_by_a_model(self):
        with patch('ilmu_language.choose') as select:
            result = refine_sentence({'words': [1, 39, 20, 24]})
        self.assertEqual(result['status'], 'clarification')
        select.assert_not_called()

    def test_provider_failure_falls_back_without_exposing_errors_or_key(self):
        with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', side_effect=HTTPError('url', 401, 'secret details', {}, None)):
            result = refine_sentence({'words': [28]})
        self.assertEqual(result['en'], 'I have a fever.')
        self.assertEqual(result['languageStatus'], 'authentication_failed')
        self.assertNotIn('test-only', json.dumps(result))

    def test_catalogue_input_validation_and_null_match(self):
        with self.assertRaises(ValueError): match_text({'text': 'Hi', 'candidates': []})
        with patch('ilmu_language.choose', return_value=(None, 'no_match')):
            result = match_text({'text': 'Some input', 'candidates': [{'id': 'one', 'text': 'fever', 'ms': 'demam'}]})
        self.assertEqual(result, {'id': None, 'status': 'no_match'})

    def test_composition_uses_server_dictionary_and_accepts_only_existing_signs(self):
        proposal = {'gloss': ['SAYA', 'PERLU', 'SINAR-X', 'DAN', 'BEDAH'],
                    'meaning': 'I need an x-ray and surgery.', 'missing': []}
        with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', return_value=self.response(proposal)) as request:
            result = compose_text({'text': proposal['meaning'], 'draft': proposal['gloss']})
            self.assertEqual(result, {**proposal, 'status': 'composed'})
            payload = json.loads(request.call_args.args[0].data)
            document = json.loads(payload['messages'][1]['content'])
            self.assertEqual(len(document['dictionary']), 113)
            self.assertEqual(document['local_draft'], proposal['gloss'])
            self.assertEqual(request.call_args.kwargs['timeout'], 12)
            self.assertEqual(request.call_args.args[0].headers['X-ilmu-no-capture'], 'true')

    def test_composition_rejects_invented_signs_extra_fields_and_truncated_json(self):
        for value in [
            {'gloss': ['XRAY-SCAN'], 'meaning': 'x-ray', 'missing': []},
            {'gloss': [True], 'meaning': 'Yes', 'missing': []},
            {'gloss': ['SAYA'], 'meaning': 'I', 'missing': [], 'approved': True},
            {'gloss': ['SAYA'], 'meaning': '', 'missing': []},
            {'gloss': ['SAYA'], 'meaning': 'I', 'missing': 'nothing'},
        ]:
            with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', return_value=self.response(value)):
                self.assertEqual(compose_text({'text': 'I need surgery.'})['status'], 'invalid_response')
        with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', return_value=self.response({'gloss': [], 'meaning': 'I', 'missing': []}, finish='length')):
            self.assertEqual(compose_text({'text': 'I need surgery.'})['status'], 'invalid_response')

    def test_composition_fails_without_key_and_rejects_invalid_input(self):
        with patch.dict(os.environ, {}, clear=True), patch('ilmu_language.urlopen') as request:
            self.assertEqual(compose_text({'text': 'I need surgery.'})['status'], 'not_configured')
            request.assert_not_called()
        for document in [{'text': ''}, {'text': 'x' * 2001}, {'text': 'Hi', 'draft': [False]}]:
            with self.assertRaises(ValueError): compose_text(document)


    def test_semantic_extraction_returns_constrained_analysis(self):
        with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', return_value=self.response(ANALYSIS)) as request:
            result = analyze_text({'text': 'Saya perlukan x-ray dan dua pil hari ini.', 'vocabulary': VOCABULARY})
            self.assertEqual(result, {'analysis': ANALYSIS, 'status': 'analyzed'})
            payload = json.loads(request.call_args.args[0].data)
            document = json.loads(payload['messages'][1]['content'])
            self.assertEqual(len(document['vocabulary']['signs']), len(VOCABULARY['signs']))
            self.assertEqual(document['text'], 'Saya perlukan x-ray dan dua pil hari ini.')
            self.assertEqual(request.call_args.args[0].headers['X-ilmu-no-capture'], 'true')
            self.assertEqual(request.call_args.kwargs['timeout'], 15)

    def test_semantic_extraction_rejects_hallucinated_signs_and_bad_shapes(self):
        for value in [
            {**ANALYSIS, 'clauses': [{**ANALYSIS['clauses'][0], 'signs': [{'sign': 'XRAY-SCAN', 'quantity': None}]}]},
            {**ANALYSIS, 'clauses': [{**ANALYSIS['clauses'][0], 'subject': 'AWAK-2'}]},
            {**ANALYSIS, 'clauses': [{**ANALYSIS['clauses'][0], 'action': 'BELIEVE'}]},
            {**ANALYSIS, 'clauses': [{**ANALYSIS['clauses'][0], 'negated': 'no'}]},
            {**ANALYSIS, 'clauses': [{**ANALYSIS['clauses'][0], 'connector': 'or'}]},
            {**ANALYSIS, 'clauses': [{**ANALYSIS['clauses'][0], 'time': 'tomorrow'}]},
            {**ANALYSIS, 'clauses': []},
            {**ANALYSIS, 'approved': True},
            {**ANALYSIS, 'meaning': ''},
            {**ANALYSIS, 'missing': 'nothing'},
        ]:
            with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', return_value=self.response(value)):
                self.assertEqual(analyze_text({'text': 'I need an x-ray.', 'vocabulary': VOCABULARY})['status'], 'invalid_response')

    def test_semantic_extraction_offline_input_and_provider_fallbacks(self):
        with patch.dict(os.environ, {}, clear=True), patch('ilmu_language.urlopen') as request:
            self.assertEqual(analyze_text({'text': 'I need surgery.', 'vocabulary': VOCABULARY})['status'], 'not_configured')
            request.assert_not_called()
        for document in [{'text': ''}, {'text': 'x' * 2001}, {'text': 'Hi'}, {'text': 'Hi', 'vocabulary': {'signs': 'yes'}}]:
            with self.assertRaises(ValueError): analyze_text(document)
        with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', side_effect=HTTPError('url', 401, 'secret', {}, None)):
            self.assertEqual(analyze_text({'text': 'I need surgery.', 'vocabulary': VOCABULARY})['status'], 'authentication_failed')
        with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', return_value=self.response(ANALYSIS, finish='length')):
            self.assertEqual(analyze_text({'text': 'I need surgery.', 'vocabulary': VOCABULARY})['status'], 'invalid_response')


    def test_semantic_extraction_accepts_supported_times_and_rejects_others(self):
        for time_value in ('today', 'yesterday', 'now', None,
                           {'relation': 'since', 'value': 'last-night'},
                           {'relation': 'duration', 'quantity': 3, 'unit': 'HARI'}):
            analysis = {**ANALYSIS, 'clauses': [{**ANALYSIS['clauses'][0], 'time': time_value}]}
            with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', return_value=self.response(analysis)):
                self.assertEqual(analyze_text({'text': 'I have a cough.', 'vocabulary': VOCABULARY})['status'], 'analyzed')
        # HARI-INI is normalized to 'today' before validation and is accepted.
        for time_value in ('tomorrow', 'last night', 'yesterday since',
                           {'relation': 'duration', 'quantity': True, 'unit': 'HARI'},
                           {'relation': 'since', 'value': 'tomorrow'}):
            analysis = {**ANALYSIS, 'clauses': [{**ANALYSIS['clauses'][0], 'time': time_value}]}
            with patch.dict(os.environ, {'ILMU_API_KEY': 'test-only'}), patch('ilmu_language.urlopen', return_value=self.response(analysis)):
                self.assertEqual(analyze_text({'text': 'I have a cough.', 'vocabulary': VOCABULARY})['status'], 'invalid_response')


if __name__ == '__main__': unittest.main()
