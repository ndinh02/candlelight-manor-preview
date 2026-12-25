#!/usr/bin/env bash
# Candlelight Manor — glTF 2.0 Compression Wrapper (KTX2 ETC1S/UASTC + Meshopt)
# Pipeline from bible/03_tech_and_asset_pipeline.md §3.1:
#   dedup -> prune -> etc1s (sRGB albedo/emissive) -> uastc (linear normal/ORM) -> meshopt -> inspect
#
# Never runs `simplify` automatically (preserves crisp 2–8 mm physical bevels on hero props & weapons).

set -euo pipefail

INPUT=""
OUT=""
DRY_RUN=0
SKIP_KTX2=0
QUALITY=208
COMPRESSION=3
UASTC_LEVEL=3
ZSTD_LEVEL=18
MESHOPT_LEVEL="medium"

usage() {
  cat <<'EOF'
Usage:
  candlelight_test_01/tools/compress_assets.sh --in <file.glb|dir> --out <file.glb|dir> [options]

Options:
  --in <path>            Input raw .glb file or directory of .glb files
  --out <path>           Output compressed .glb file or output directory
  --quality <1-255>      ETC1S quality for baseColor/emissive (default: 208)
  --compression <0-5>    ETC1S compression level (default: 3)
  --uastc-level <0-4>    UASTC level for normal/ORM textures (default: 3)
  --zstd <1-22>          Zstd supercompression level for UASTC (default: 18)
  --meshopt <level>      Meshopt level: medium|high (default: medium)
  --skip-ktx2            Run dedup/prune/meshopt only (useful when toktx is not installed)
  --dry-run              Print planned commands without modifying files
  -h, --help             Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --in) INPUT="${2:-}"; shift 2 ;;
    --out) OUT="${2:-}"; shift 2 ;;
    --quality) QUALITY="${2:-}"; shift 2 ;;
    --compression) COMPRESSION="${2:-}"; shift 2 ;;
    --uastc-level) UASTC_LEVEL="${2:-}"; shift 2 ;;
    --zstd) ZSTD_LEVEL="${2:-}"; shift 2 ;;
    --meshopt) MESHOPT_LEVEL="${2:-}"; shift 2 ;;
    --skip-ktx2) SKIP_KTX2=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "[ERROR] Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [[ -z "$INPUT" || -z "$OUT" ]]; then
  echo "[ERROR] Both --in and --out are required." >&2
  usage >&2
  exit 2
fi

if [[ ! -e "$INPUT" ]]; then
  echo "[ERROR] Input path not found: $INPUT" >&2
  exit 1
fi

# Resolve gltf-transform CLI (prefer local binary, then npx)
GLTF_CLI=()
if command -v gltf-transform >/dev/null 2>&1; then
  GLTF_CLI=(gltf-transform)
elif [[ -x "candlelight_test_01/engine/node_modules/.bin/gltf-transform" ]]; then
  GLTF_CLI=("candlelight_test_01/engine/node_modules/.bin/gltf-transform")
elif command -v npx >/dev/null 2>&1; then
  GLTF_CLI=(npx --no-install gltf-transform)
else
  echo "[ERROR] Neither gltf-transform nor npx found on PATH." >&2
  echo "Install with: npm install -D --prefix candlelight_test_01/engine @gltf-transform/cli" >&2
  exit 1
fi

if [[ "$DRY_RUN" -eq 0 ]]; then
  if ! "${GLTF_CLI[@]}" --version >/dev/null 2>&1; then
    echo "[ERROR] @gltf-transform/cli is not installed locally." >&2
    echo "Install with: npm install -D --prefix candlelight_test_01/engine @gltf-transform/cli" >&2
    exit 1
  fi
fi

