import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# The background mask lives in the fusion service (numpy only); the eval imports it from there.
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "fusion-service"))
