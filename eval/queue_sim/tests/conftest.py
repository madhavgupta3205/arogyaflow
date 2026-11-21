import sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]  # eval/queue_sim
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(Path(__file__).resolve().parent))
