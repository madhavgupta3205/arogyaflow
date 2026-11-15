#!/usr/bin/env bash
# Downloads 20 aligned MRI-PET brain pairs (256x256) into datasets/fusion/{MRI,PET}/.
# Origin: Harvard Whole Brain Atlas (AANLIB, Johnson & Becker), via the pre-extracted mirror
# https://github.com/xianming-gu/Havard-Medical-Image-Fusion-Datasets (MyDatasets/PET-MRI/test).
set -euo pipefail
cd "$(dirname "$0")/../.."
SHA=984d169e8abd01baa130db3c5b9be3ba80191c1f
API="https://api.github.com/repos/xianming-gu/Havard-Medical-Image-Fusion-Datasets/contents/MyDatasets/PET-MRI/test/MRI?ref=$SHA"
RAW="https://raw.githubusercontent.com/xianming-gu/Havard-Medical-Image-Fusion-Datasets/$SHA/MyDatasets/PET-MRI/test"
mkdir -p datasets/fusion/MRI datasets/fusion/PET
IDS=$(curl -fsSL "$API" | python3 -c "import json,sys;print('\n'.join(sorted(f['name'] for f in json.load(sys.stdin) if f['name'].endswith('.png'))[:20]))")
for f in $IDS; do
  [ -f "datasets/fusion/MRI/$f" ] || curl -fsSL -o "datasets/fusion/MRI/$f" "$RAW/MRI/$f"
  [ -f "datasets/fusion/PET/$f" ] || curl -fsSL -o "datasets/fusion/PET/$f" "$RAW/PET/$f"
done
echo "MRI: $(ls datasets/fusion/MRI | wc -l)  PET: $(ls datasets/fusion/PET | wc -l)"
