"""Compatibility entrypoint for the canonical offline Python module."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from world_core.counterfactual import *  # noqa: F401,F403
