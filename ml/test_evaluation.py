"""Local manifest validation; no downloaded data or simulated predictions."""
from pathlib import Path
import tempfile
import unittest
from diagnose import load_manifest


class ManifestTests(unittest.TestCase):
    def test_labels_splits_sources_and_cache_paths(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory); path=root/'test.csv'
            path.write_text('path,label,split,cache,source\ntrain.mp4,00,train,,kaggle\nclip.mp4,3,test,cache.npy,kaggle\nother.mp4,39,test,,live\n')
            rows=load_manifest(path)
            self.assertEqual(len(rows),2)
            self.assertEqual(rows[0]['expected'],'03')
            self.assertEqual(rows[0]['golden_cache'],root/'cache.npy')
            self.assertEqual(rows[1]['source'],'live')
            self.assertEqual(rows[1]['path'],(root/'other.mp4').resolve())

    def test_original_official_split_column_and_explicit_root(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'test.csv'
            path.write_text('path,label,official_split\nclip.mp4,23,test\nignore.mp4,28,train\n')
            root=Path(directory)/'dataset'
            rows=load_manifest(path,root)
            self.assertEqual([r['expected'] for r in rows],['23'])
            self.assertEqual(rows[0]['path'],(root/'clip.mp4').resolve())

    def test_ambiguous_invalid_or_empty_manifests_rejected(self):
        for contents in ('path,name\na.mp4,Cough\n','path,label\na.mp4,Cough\n',
                         'path,label,source\na.mp4,23,guessed\n','path,label,split\na.mp4,23,train\n'):
            with self.subTest(contents=contents), tempfile.TemporaryDirectory() as directory:
                path=Path(directory)/'test.csv'; path.write_text(contents)
                with self.assertRaises(ValueError): load_manifest(path)


if __name__=='__main__': unittest.main()
