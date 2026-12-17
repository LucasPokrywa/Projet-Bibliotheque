#!/usr/bin/env bash
set -euo pipefail

channel="${RELEASE_CHANNEL:-production}"
case "$channel" in production|preview) ;; *) echo 'Canal EAS invalide' >&2; exit 1 ;; esac
mode="${1:?Indiquez plan, ota ou native}"
case "$mode" in plan|ota|native) ;; *) echo 'Mode de publication invalide' >&2; exit 1 ;; esac
if [[ "$mode" != plan ]]; then : "${EXPO_TOKEN:?Ajoutez le secret GitHub EXPO_TOKEN}"; fi
: "${GH_TOKEN:?La publication requiert le jeton GitHub Actions}"
: "${GITHUB_REPOSITORY:?Dépôt GitHub absent}"

node --experimental-strip-types scripts/sync-version.mjs
version=$(jq -er '.expo.version' app.json)
package=$(jq -er '.expo.android.package' app.json)
tag="v$version"
commit=$(git rev-parse HEAD)
tag_push=false
if [[ "${GITHUB_REF:-}" == refs/tags/* ]]; then
  tag_push=true
  if [[ "$channel" != production || "$GITHUB_REF" != "refs/tags/$tag" ]]; then
    echo "::error::Le tag ${GITHUB_REF#refs/tags/} doit correspondre à $tag dans mobile/app.json."
    exit 1
  fi
  if ! git merge-base --is-ancestor "$commit" refs/remotes/origin/main; then
    echo "::error::Le tag $tag doit désigner un commit déjà présent sur main."
    exit 1
  fi
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

fingerprint() {
  local platform="$1"
  local output="$work/fingerprint-$platform.json"
  local hash

  if ! eas fingerprint:generate --platform "$platform" --environment "$channel" \
      --non-interactive --json > "$output"; then
    echo "::error::Échec du calcul du fingerprint $platform" >&2
    return 1
  fi

  # Ignorer les éventuels messages avant l’objet JSON.
  if ! hash=$(sed -n '/^[[:space:]]*{/,$p' "$output" |
    jq -esr 'if length == 1 then .[0].hash else null end
      | strings | select(test("^[0-9a-f]{40,64}$"))'); then
    echo "::error::Fingerprint $platform invalide ou sortie EAS illisible" >&2
    return 1
  fi
  printf '%s\n' "$hash"
}

publish_ota() {
  local platform=$1 runtime=$2
  eas update --channel "$channel" --environment "$channel" --platform "$platform" \
    --message "Mobile $tag (${commit:0:12}, $platform)" --non-interactive
  echo "OTA $channel/$platform publiée pour $runtime."
}

compatible_build() {
  eas build:list --platform "$1" --channel "$channel" --runtime-version "$2" \
    --status finished --limit 1 --json --non-interactive | jq -er 'if length > 0 then "yes" else "no" end'
}

channel_has_build() {
  eas build:list --platform "$1" --channel "$channel" --status finished \
    --limit 1 --json --non-interactive | jq -er 'if length > 0 then "yes" else "no" end'
}

if [[ "$channel" == preview ]]; then
  if [[ "$mode" == plan ]]; then
    echo 'mode=ota' >> "${GITHUB_OUTPUT:?Sortie GitHub Actions absente}"
    exit 0
  fi
  [[ "$mode" == ota ]] || { echo 'Le canal preview est réservé aux OTA de test.' >&2; exit 1; }
  eligible=0
  for platform in android ios; do
    available=$(channel_has_build "$platform")
    if [[ "$available" == no ]]; then
      echo "::notice::Aucun build preview $platform enregistré."
      continue
    fi
    runtime=$(fingerprint "$platform")
    compatible=$(compatible_build "$platform" "$runtime")
    if [[ "$compatible" == yes ]]; then
      publish_ota "$platform" "$runtime"
      eligible=1
    else
      echo "::notice::Aucun build preview $platform pour $runtime. Aucun OTA envoyé à cette plateforme."
    fi
  done
  if [[ "$eligible" == 0 ]]; then
    echo 'Construisez d’abord un APK avec le profil preview, puis relancez le workflow.' >&2
    exit 1
  fi
  exit 0
fi

# Lire toutes les releases avant de décider. Une panne API ne peut pas déclencher un nouveau build.
gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100" > "$work/releases.json"
latest=$(jq -r '.[][] | select(.draft == false and .prerelease == false) | .tag_name |
  select(test("^v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"))' "$work/releases.json" |
  sort -V | tail -n 1)
current=$(jq -c --arg tag "$tag" '[.[][] | select(.tag_name == $tag)][0] // null' "$work/releases.json")
if [[ -n "$latest" && $(printf '%s\n' "$latest" "$tag" | sort -V | tail -n 1) != "$tag" ]]; then
  echo "::error::La version $tag est antérieure à $latest. Augmentez mobile/app.json."
  exit 1
fi

if [[ "$current" != null && $(jq -r '.draft' <<< "$current") == false ]]; then
  if [[ $(jq -r '.prerelease' <<< "$current") != false ]]; then
    echo "::error::$tag existe déjà comme préversion. Choisissez une nouvelle version publique."
    exit 1
  fi
  if [[ "$mode" == plan ]]; then
    if [[ "$tag_push" == true ]]; then
      echo "La release $tag existe déjà."
      echo 'mode=none' >> "${GITHUB_OUTPUT:?Sortie GitHub Actions absente}"
    else
      echo 'mode=ota' >> "${GITHUB_OUTPUT:?Sortie GitHub Actions absente}"
    fi
    exit 0
  fi
  if [[ "$mode" == native ]]; then
    echo "La version $tag est déjà publiée. Aucun APK à recompiler."
    exit 0
  fi
  # Cas OTA : seul le runtime déclaré par l’APK publié fait foi sur Android.
  gh release download "$tag" --repo "$GITHUB_REPOSITORY" --pattern 'mobile-runtime.json' --dir "$work" || {
    echo "::error::La release $tag n’a pas de référence runtime. Publiez une nouvelle version native."
    exit 1
  }
  released_runtime=$(jq -er --arg version "$version" '
    select(.version == $version and .platform == "android") | .runtimeVersion | select(test("^[0-9a-f]{40,64}$"))' "$work/mobile-runtime.json")
  android_runtime=$(fingerprint android)
  if [[ "$android_runtime" != "$released_runtime" ]]; then
    echo "::error::Runtime Android modifié ($released_runtime → $android_runtime). Augmentez la version dans mobile/app.json et lancez npm run version:sync. Aucun OTA production publié."
    exit 1
  fi
  ios_available=$(channel_has_build ios)
  ios_compatible=no
  if [[ "$ios_available" == yes ]]; then
    ios_runtime=$(fingerprint ios)
    ios_compatible=$(compatible_build ios "$ios_runtime")
  fi
  publish_ota android "$android_runtime"
  if [[ "$ios_compatible" == yes ]]; then
    publish_ota ios "$ios_runtime"
  else
    echo "::notice::Aucun build iOS production compatible. OTA iOS ignoré."
  fi
  exit 0
fi

# Un tag réservé peut être repris après une correction de CI ou de documentation.
release_commit="$commit"
existing_tag=()
if git show-ref --verify --quiet "refs/tags/$tag"; then
  release_commit=$(git rev-list -n 1 "$tag")
  if ! git merge-base --is-ancestor "$release_commit" "$commit" ||
    ! git diff --quiet "$release_commit" "$commit" -- mobile ':(exclude)mobile/README.md' ':(exclude)mobile/scripts/release.sh'; then
    echo "::error::Le tag $tag désigne une autre version du mobile. Ne déplacez pas ce tag et choisissez une version libre."
    exit 1
  fi
  existing_tag=(--verify-tag)
fi
marker="<!-- mobile-release:$release_commit -->"
if [[ "$current" != null ]] && ! jq -e --arg marker "$marker" --arg commit "$release_commit" '
  .draft and (.body | contains($marker)) and .target_commitish == $commit' <<< "$current" >/dev/null; then
  echo "::error::Un brouillon $tag existe déjà pour une autre publication."
  exit 1
fi
if [[ "$mode" == plan ]]; then
  echo 'mode=native' >> "${GITHUB_OUTPUT:?Sortie GitHub Actions absente}"
  exit 0
fi
[[ "$mode" == native ]] || { echo 'Une nouvelle version nécessite le runner Android local.' >&2; exit 1; }

apk="$work/bibliotheque-$tag.apk"
build_tools=$(find "${ANDROID_HOME:?SDK Android absent}/build-tools" -name apksigner -type f | sort -V | tail -n 1)
[[ -x "$build_tools" && -x "${build_tools%/*}/aapt" ]] || { echo 'Android Build Tools manquants.' >&2; exit 1; }
command -v unzip >/dev/null
# Limite les workers, mais laisse assez de métadonnées JVM à R8 et au lint Android.
: "${GRADLE_OPTS:=-Dorg.gradle.jvmargs=\"-Xmx3g -XX:MaxMetaspaceSize=1536m -Dfile.encoding=UTF-8\" -Dorg.gradle.workers.max=2 -Dorg.gradle.parallel=false}"
export GRADLE_OPTS
env -u GH_TOKEN -u GITHUB_TOKEN eas build --platform android --profile production --local --output "$apk" --freeze-credentials --non-interactive
runtime=$(unzip -p "$apk" assets/fingerprint)
[[ "$runtime" =~ ^[0-9a-f]{40,64}$ ]] || { echo 'Empreinte native absente ou invalide dans l’APK.' >&2; exit 1; }
manifest=$("${build_tools%/*}/aapt" dump xmltree "$apk" AndroidManifest.xml)
grep -Eq 'expo-channel-name[^[:alnum:]]+production' <<< "$manifest" || {
  echo 'L’APK doit être configuré pour le canal production.' >&2
  exit 1
}
apk_certificate() {
  "$build_tools" verify --print-certs "$1" |
    sed -nE 's/^.*[Ss]igner.* certificate SHA-256 digest: ([[:xdigit:]]{64})$/\1/p' | tr '[:upper:]' '[:lower:]' | sort -u
}
apk_version_code() {
  sed -n "s/^package:.* versionCode='\([1-9][0-9]*\)'.*/\1/p"
}
certificate=$(apk_certificate "$apk")
[[ "$certificate" =~ ^[0-9a-f]{64}$ ]] || { echo 'Impossible de déterminer un certificat APK unique' >&2; exit 1; }
badging=$("${build_tools%/*}/aapt" dump badging "$apk")
grep -F "package: name='$package'" <<< "$badging" | grep -F "versionName='$version'" >/dev/null
version_code=$(apk_version_code <<< "$badging")
[[ "$version_code" =~ ^[1-9][0-9]*$ ]] || { echo 'Code de version Android invalide' >&2; exit 1; }

previous_assets=$(jq -r --arg tag "$latest" '.[][] | select(.tag_name == $tag) | .assets[]?.name' "$work/releases.json")
previous_certificate=''
previous_code=''
if grep -Fxq 'mobile-runtime.json' <<< "$previous_assets"; then
  mkdir "$work/previous"
  gh release download "$latest" --repo "$GITHUB_REPOSITORY" --pattern 'mobile-runtime.json' --dir "$work/previous"
  previous_certificate=$(jq -er '.signingCertificateSha256' "$work/previous/mobile-runtime.json")
  previous_code=$(jq -er '.versionCode' "$work/previous/mobile-runtime.json")
elif grep -Fxq 'bibliotheque.apk' <<< "$previous_assets"; then
  # Migration de la release historique v1.0.0, qui ne publiait pas de métadonnées.
  mkdir "$work/previous"
  gh release download "$latest" --repo "$GITHUB_REPOSITORY" --pattern 'bibliotheque.apk' --dir "$work/previous"
  previous_certificate=$(apk_certificate "$work/previous/bibliotheque.apk")
  previous_code=$("${build_tools%/*}/aapt" dump badging "$work/previous/bibliotheque.apk" | apk_version_code)
  [[ "$previous_certificate" =~ ^[0-9a-f]{64}$ ]] || { echo 'Certificat de l’ancien APK introuvable' >&2; exit 1; }
fi
if [[ -n "$previous_certificate" ]]; then
  if [[ ! "$previous_code" =~ ^[1-9][0-9]*$ || "$previous_certificate" != "$certificate" ]] || (( previous_code >= version_code )); then
      echo 'Le certificat Android a changé ou le code de version n’a pas augmenté. Mise à jour native impossible.' >&2
      exit 1
  fi
fi
jq -n --arg version "$version" --arg runtime "$runtime" --arg commit "$release_commit" \
  --arg certificate "$certificate" --argjson versionCode "$version_code" \
  '{version: $version, platform: "android", runtimeVersion: $runtime, buildLocation: "local", commit: $commit,
    signingCertificateSha256: $certificate, versionCode: $versionCode}' > "$work/mobile-runtime.json"

if [[ "$current" == null ]]; then
  notes=(--generate-notes --notes "$marker")
  if [[ -n "$latest" ]]; then notes+=(--notes-start-tag "$latest"); fi
  gh release create "$tag" --repo "$GITHUB_REPOSITORY" --draft --target "$release_commit" --title "Ma Bibliothèque $tag" "${existing_tag[@]}" "${notes[@]}"
fi
gh release upload "$tag" "$apk" "$work/mobile-runtime.json" --repo "$GITHUB_REPOSITORY" --clobber
gh release edit "$tag" --repo "$GITHUB_REPOSITORY" --draft=false --latest

