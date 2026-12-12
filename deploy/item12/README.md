# iPhone performance build with Node 26.15.0

This release uses the application source at [33136eef78dbe488f7287dda38de1db24dd0effc](https://github.com/malthelm/aurral/commit/33136eef78dbe488f7287dda38de1db24dd0effc), tree `d3f89e78b9651408811e943ccece5d8f24386038`. Its parent is `1b45289fd0838f9f94450f8ab58155c4807c3f13`. The app source includes the iPhone Now Playing fixes and the Discover rail touch performance change. This release metadata does not enter the application build context.

The [Dockerfile](Dockerfile) pins the official Node 26.15.0 OCI index `sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818`. Its Linux amd64 manifest is `sha256:162e49f454d1aae9f0eaf79a79b81d26bb1adc3f0a8d696c1edeee2247bd5ca3`. Both install stages and the frontend/backend build use that binary. The tools and runtime stages inherit the same base. Node 26.15.0 contains the [December 9, 2026 security updates](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases).

The tested Linux amd64 artifact has OCI index `sha256:c0cb7a351595efffd56071b0e2d32b87a35cd25ad46b7d132cbf105692cf8c7a`, platform manifest `sha256:13eb37c6309bb8911e5dd8536a3f8fd52fdfee3465420c8fdaebed2d58ab1b02`, and BuildKit attestation manifest `sha256:44e0516295e5bb09962d0f97b65f349b5c715de177ff4241aa023dd933c49f40`. These identify the tested artifact. The build recipe SHA-256 is `bc2282a76e8ae50fefe34e747cb47b37a17ee65a9d7ba0e2abd9351a34f7e7e2`. Other OCI inputs and the yt-dlp asset checksum are pinned in the Dockerfile. The recipe retains ordinary Debian APT resolution, so exact output bytes can vary with release timestamps and APT repository state. The image digest identifies the original artifact, including its provenance and SBOM.

## Build from the pinned application source

Run these commands from this branch in a Git clone with Docker Buildx.

```sh
revision=33136eef78dbe488f7287dda38de1db24dd0effc
tree=d3f89e78b9651408811e943ccece5d8f24386038
recipe="$PWD/deploy/item12/Dockerfile"
context=$(mktemp -d)
test "$(git rev-parse "$revision^{tree}")" = "$tree" || exit 1
git -c tar.umask=0022 archive "$revision" > "$context/source.tar"
mkdir "$context/source"
tar --same-permissions -xf "$context/source.tar" -C "$context/source"
recipe_digest=$(sha256sum "$recipe" | cut -d ' ' -f1)
docker buildx build --platform linux/amd64 --provenance=mode=max --sbom=true \
  --file "$recipe" --build-arg APP_VERSION=3.4.0-iphone.33136eef \
  --build-arg GITHUB_REPO=malthelm/aurral \
  --label "org.opencontainers.image.revision=$revision" \
  --label org.opencontainers.image.source=https://github.com/malthelm/aurral \
  --label org.opencontainers.image.version=3.4.0-iphone.33136eef \
  --label "io.aurral.source-tree=$tree" \
  --label "io.aurral.recipe-sha256=$recipe_digest" \
  --metadata-file "$context/build-metadata.json" \
  --load --tag aurral-item12-candidate:node26.15.0 "$context/source"
```

The copied build manifests use Node 26.15.0 for pnpm engine validation. The app package manifest and frozen lockfile come from the pinned source tree.
