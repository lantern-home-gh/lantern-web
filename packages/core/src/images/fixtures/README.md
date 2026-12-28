# Photo fixtures

Small pictures for the photo pipeline's tests (PHO-2: "HEIC, JPEG, PNG, and WebP fixtures are processed correctly"), read by `photo.int.test.ts` and `sniff.test.ts`. Each one is the same 64×48 picture: the top-left quarter red, the top-right green, and the bottom half blue, so the colours at three corners show whether it came out upright. They were made for these tests, not taken from anyone's photos, and the GPS positions in them are landmarks.

|File|What it holds|Expected|
|---|---|---|
|`heic-rotated.heic`|HEVC, stored 48×64 (coded 64×64 and cropped) with a HEIF rotation of 270° anticlockwise; its EXIF also says orientation 6, DateTimeOriginal `2031:12:24 09:15:00` with no offset, and a GPS position (the Eiffel Tower)|64×48 upright, turned once, not twice; taken at 09:15 on the household's clock (`2031-12-24T09:15:00Z` in Europe/London); no metadata in its renditions|
|`jpeg-orientation-6.jpg`|Stored 48×64, EXIF orientation 6, DateTimeOriginal `2031:07:14 16:20:05` with OffsetTimeOriginal `+02:00`, and a GPS position (Big Ben)|64×48 upright; taken `2031-07-14T14:20:05Z`; no metadata in its renditions|
|`png-plain.png`|64×48, no metadata|64×48; no date|
|`webp-plain.webp`|64×48, no metadata|64×48; no date|
|`heic-truncated.heic`|The first 499 of `heic-rotated.heic`'s 833 bytes|Refused as `corrupt`|

## How they were made

The upright picture, and the same turned 90° anticlockwise, were drawn with sharp 0.35.5 (`sharp(pixels, { raw })`, then `.rotate(-90)` for the stored versions), and saved as PNG, WebP (quality 90), and JPEG (quality 92). On Debian 13 (trixie), with `libheif-examples` and `libheif-plugin-x265` (libheif 1.23.4, the version libheif-js 1.23.5 decodes with) and `libimage-exiftool-perl` (ExifTool 13.25):

```sh
cp stored-rot.jpg jpeg-orientation-6.jpg
exiftool -overwrite_original -Orientation#=6 -DateTimeOriginal="2031:07:14 16:20:05" -OffsetTimeOriginal="+02:00" \
  -GPSLatitude=51.5007 -GPSLatitudeRef=N -GPSLongitude=0.1246 -GPSLongitudeRef=W jpeg-orientation-6.jpg
cp stored-rot.jpg heic-src.jpg
exiftool -overwrite_original -Orientation#=6 -DateTimeOriginal="2031:12:24 09:15:00" \
  -GPSLatitude=48.8584 -GPSLatitudeRef=N -GPSLongitude=2.2945 -GPSLongitudeRef=E heic-src.jpg
heif-enc -q 60 -o heic-rotated.heic heic-src.jpg
head -c 499 heic-rotated.heic > heic-truncated.heic
```

`heif-enc` turns the JPEG's EXIF orientation into a HEIF rotation (`heif-info` lists `angle (ccw): 270`), but leaves the EXIF orientation in place, as phones' files often do. A reader that applied both would turn the picture twice, which the test catches.
