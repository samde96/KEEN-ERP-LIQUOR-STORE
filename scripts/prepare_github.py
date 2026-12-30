"""Export current Git-visible source into clean folders without old Git history.

Run from anywhere: python scripts/prepare_github.py
Use --output github-ready-new for a later snapshot. Existing exports are never deleted.
"""

import argparse
from pathlib import Path
import re
import shutil
import subprocess


ROOT = Path(__file__).resolve().parents[1]
REPOSITORIES = ("backend", "frontend")
SECRET_KEY = re.compile(
    r"PASSWORD|SECRET|PASSKEY|API_KEY|CONSUMER_KEY|ENCRYPTION_KEY|TOKEN", re.I
)
CREDENTIAL_PATTERN = re.compile(
    rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"
    rb"|gh[pousr]_[A-Za-z0-9]{20,}"
    rb"|github_pat_[A-Za-z0-9_]{30,}"
    rb"|AKIA[A-Z0-9]{16}"
    rb"|sk-(?:proj-)?[A-Za-z0-9_-]{24,}"
    rb"|re_[A-Za-z0-9]{24,}"
)
SENSITIVE_PATH = re.compile(
    r"(^|/)(\.git|\.vercel|node_modules|target|dist|dev-dist|coverage|"
    r"playwright-report|test-results|backups|uploads)(/|$)"
    r"|(^|/)(\.env(?:\..*)?|\.envrc|\.npmrc|\.netrc|cookies[^/]*\.txt|"
    r"login_payload\.json|login_resp[^/]*\.json|ai_resp[^/]*\.json|keen-device-backup-[^/]*\.json|[^/]*\.offline-backup\.json)$"
    r"|\.(pem|key|p12|pfx|jks|keystore|p8|dump|backup|log|db|sqlite3?)$",
    re.I,
)


def git_paths(repo, *arguments):
    result = subprocess.check_output(
        ["git", "-C", str(repo), "ls-files", "-z", *arguments]
    )
    return {entry.decode("utf-8") for entry in result.split(b"\0") if entry}


def local_secrets():
    values = set()
    for file in (ROOT / ".env", ROOT / "backend" / ".env", ROOT / "frontend" / ".env"):
        if not file.is_file():
            continue
        for line in file.read_text(encoding="utf-8-sig").splitlines():
            key, separator, value = line.partition("=")
            value = value.strip().strip("\"").strip("'")
            if separator and SECRET_KEY.search(key) and len(value) >= 8:
                if not re.search(r"change.me|change.this|example|placeholder|your[_-]", value, re.I):
                    values.add(value.encode("utf-8"))
    return values


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default="github-ready")
    args = parser.parse_args()
    destination = (ROOT / args.output).resolve()
    if destination.parent != ROOT or not destination.name.startswith("github-ready"):
        raise SystemExit("Output must be a github-ready* folder directly in the workspace.")
    if destination.exists() and any(destination.iterdir()):
        raise SystemExit("Output already contains files. Choose a new --output github-ready-NAME.")

    secrets = local_secrets()
    exports = {}
    errors = []
    for name in REPOSITORIES:
        repo = ROOT / name
        ignored_tracked = git_paths(repo, "--cached", "--ignored", "--exclude-standard")
        if ignored_tracked:
            errors.extend(f"{name}/{path}: ignored file is still tracked" for path in sorted(ignored_tracked))
        candidates = git_paths(repo, "--cached", "--others", "--exclude-standard")
        exports[name] = []
        for relative in sorted(candidates):
            source = repo / relative
            if source.is_symlink():
                errors.append(f"{name}/{relative}: review symbolic link before export")
                continue
            if not source.is_file():
                continue  # A tracked file deleted in the working tree stays deleted.
            if not source.resolve().is_relative_to(repo.resolve()):
                errors.append(f"{name}/{relative}: path escapes source repository")
                continue
            if SENSITIVE_PATH.search(relative) and Path(relative).name != ".env.example":
                errors.append(f"{name}/{relative}: sensitive or generated filename")
                continue
            data = source.read_bytes()
            if any(value in data for value in secrets) or CREDENTIAL_PATTERN.search(data):
                errors.append(f"{name}/{relative}: credential match (value hidden)")
                continue
            exports[name].append(relative)

    if errors:
        raise SystemExit("Export stopped before copying:\n" + "\n".join(errors))

    for name, paths in exports.items():
        for relative in paths:
            target = destination / name / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / name / relative, target)
        print(f"{name}: exported {len(paths)} files without Git history or local artifacts.")

    readme = ROOT / "docs" / "GITHUB_UPLOAD.md"
    shutil.copy2(readme, destination / "README.md")
    print(f"Upload folders: {destination}")
    print("Original files, Git histories, remotes, and credentials were preserved.")
    print("Rotate the previously hardcoded login password before deployment.")


if __name__ == "__main__":
    main()
