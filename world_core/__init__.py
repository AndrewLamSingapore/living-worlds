"""Canonical Python computations for offline practice and synthetic simulation."""
from .tabletop import replay
from .simulation import simulate
from .counterfactual import compare_forks

__all__ = ["replay", "simulate", "compare_forks"]
