#!/bin/sh
set -eu
file build/systemcore/studio | grep -q 'ELF 64-bit.*ARM aarch64' || {
 echo 'Build on Linux ARM64 or set SYSTEMCORE_NODE to its matching Node binary.' >&2
 exit 1
}
version=$(node -p 'require("./package.json").version')
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/data/opt/doglog-studio"
mkdir -p "$stage/control" "$stage/data/etc/systemd/system" "$app"
cp systemcore/ipk/doglog-studio*.service "$stage/data/etc/systemd/system/"
cp systemcore/ipk/postinst systemcore/ipk/prerm systemcore/ipk/postrm "$stage/control/"
chmod 755 "$stage/control/"*
cp build/systemcore/studio "$app/"
cp -R build/systemcore-web "$app/web"
cat > "$stage/control/control" <<END
Package: doglog-studio
Version: $version
Description: Live telemetry, log analysis and shared dashboards
Section: development
Priority: optional
Maintainer: Team 581
Architecture: all
Source: local
X-Display-Name: DogLog Studio
X-Port: 5819
X-Has-UI: true
X-Auto-Start: true
X-Services: doglog-studio.service
X-Icon-Path: /opt/doglog-studio/web/pwa-192x192.png
END
export COPYFILE_DISABLE=1
tar --format ustar -czf "$stage/control.tar.gz" -C "$stage/control" .
tar --format ustar -czf "$stage/data.tar.gz" -C "$stage/data" .
(cd "$stage" && ar rcS studio.ipk control.tar.gz data.tar.gz)
(cd "$stage" && ar t studio.ipk | grep -qx data.tar.gz)
mv "$stage/studio.ipk" "build/doglog-studio-$version.ipk"
