"""Recompresse les deux rendus de test en H.264, sans copier de vidéo originale."""
import subprocess
import sys
import time
from pathlib import Path

root = Path(sys.argv[1]) / 'replay'
for i in range(65):
    folder = root / str(i)
    for _ in range(120):
        if (folder/'ready.json').is_file():
            break
        time.sleep(1)
    else:
        raise TimeoutError(folder)
    for style in (0, 1):
        output = folder/f'{style}-35.mp4'
        if output.exists() and (folder/'encoded').exists():
            continue
        args = ['ffmpeg','-loglevel','error','-y','-threads','2','-framerate','30','-i',str(folder/f'{style}-%d.png')]
        for crf in (23,35):
            args.extend(['-c:v','libx264','-preset','veryfast','-threads','2','-crf',str(crf),
                         '-pix_fmt','yuv420p','-an',str(folder/f'{style}-{crf}.mp4')])
        subprocess.run(args,check=True)
    (folder/'encoded').touch()
    print(i,flush=True)
