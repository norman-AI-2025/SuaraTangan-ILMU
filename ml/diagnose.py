"""Offline original-test-video evaluation, with the same extractor and real models.

CSV columns: path,label; optional source (kaggle/live), split (test only).
Paths are relative to the CSV or --root. Never infers labels from filenames.
"""
import argparse
import csv
import json
from pathlib import Path
import cv2
import numpy as np
from diagnostics import DiagnosticSession, canonical_label
from engine import Ensemble
from extractor import Extractor
from webcam_test import predict_clip


def load_manifest(path, root=None):
    path = Path(path)
    root = Path(root) if root else path.parent
    with path.open(newline='') as stream:
        reader = csv.DictReader(stream)
        if not {'path','label'} <= set(reader.fieldnames or []):
            raise ValueError('Manifest requires path,label columns with exported numeric labels')
        rows = []
        for line, row in enumerate(reader,2):
            split = row.get('split',row.get('official_split','test')).strip().lower()
            if split != 'test': continue
            source = row.get('source','kaggle').strip() or 'kaggle'
            if source not in ('kaggle','live'): raise ValueError(f'Line {line}: source must be kaggle or live')
            video = root / row['path']
            rows.append({'path':video.resolve(),'expected':canonical_label(row['label']),'source':source,
                         'golden_cache':root/row['cache'] if row.get('cache') else None})
    if not rows: raise ValueError('No labelled test videos in manifest')
    return rows


def video_metadata(path):
    cap = cv2.VideoCapture(str(path))
    try:
        count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)); fps = cap.get(cv2.CAP_PROP_FPS)
        return {'frame_count':count,'nominal_fps':fps if np.isfinite(fps) and fps>0 else None,
                'duration_seconds':count/fps if np.isfinite(fps) and fps>0 else None,
                'width':int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), 'height':int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))}
    finally: cap.release()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest',type=Path,required=True)
    parser.add_argument('--root',type=Path)
    parser.add_argument('--reference-report',type=Path,help='Existing live report to compare by class')
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--mirror-ablation',action='store_true',help='Separately score mirrored source pixels; baseline extraction remains unchanged')
    args=parser.parse_args()
    rows=load_manifest(args.manifest,args.root)
    session=DiagnosticSession(args.reference_report)
    engine=Ensemble()
    extractor=Extractor()
    try:
        for index,row in enumerate(rows,1):
            golden_cache=row.pop('golden_cache')
            print(f"{index}/{len(rows)}: {row['path']} expected {row['expected']}",flush=True)
            parity={}
            def compare_cache(cache):
                if golden_cache:
                    try:
                        expected=np.load(golden_cache,allow_pickle=False)
                        if not np.isfinite(expected).all(): raise ValueError('Original cache contains nonfinite values')
                        parity.update(shape=list(expected.shape),dtype=str(expected.dtype),
                                      bit_identical=bool(cache.shape==expected.shape and cache.dtype==expected.dtype and cache.tobytes()==expected.tobytes()),
                                      equal=bool(np.array_equal(cache,expected)),
                                      max_absolute_error=float(np.max(np.abs(cache-expected))) if cache.shape==expected.shape else None)
                    except (ValueError,OSError) as error:
                        parity['error']=str(error)
            try:
                result=predict_clip(engine,extractor,video=str(row['path']),cache_observer=compare_cache)
                trial=session.record(**row,result=result,quality=result['quality'],capture=video_metadata(row['path']))
                if golden_cache: trial['original_cache_parity']=parity
                # The ablation decodes the exact baseline-selected frames, then flips
                # pixels BEFORE detection; do not swap feature columns or handedness.
                if args.mirror_ablation:
                    try: trial['mirror_ablation']=mirror_ablation(row['path'],result,engine,extractor)
                    except (ValueError,OSError) as error: trial['mirror_ablation']={'error':str(error)}
            except (ValueError,OSError) as error:
                session.record(**row,error=str(error),quality=getattr(error,'diagnostics',None))
            session.save(args.output)
        print(json.dumps(session.summary(),indent=2))
    finally: extractor.close()


def mirror_ablation(path,result,engine,extractor):
    from sequence_recorder import RamClip
    frames=RamClip(); cap=cv2.VideoCapture(str(path))
    total=int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    try:
        for target in result['quality']['successful_indices']:
            cap.set(cv2.CAP_PROP_POS_FRAMES,target); ok,frame=cap.read()
            if not ok: raise ValueError('Ablation could not re-read a baseline sample')
            if not frames.append(cv2.flip(frame,1),512*1024**2-frames.nbytes):
                raise ValueError('Ablation RAM safety limit reached')
    finally: cap.release()
    # These are already the same <=64 unique sampled source frames;
    # extraction resamples them to 64 using the original algorithm.
    mirrored=predict_clip(engine,extractor,frames=frames)
    mirrored['quality']['inference_mirrored']=True
    return {'result':mirrored,'source_frame_count':total,
            'diagnostic_only':True,'included_in_baseline_accuracy':False}

if __name__=='__main__': main()