if [[ "$SKIP_KTX2" -eq 0 ]] && ! command -v toktx >/dev/null 2>&1; then
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[WARN] toktx (KTX-Software) not found on PATH; continuing because --dry-run is set."
  else
    echo "[ERROR] toktx (KTX-Software) is required for KTX2 ETC1S/UASTC encoding." >&2
    echo "Install KTX-Software: https://github.com/KhronosGroup/KTX-Software/releases" >&2
    echo "Or pass --skip-ktx2 to run dedup + prune + meshopt only." >&2
    exit 1
  fi
fi

TMP_DIR="$(mktemp -d -t manor_gltf_XXXXXX)"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

compress_one() {
  local src="$1"
  local dst="$2"
  local step1="$TMP_DIR/step1_dedup.glb"
  local step2="$TMP_DIR/step2_prune.glb"
  local step3="$TMP_DIR/step3_etc1s.glb"
  local step4="$TMP_DIR/step4_uastc.glb"
  local pre_meshopt="$step2"

  echo "[COMPRESS] $src -> $dst"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "  ${GLTF_CLI[*]} dedup \"$src\" \"$step1\""
    echo "  ${GLTF_CLI[*]} prune \"$step1\" \"$step2\""
    if [[ "$SKIP_KTX2" -eq 0 ]]; then
      echo "  ${GLTF_CLI[*]} etc1s \"$step2\" \"$step3\" --slots \"(baseColorTexture|emissiveTexture)\" --quality $QUALITY --compression $COMPRESSION"
      echo "  ${GLTF_CLI[*]} uastc \"$step3\" \"$step4\" --slots \"(normalTexture|metallicRoughnessTexture|occlusionTexture)\" --level $UASTC_LEVEL --rdo --rdo-lambda 1.0 --zstd $ZSTD_LEVEL"
      pre_meshopt="$step4"
    fi
    echo "  ${GLTF_CLI[*]} meshopt \"$pre_meshopt\" \"$dst\" --level $MESHOPT_LEVEL"
    echo "  ${GLTF_CLI[*]} inspect \"$dst\""
    return
  fi

  mkdir -p "$(dirname "$dst")"
  "${GLTF_CLI[@]}" dedup "$src" "$step1"
  "${GLTF_CLI[@]}" prune "$step1" "$step2"

  if [[ "$SKIP_KTX2" -eq 0 ]]; then
    # sRGB color/emissive maps -> ETC1S (6-10x smaller; crisp under warm candlelight)
    "${GLTF_CLI[@]}" etc1s "$step2" "$step3" \
      --slots "(baseColorTexture|emissiveTexture)" \
      --quality "$QUALITY" --compression "$COMPRESSION"
    # Linear normals & packed ORM -> UASTC + Zstd (avoids blocky normal artifacts on curved bevels)
    "${GLTF_CLI[@]}" uastc "$step3" "$step4" \
      --slots "(normalTexture|metallicRoughnessTexture|occlusionTexture)" \
      --level "$UASTC_LEVEL" --rdo --rdo-lambda 1.0 --zstd "$ZSTD_LEVEL"
    pre_meshopt="$step4"
  fi

  "${GLTF_CLI[@]}" meshopt "$pre_meshopt" "$dst" --level "$MESHOPT_LEVEL"
  rm -f "$step1" "$step2" "$step3" "$step4"

  echo "[INSPECT] $dst"
  "${GLTF_CLI[@]}" inspect "$dst"
}

if [[ -d "$INPUT" ]]; then
  found=0
  shopt -s nullglob
  while IFS= read -r -d '' file; do
    found=1
    rel="${file#"$INPUT"/}"
    compress_one "$file" "$OUT/$rel"
  done < <(find "$INPUT" -type f -name '*.glb' ! -name '*_col.glb' -print0 | sort -z)
  if [[ "$found" -eq 0 ]]; then
    echo "[INFO] No non-collision .glb files found under $INPUT"
  fi
else
  compress_one "$INPUT" "$OUT"
fi

echo "[DONE] Compression pipeline complete."
