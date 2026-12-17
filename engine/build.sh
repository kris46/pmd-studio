# Rebuilds wasm/pmd_studio_wasm.wasm from the Rust sources in engine/.
# Needs rustup; the first run also adds the wasm32 target.
set -e
cd "$(dirname "$0")"
rustup target add wasm32-unknown-unknown
cd wasm
cargo build --target wasm32-unknown-unknown --release
cp target/wasm32-unknown-unknown/release/pmd_studio_wasm.wasm ../../wasm/pmd_studio_wasm.wasm
echo "engine rebuilt: wasm/pmd_studio_wasm.wasm"
