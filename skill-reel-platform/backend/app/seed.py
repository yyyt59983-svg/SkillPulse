"""Clean database initializer for SkillPulse (no pre-seeded demo accounts)."""

import argparse

from .database import Base, engine, init_db


def seed(reset: bool = False) -> None:
    if reset:
        Base.metadata.drop_all(bind=engine)
    init_db()
    print("SkillPulse database initialized cleanly with no demo accounts.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Initialize clean SkillPulse database")
    parser.add_argument("--reset", action="store_true", help="Drop all tables before initializing")
    args = parser.parse_args()
    seed(reset=args.reset)


if __name__ == "__main__":
    main()
