# Run with JDK 21 and the paths to Forge's asm and asm-tree jars.
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
javac --release 17 -cp "$1:$2" -d "$out" ForgeZipIndex.java
printf 'Premain-Class: org.xmcl.ForgeZipIndex\n' > "$out/manifest"
jar --create --file forge-zip.jar --date=2025-01-01T00:00:00Z --manifest "$out/manifest" -C "$out" org
