#!/usr/bin/env bash
# Downloads SwinFusion's network code and its pretrained MRI-PET weights.
# Source: https://github.com/Linfeng-Tang/SwinFusion (no licence file; academic use with citation).
set -euo pipefail
cd "$(dirname "$0")/.."
SHA=ab8c9ee46a4111527b9b55b6d0e77715f2593ada
RAW="https://raw.githubusercontent.com/Linfeng-Tang/SwinFusion/$SHA"
mkdir -p vendor/swinfusion weights
if [ ! -f vendor/swinfusion/network_swinfusion1.py ]; then
  {
    echo "# Vendored from https://github.com/Linfeng-Tang/SwinFusion (commit $SHA), models/network_swinfusion1.py"
    echo "# Ma, Tang et al., 'SwinFusion', IEEE/CAA J. Autom. Sinica 9(7):1200-1217, 2022."
    echo "# The upstream repo declares no licence; based on SwinIR (Apache-2.0). Academic prototype use only."
    curl -fsSL "$RAW/models/network_swinfusion1.py"
  } > vendor/swinfusion/network_swinfusion1.py
fi
[ -f weights/swinfusion_pet_mri.pth ] || \
  curl -fL -o weights/swinfusion_pet_mri.pth "$RAW/Model/Medical_Fusion-PET-MRI/Medical_Fusion/models/10000_E.pth"
ls -l vendor/swinfusion weights
