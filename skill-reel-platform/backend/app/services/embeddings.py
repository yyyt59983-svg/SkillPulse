"""Deterministic local embeddings with an optional OpenAI-compatible endpoint.

The default engine is a hashed TF-IDF-style bag-of-features embedder. It has no
network dependency, so demos and tests keep working when external APIs fail.
"""

import hashlib
import json
import math
import re
import urllib.request
from collections import Counter
from functools import lru_cache

from ..config import settings

TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9+#./-]*")
LOCAL_SOURCE = "local-hash-tfidf-v1"
REMOTE_SOURCE = "remote-embedding"


def _tokenize(text: str) -> list[str]:
    tokens: list[str] = []
    for raw in TOKEN_RE.findall((text or "").lower()):
        token = raw.strip(".-/")
        if len(token) < 2:
            continue
        tokens.append(token)
    return tokens


def _local_embed(text: str, dim: int) -> list[float]:
    tokens = _tokenize(text)
    features: Counter[str] = Counter(tokens)
    # Word bigrams add light phrase awareness without an external model.
    for left, right in zip(tokens, tokens[1:]):
        features[f"{left}_{right}"] += 1
    vector = [0.0] * dim
    for feature, count in features.items():
        digest = hashlib.blake2b(feature.encode("utf-8"), digest_size=8).digest()
        index = int.from_bytes(digest[:4], "big") % dim
        sign = 1.0 if digest[4] & 1 else -1.0
        weight = 1.0 + math.log(count)
        vector[index] += sign * weight
    norm = math.sqrt(sum(value * value for value in vector))
    if norm == 0:
        return vector
    return [value / norm for value in vector]


def _remote_embed(text: str, dim: int) -> list[float] | None:
    if not settings.embedding_api_url:
        return None
    payload = json.dumps(
        {
            "model": settings.embedding_model,
            "input": text[:8000],
            "dimensions": dim,
        }
    ).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if settings.embedding_api_key:
        headers["Authorization"] = f"Bearer {settings.embedding_api_key}"
    request = urllib.request.Request(settings.embedding_api_url, data=payload, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=4) as response:
            body = json.loads(response.read().decode("utf-8"))
        vector = body["data"][0]["embedding"]
        if len(vector) != dim:
            return None
        norm = math.sqrt(sum(float(value) ** 2 for value in vector))
        if norm == 0:
            return None
        return [float(value) / norm for value in vector]
    except Exception:  # noqa: BLE001 - any network/API failure falls back locally
        return None


@lru_cache(maxsize=512)
def embed_text_cached(text: str, dim: int) -> tuple[tuple[float, ...], str]:
    remote = _remote_embed(text, dim)
    if remote is not None:
        return tuple(remote), REMOTE_SOURCE
    return tuple(_local_embed(text, dim)), LOCAL_SOURCE


def embed_with_source(text: str, dim: int | None = None) -> tuple[list[float], str]:
    target_dim = dim or settings.embedding_dim
    vector, source = embed_text_cached(text or "", target_dim)
    return list(vector), source


def embed(text: str, dim: int | None = None) -> list[float]:
    return embed_with_source(text, dim)[0]


def cosine_similarity(left: list[float] | None, right: list[float] | None) -> float:
    if not left or not right or len(left) != len(right):
        return 0.0
    dot = sum(a * b for a, b in zip(left, right))
    norm_left = math.sqrt(sum(a * a for a in left))
    norm_right = math.sqrt(sum(b * b for b in right))
    if norm_left == 0 or norm_right == 0:
        return 0.0
    return max(0.0, min(1.0, dot / (norm_left * norm_right)))
