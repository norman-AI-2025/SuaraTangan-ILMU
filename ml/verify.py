"""Dependency/model checks; diagnostic tensors are NOT sign-recognition tests."""
import importlib.metadata
import platform
from contextlib import ExitStack

import numpy as np

from engine import Ensemble
from deployment.inference_features import v3_features
from extractor import Extractor, draw_landmarks


def main():
    print(platform.platform(), platform.python_version(), platform.machine())
    for name in ('tensorflow', 'keras', 'mediapipe', 'opencv-contrib-python', 'numpy'):
        print(name, importlib.metadata.version(name))
    engine = Ensemble()
    for config, model in zip(engine.config['members'], engine.models):
        print(config['name'], model.input_shape, model.output_shape, 'loaded')
    # Diagnostic values test numerical execution only, never recognition accuracy.
    cache = np.zeros((64, 243), dtype=np.float32)
    features = v3_features(cache[None], 'geometry')
    assert features.shape == (1, 64, 998)
    assert features.dtype == np.float32
    assert np.isfinite(features).all()
    result = engine.predict(cache)
    individual = [np.asarray(model(features, training=False))[0] for model in engine.models]
    mean = np.mean(individual, axis=0)
    for row in result['top_three']:
        np.testing.assert_allclose(row['confidence'], mean[row['class_id']], atol=1e-7)
    assert result['low_confidence'] == (float(np.max(mean)) < .5)
    engine.words_only = True
    word_result = engine.predict(cache)
    expected_words = np.argsort(mean[:40])[::-1][:3]
    assert [p['class_id'] for p in word_result['top_three']] == expected_words.tolist()
    for row in word_result['top_three']:
        assert int(row['label']) < 40
        np.testing.assert_allclose(row['confidence'], mean[row['class_id']], atol=1e-7)
    assert word_result['low_confidence'] == (float(mean[expected_words[0]]) < .5)
    print('PASS: words-only excludes all 10 sentences and preserves original confidence scores')
    for bad in (np.zeros((63, 243)), np.full((64, 243), np.nan)):
        try:
            engine.predict(bad)
        except ValueError:
            pass
        else:
            raise AssertionError('Invalid cache accepted')
    print('PASS: feature dimensions, real forward passes, mean ensemble, threshold, input rejection')
    print('Diagnostic-only forward-pass latency (ms):', round(result['latency_ms'], 2))
    with ExitStack() as stack:
        extractor = Extractor()
        stack.callback(extractor.close)
        frame = np.zeros((480, 640, 3), dtype=np.uint8)
        draw_landmarks(frame.copy(), extractor.detect(frame))
        try:
            extractor.extract_frames([frame])
        except ValueError as error:
            assert str(error) == 'No detectable hand landmarks'
        else:
            raise AssertionError('Blank clip was not rejected')
        print('PASS: all three exported MediaPipe assets load and execute on a blank diagnostic image')
    print('PASS: blank/no-hand clip rejected before classification')
    print('NOT VERIFIED by this diagnostic: Kaggle accuracy and original saved-cache parity')


if __name__ == '__main__':
    main()
