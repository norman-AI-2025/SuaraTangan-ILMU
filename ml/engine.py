"""Real V3 ensemble using the unchanged exported feature implementation."""
import json
from pathlib import Path
from time import perf_counter

import numpy as np
import keras

from deployment.inference_features import v3_features
from glosses import gloss

ROOT = Path(__file__).resolve().parent


class Ensemble:
    def __init__(self, *, words_only=False):
        self.words_only = words_only
        self.config = json.loads((ROOT / 'deployment/inference_config.json').read_text())
        self.labels = json.loads((ROOT / 'deployment/labels.json').read_text())
        if self.config['aggregation'] != 'mean_probabilities':
            raise ValueError('Unsupported aggregation; refusing to change export contract')
        self.models = []
        self.architectures = []
        for member in self.config['members']:
            model = keras.models.load_model(ROOT / 'deployment' / member['keras'], compile=False, safe_mode=True)
            if tuple(model.input_shape[1:]) != tuple(member['shape']):
                raise ValueError(f"{member['name']}: model/config input mismatch")
            if model.output_shape[-1] != len(self.labels):
                raise ValueError('Model output and label counts differ')
            self.models.append(model)
            if any(isinstance(layer, keras.layers.MultiHeadAttention) for layer in model.layers):
                self.architectures.append('Transformer')
            elif any(isinstance(layer, keras.layers.Conv1D) and layer.dilation_rate[0]>1 for layer in model.layers):
                self.architectures.append('TCN')
            else:
                self.architectures.append('Other')

    def predict(self, cache, *, progress=None):
        cache = np.asarray(cache, dtype=np.float32)
        expected = tuple(self.config['base_cache_shape'])
        if cache.shape != expected or not np.isfinite(cache).all():
            raise ValueError(f'Expected finite original cache {expected}, got {cache.shape}')
        started = perf_counter()
        outputs = []
        for member, model, architecture in zip(self.config['members'], self.models, self.architectures):
            if progress: progress(architecture+' Geometry inference')
            features = v3_features(cache[None], member['mode'])
            if features.shape != (1, *member['shape']) or not np.isfinite(features).all():
                raise ValueError(f"Invalid {member['name']} preprocessing: {features.shape}")
            probabilities = np.asarray(model(features, training=False))[0]
            if (not np.isfinite(probabilities).all() or np.any(probabilities < 0)
                    or not np.isclose(probabilities.sum(), 1, atol=1e-4)):
                raise ValueError('Model did not return a finite probability distribution')
            outputs.append(probabilities)
        mean = np.mean(outputs, axis=0)
        if progress: progress('Mean-probability ensemble')
        candidates = np.asarray([i for i,label in enumerate(self.labels)
                                 if not self.words_only or 0 <= int(label) < 40])
        if not len(candidates):
            raise ValueError('No word labels available in the exported vocabulary')
        # Keep original 50-way probabilities: never inflate confidence by
        # renormalizing after removing sentence classes from the candidate list.
        indices = candidates[np.argsort(mean[candidates])[::-1][:3]]
        word_candidates=np.asarray([i for i,label in enumerate(self.labels) if 0<=int(label)<40])
        word_indices=word_candidates[np.argsort(mean[word_candidates])[::-1][:3]]
        def top_three(probabilities, selected=None):
            ranked=np.argsort(probabilities)[::-1][:3] if selected is None else selected
            return [{'class_id': int(i), 'label': self.labels[i], **gloss(self.labels[i]),
                     'confidence': float(probabilities[i])} for i in ranked]
        return {
            'top_three': top_three(mean,indices),
            'all_top_three': top_three(mean),
            'word_top_three': top_three(mean,word_indices),
            'probabilities': mean.tolist(),
            'members': [{'name': member['name'], 'architecture': architecture,
                         'top_three': top_three(probabilities), 'probabilities': probabilities.tolist()}
                        for member,architecture,probabilities in zip(self.config['members'],self.architectures,outputs)],
            'word_filter_changed_winner': bool(word_indices[0]!=np.argmax(mean)),
            'low_confidence': bool(mean[indices[0]] < self.config['threshold']),
            'all_low_confidence': bool(np.max(mean) < self.config['threshold']),
            'latency_ms': (perf_counter() - started) * 1000,
        }
