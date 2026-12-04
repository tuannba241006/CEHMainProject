#!/usr/bin/env bash
set -euo pipefail

base_sha=${1:-}
head_sha=${2:-}
if [[ ! $base_sha =~ ^[0-9a-f]{40}$ || ! $head_sha =~ ^[0-9a-f]{40}$ ]]; then
    printf 'Expected the base and head commit SHAs.\n' >&2
    exit 2
fi

scan_dir=$(mktemp -d)
trap 'rm -rf -- "$scan_dir"' EXIT

# Apply the built-in rules and ignore in-repository rules or suppressions.
printf '[extend]\nuseDefault = true\n' > "$scan_dir/gitleaks.toml"
touch "$scan_dir/.gitleaksignore"

status=0
gitleaks git --config "$scan_dir/gitleaks.toml" \
    --gitleaks-ignore-path "$scan_dir/.gitleaksignore" --ignore-gitleaks-allow \
    --redact=100 --no-banner --no-color --exit-code=10 \
    --log-opts="--diff-merges=first-parent $base_sha..$head_sha" . > "$scan_dir/output.log" 2>&1 || status=$?

case $status in
    0) printf 'No secrets detected in the scanned commits.\n' ;;
    10) printf 'Potential secrets detected in the scanned commits. Review locally with redaction enabled.\n' >&2 ;;
    *) printf 'Secret scanning could not complete. Gitleaks exit status was %s.\n' "$status" >&2 ;;
esac
exit "$status"
