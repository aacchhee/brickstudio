"""Entry point for the packaged Windows app."""

from argparse import ArgumentParser
from pathlib import Path

from studio.windows import main


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("--offline-check", action="store_true")
    parser.add_argument("--log", type=Path, help="Write the offline check results to this file")
    args = parser.parse_args()
    if args.log:
        with args.log.open("w", encoding="utf-8", buffering=1) as log:
            main(verify=args.offline_check, report=lambda message: print(message, file=log, flush=True))
    else:
        main(verify=args.offline_check)
