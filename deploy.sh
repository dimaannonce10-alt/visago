#!/usr/bin/env bash
set -euo pipefail

# One-command safe GitHub Pages publisher for Visago (branch-based, requires only 'repo' scope).
# Usage:
#   export GITHUB_TOKEN="your_token"
#   ./deploy.sh [repo-name]

REPO_NAME="${1:-visago}"

if [[ -z "${GITHUB_TOKEN:-}" ]]; then
  echo "Error: Please set GITHUB_TOKEN in your environment first."
  echo "Example: export GITHUB_TOKEN=\"your_token_here\" && ./deploy.sh"
  exit 1
fi

echo "1/4 Verifying GitHub account..."
USERNAME="$(curl -sSL -H "Authorization: Bearer ${GITHUB_TOKEN}" -H "Accept: application/vnd.github+json" https://api.github.com/user | python3 -c "import sys, json; print(json.load(sys.stdin)['login'])")"
echo "    Authenticated as: ${USERNAME}"

echo "2/4 Ensuring public repository '${REPO_NAME}' exists..."
curl -sSL -o /dev/null -X POST \
  -H "Authorization: Bearer ${GITHUB_TOKEN}" \
  -H "Accept: application/vnd.github+json" \
  https://api.github.com/user/repos \
  -d "{\"name\":\"${REPO_NAME}\",\"description\":\"Visago — Multilingual Career & Visa Portal\",\"private\":false}" || true

echo "3/4 Pushing Visago to GitHub (main branch)..."
git branch -M main
git remote remove origin 2>/dev/null || true
git remote add origin "https://github.com/${USERNAME}/${REPO_NAME}.git"

AUTH_HEADER="$(printf "x-access-token:%s" "${GITHUB_TOKEN}" | base64 | tr -d '\n')"
git -c "http.extraheader=AUTHORIZATION: basic ${AUTH_HEADER}" push -u origin main --force

echo "4/4 Enabling GitHub Pages from branch 'main'..."
PAGES_RESP="$(curl -sS -w "\n%{http_code}" -X POST \
  -H "Authorization: Bearer ${GITHUB_TOKEN}" \
  -H "Accept: application/vnd.github+json" \
  "https://api.github.com/repos/${USERNAME}/${REPO_NAME}/pages" \
  -d '{"source":{"branch":"main","path":"/"}}')"
HTTP_CODE="$(echo "${PAGES_RESP}" | tail -n1)"

if [[ "${HTTP_CODE}" == "409" ]]; then
  curl -sSL -o /dev/null -X PUT \
    -H "Authorization: Bearer ${GITHUB_TOKEN}" \
    -H "Accept: application/vnd.github+json" \
    "https://api.github.com/repos/${USERNAME}/${REPO_NAME}/pages" \
    -d '{"build_type":"legacy","source":{"branch":"main","path":"/"}}' || true
fi

echo ""
echo "Visago deployed successfully!"
echo "Repository : https://github.com/${USERNAME}/${REPO_NAME}"
echo "Live URL   : https://${USERNAME}.github.io/${REPO_NAME}/"
