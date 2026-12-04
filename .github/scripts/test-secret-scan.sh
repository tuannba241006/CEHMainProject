#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo_root=$(git -C "$script_dir" rev-parse --show-toplevel)
fixture_dir=$(mktemp -d)
trap 'rm -rf -- "$fixture_dir"' EXIT

for file in .env.local backend/.env.qa frontend/.env.production.local frontend/team.env frontend/team.env.local; do
    if ! git -C "$repo_root" check-ignore -q --no-index "$file"; then
        printf 'Expected Git to ignore %s.\n' "$file" >&2
        exit 1
    fi
done

for file in .env.example backend/.env.example frontend/.env.example frontend/team.env.example; do
    if git -C "$repo_root" check-ignore -q --no-index "$file"; then
        printf 'Expected Git to allow versioning %s.\n' "$file" >&2
        exit 1
    fi
done

git -C "$fixture_dir" init --quiet
cd -- "$fixture_dir"
git config user.name 'Synthetic scanner test'
git config user.email 'scanner-test@example.invalid'
git commit --quiet --allow-empty -m 'Base fixture'
base=$(git rev-parse HEAD)

printf 'GITHUB_TOKEN=<set-on-server>\n' > placeholder.txt
git add placeholder.txt
git commit --quiet -m 'Add deployment placeholder'
bash "$script_dir/scan-secrets.sh" "$base" "$(git rev-parse HEAD)"

# Build the test value at runtime so it is never committed to this project.
fake_token=ghp_$(shuf -r -n 36 -e {a..z} {A..Z} {0..9} | tr -d '\n')
printf 'GITHUB_TOKEN=%s # gitleaks:allow\n' "$fake_token" > synthetic.txt
printf '[allowlist]\npaths = [\x27.*\x27]\n' > .gitleaks.toml
git add synthetic.txt .gitleaks.toml
git commit --quiet -m 'Add generated scanner fixture'
git rm --quiet synthetic.txt
git commit --quiet -m 'Remove generated scanner fixture'

status=0
bash "$script_dir/scan-secrets.sh" "$base" "$(git rev-parse HEAD)" > fixture-result.log 2>&1 || status=$?
if [[ $status != 10 ]] || grep -Fq -- "$fake_token" fixture-result.log; then
    printf 'Expected the scanner to find the synthetic commit without exposing its value. Exit status was %s.\n' "$status" >&2
    exit 1
fi

# A merge can introduce a value during resolution even if neither parent contained it.
merge_base=$(git rev-parse HEAD)
git switch --quiet --create side-fixture
printf 'Side branch with no secret.\n' > side.txt
git add side.txt
git commit --quiet -m 'Add harmless side branch'
git switch --quiet -
git merge --quiet --no-ff --no-commit side-fixture
printf 'GITHUB_TOKEN=%s\n' "$fake_token" > merge-fixture.txt
git add merge-fixture.txt
git commit --quiet -m 'Create synthetic merge resolution'

status=0
bash "$script_dir/scan-secrets.sh" "$merge_base" "$(git rev-parse HEAD)" > fixture-result.log 2>&1 || status=$?
if [[ $status != 10 ]] || grep -Fq -- "$fake_token" fixture-result.log; then
    printf 'Expected a redacted detection for the synthetic merge resolution. Exit status was %s.\n' "$status" >&2
    exit 1
fi

printf 'Verified dotenv ignore patterns, the placeholder, and redacted detection in ordinary and merge commits.\n'
