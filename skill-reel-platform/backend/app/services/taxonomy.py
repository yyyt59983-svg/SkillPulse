import json
import re
from functools import lru_cache
from pathlib import Path

DATA_PATH = Path(__file__).resolve().parent.parent / "data" / "skills_taxonomy.json"


@lru_cache
def _load() -> dict:
    return json.loads(DATA_PATH.read_text(encoding="utf-8"))


def domains() -> list[str]:
    return list(_load()["domains"])


def skill_catalog() -> list[dict]:
    return list(_load()["skills"])


@lru_cache
def _skill_by_key() -> dict[str, dict]:
    return {item["name"].lower(): item for item in skill_catalog()}


@lru_cache
def _alias_map() -> dict[str, str]:
    mapping: dict[str, str] = {}
    for item in skill_catalog():
        name = item["name"]
        mapping[_clean(name)] = name
        for alias in item.get("aliases", []):
            mapping[_clean(alias)] = name
    return mapping


@lru_cache
def _alias_patterns() -> list[tuple[re.Pattern[str], str]]:
    aliases = sorted(_alias_map().items(), key=lambda pair: len(pair[0]), reverse=True)
    patterns = []
    for alias, canonical in aliases:
        pattern = re.compile(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])", re.IGNORECASE)
        patterns.append((pattern, canonical))
    return patterns


def _clean(value: str) -> str:
    return re.sub(r"\s+", " ", str(value or "").strip().lower())


def normalize_skill(raw: str) -> str:
    """Map one skill label to its canonical taxonomy name."""
    key = _clean(raw).strip(".,;")
    if not key:
        return ""
    alias_map = _alias_map()
    if key in alias_map:
        return alias_map[key]
    found = extract_skills(raw)
    if len(found) == 1:
        return found[0]
    return str(raw).strip()


def normalize_skills(values: list[str] | None) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    for raw in values or []:
        canonical = normalize_skill(str(raw))
        key = canonical.lower()
        if canonical and key not in seen:
            seen.add(key)
            result.append(canonical)
    return result


def extract_skills(text: str | None) -> list[str]:
    """Find canonical skills in free text using alias patterns, longest alias first."""
    if not text:
        return []
    found: list[str] = []
    seen: set[str] = set()
    for pattern, canonical in _alias_patterns():
        if canonical in seen:
            continue
        if pattern.search(text):
            seen.add(canonical)
            found.append(canonical)
    return found


def skill_domain(name: str) -> str:
    item = _skill_by_key().get(name.lower())
    return item["domain"] if item else "Core"


def domain_skills(domain: str) -> list[str]:
    return [item["name"] for item in skill_catalog() if item["domain"] == domain]


def all_skill_names() -> list[str]:
    return [item["name"] for item in skill_catalog()]


@lru_cache
def rejection_tag_map() -> dict[str, list[str]]:
    return {item["tag"]: list(item["skills"]) for item in _load()["rejection_tags"]}


def rejection_tags() -> list[str]:
    return [item["tag"] for item in _load()["rejection_tags"]]


def skills_for_rejection_tag(tag: str) -> list[str]:
    mapping = rejection_tag_map()
    if tag in mapping:
        return mapping[tag]
    canonical = normalize_skill(tag)
    return [canonical] if canonical else []
