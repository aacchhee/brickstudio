"""Entry point for the packaged Windows app."""

from argparse import ArgumentParser
from pathlib import Path

from studio.windows import main


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("--offline-check", action="store_true")
    parser.add_argument("--log", type=Path, help="Write the offline check results to this file")
    parser.add_argument("--check-profile", type=Path, help="Disposable WebView2 profile for restart tests")
    parser.add_argument("--reopen", action="store_true", help="Check the saved lesson on the second test launch")
    args = parser.parse_args()
    if args.check_profile and not args.offline_check:
        parser.error("--check-profile requires --offline-check")
    if args.reopen and not args.check_profile:
        parser.error("--reopen requires --check-profile")
    options = dict(verify=args.offline_check, check_profile=args.check_profile, reopen=args.reopen)
    if args.log:
        with args.log.open("w", encoding="utf-8", buffering=1) as log:
            main(**options, report=lambda message: print(message, file=log, flush=True))
    else:
        main(**options)
