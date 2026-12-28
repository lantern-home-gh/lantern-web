#!/bin/bash -e
# prerun.sh: pi-gen runs this before the stage: start from the previous stage's root filesystem (stage2, the Lite
# image), as every pi-gen stage after the first does.

if [ ! -d "${ROOTFS_DIR}" ]; then
	copy_previous
fi
