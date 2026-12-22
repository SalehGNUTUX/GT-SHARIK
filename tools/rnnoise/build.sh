#!/bin/sh
# Builds RNNoise (xiph.org, BSD-3-Clause) to WebAssembly, for the voice isolation (app/js/denoise-worklet.js).
# Everything pinned: the source commit, the model's SHA-256, the compiler (the emsdk image in .github/workflows/rnnoise.yml),
# so the same file comes out each time, and the one in app/vendor can be checked against a new build.
#   sh tools/rnnoise/build.sh <out dir> [simd|plain]   (the small model: 2.9 MB; the full one would be 6)
set -eu
OUT=$(mkdir -p "$1" && cd "$1" && pwd); KIND=${2:-simd}
COMMIT=904a876dce1f9ab8860c0a5000ed151f9f6eef58        # tag v0.2
DATA_SHA=4ac81c5c0884ec4bd5907026aaae16209b7b76cd9d7f71af582094a2f98f4b43
W=$(mktemp -d); cd "$W"
git init -q rn && cd rn && git fetch -q --depth 1 https://github.com/xiph/rnnoise.git $COMMIT && git checkout -q FETCH_HEAD
V=$(cat model_version)
python3 -c "import urllib.request,sys; urllib.request.urlretrieve(sys.argv[1], 'm.tgz')" "https://media.xiph.org/rnnoise/models/rnnoise_data-$V.tar.gz"
echo "$DATA_SHA  m.tgz" | sha256sum -c -
tar xzf m.tgz src
# v0.2 lacks it on the plain (no SSE, no NEON) path that WebAssembly takes: only OPUS_CLEAR is used from it
cat > src/os_support.h <<'H'
#ifndef OS_SUPPORT_H
#define OS_SUPPORT_H
#include <string.h>
#define OPUS_CLEAR(dst, n) (memset((dst), 0, (n)*sizeof(*(dst))))
#endif
H
cp src/rnnoise_data_little.c src/rnnoise_data.c; cp src/rnnoise_data_little.h src/rnnoise_data.h
FLAGS=""; [ "$KIND" = simd ] && FLAGS="-msimd128 -mavx2"     # WebAssembly SIMD (Chrome 91+): the AVX path, carried by emscripten on 128-bit SIMD
emcc -O3 -DNDEBUG $FLAGS -Iinclude -Isrc \
  src/denoise.c src/rnn.c src/pitch.c src/kiss_fft.c src/celt_lpc.c src/nnet.c src/nnet_default.c src/parse_lpcnet_weights.c src/rnnoise_data.c src/rnnoise_tables.c \
  -sSTANDALONE_WASM --no-entry -sFILESYSTEM=0 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sSTACK_SIZE=262144 \
  -sEXPORTED_FUNCTIONS=_rnnoise_create,_rnnoise_destroy,_rnnoise_process_frame,_rnnoise_get_frame_size,_malloc,_free \
  -ffile-prefix-map="$W"=. -o "$OUT/rnnoise-$KIND.wasm"
cp COPYING "$OUT/rnnoise-LICENSE.txt"
cd / && rm -rf "$W"
ls -l "$OUT"
