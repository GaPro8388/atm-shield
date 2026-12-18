#!/usr/bin/env bash
set -euo pipefail
mkdir -p vendor/neurovision
gh api "/repos/${GITHUB_REPOSITORY}/actions/artifacts/17195282453/zip" > /tmp/neurovision-preview.zip
echo '6031a8c8e0eade5a2ccd3b138fe9fcde835d39105bc3c32f4e740e940af6a5a0  /tmp/neurovision-preview.zip' | sha256sum -c -
unzip -jo /tmp/neurovision-preview.zip neurovision.onnx -d vendor/neurovision
echo 'eee98aad877d9e63cd8e38b4726a108eef741d7b7a967d651c1dbc7e05d00457  vendor/neurovision/neurovision.onnx' | sha256sum -c -
cp node_modules/onnxruntime-web/dist/ort.wasm.min.mjs vendor/neurovision/
