#!/bin/sh
# Writes upload.zip for a ZIP deployment: the application files, with the
# single-container Dockerfile at the root, where the platform looks for it.
set -eu
cd "$(dirname "$0")/../.."
out="$PWD/upload.zip"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R package.json package-lock.json db src generator deploy "$stage"
cp deploy/single-container/Dockerfile "$stage/Dockerfile"
rm -f "$out"
bsdtar --format zip -cf "$out" -C "$stage" .
echo "Wrote $out"
