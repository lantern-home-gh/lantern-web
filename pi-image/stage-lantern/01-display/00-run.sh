#!/bin/bash -e
# 00-run.sh: turns the Lite image into a Lantern display: the display package, then what is the Pi's own (the boot
# partition's settings file, logs in memory, the never-blanking console, and the locked first user).

# pi-gen runs it on the build host with ROOTFS_DIR set; on_chroot runs commands inside the image. The package
# (display-package/, built by scripts/build-pi-image.sh into files/lantern-display.deb) brings the kiosk service and
# its launcher, Chromium's policies, security updates, and the hardware watchdog; its launcher reads the boot
# partition's lantern.txt before its own settings.

install -m 644 files/lantern-display.deb "${ROOTFS_DIR}/tmp/lantern-display.deb"
install -m 644 files/lantern.txt "${ROOTFS_DIR}/boot/firmware/lantern.txt"
install -d "${ROOTFS_DIR}/etc/systemd/journald.conf.d"
install -m 644 files/journald.conf "${ROOTFS_DIR}/etc/systemd/journald.conf.d/lantern.conf"

# The console never blanks: the display's own night mode (DSP-7) dims it.
sed -i 's/$/ consoleblank=0/' "${ROOTFS_DIR}/boot/firmware/cmdline.txt"

on_chroot <<'CHROOT'
# Its question for the server's address is left unanswered: the Pi's address is the boot partition's file.
DEBIAN_FRONTEND=noninteractive apt-get install --yes /tmp/lantern-display.deb
rm /tmp/lantern-display.deb
# The image's first user (FIRST_USER_NAME) gets a random password at build time; locking it means nobody signs in
# with it. Raspberry Pi Imager's customisation adds a user of the household's own, and SSH, through cloud-init.
passwd --lock "${FIRST_USER_NAME}"
CHROOT
