import os
import io
import base64
import numpy as np
import cv2 as cv
import json
from tqdm import tqdm
import exifread
import shutil
from datetime import datetime
from PIL import Image, ImageOps
from PIL.ExifTags import TAGS
import time
from multiprocessing import Pool, cpu_count
import argparse

fullDir = './fulls'
thumbDir = './thumbs'
metadataDir = './metadata'
metadataJSON = './metadata/metadata.json'

imgNames = []
sourceFiles = {}

def _convert_to_degrees(value):
    d = float(value.values[0].numerator) / value.values[0].denominator
    m = float(value.values[1].numerator) / value.values[1].denominator
    s = float(value.values[2].numerator) / value.values[2].denominator
    return d + (m / 60.0) + (s / 3600.0)

def get_gps_coordinates(tags):
    lat = tags.get('GPS GPSLatitude')
    lat_ref = tags.get('GPS GPSLatitudeRef')
    lon = tags.get('GPS GPSLongitude')
    lon_ref = tags.get('GPS GPSLongitudeRef')

    if lat and lat_ref and lon and lon_ref:
        latitude = _convert_to_degrees(lat)
        if str(lat_ref) == 'S':
            latitude *= -1

        longitude = _convert_to_degrees(lon)
        if str(lon_ref) == 'W':
            longitude *= -1
        return latitude, longitude
    return None

def process_thumbnail(args):
    name, quality, size, fullPath = args
    thumbPath = f'./{thumbDir}/{name}.jpg'

    if os.path.exists(thumbPath) and os.path.getmtime(thumbPath) >= os.path.getmtime(fullPath):
        return

    try:
        from PIL import ImageOps
        with Image.open(fullPath) as img_pil:
            img_pil = ImageOps.exif_transpose(img_pil)  # Apply EXIF rotation
            if img_pil.mode != 'RGB':
                img_pil = img_pil.convert('RGB')
            img_pil.thumbnail(size, Image.LANCZOS)  # Preserves aspect ratio
            img_pil.save(thumbPath, 'JPEG', quality=int(max(1, min(quality, 100))), optimize=True, progressive=True)
    except Exception as e:
        print(f"Warning: Could not process {fullPath}: {e}")

def getThumbs(quality=85, check=False, size=(1200, 900)):
    # Prepare arguments for multiprocessing
    tasks = []
    for name in imgNames:
        thumbPath = f'./{thumbDir}/{name}.jpg'
        if not check or not os.path.exists(thumbPath):
            tasks.append((name, quality, size, os.path.join(fullDir, sourceFiles[name])))
    
    if not tasks:
        return

    # Use multiprocessing
    with Pool(cpu_count()) as pool:
        list(tqdm(pool.imap_unordered(process_thumbnail, tasks), total=len(tasks), desc="Making Thumbnails"))

def getFileSize(filePath):
    return os.stat(filePath).st_size

def process_metadata(args):
    name, fullPath = args
    metadata = {}
    
    try:
        with open(fullPath, 'rb') as full_file:
            tags = exifread.process_file(full_file)
        
        for tag in tags.keys():
            if tag not in ('JPEGThumbnail', 'TIFFThumbnail'):
                metadata[tag] = str(tags[tag])

        # Get width and height from PIL.Image
        try:
            with Image.open(fullPath) as img_pil:
                metadata['Image Width'] = img_pil.width
                metadata['Image Height'] = img_pil.height
        except Exception as e:
            # print(f"Warning: Could not get dimensions for {name}.jpg: {e}")
            metadata['Image Width'] = metadata.get('Image Width', 'N/A')
            metadata['Image Height'] = metadata.get('Image Height', 'N/A')

        # GPS
        if tags.get('GPS GPSLatitude') and tags.get('GPS GPSLongitude'):
            metadata['GPS GPSLatitude'] = str(tags['GPS GPSLatitude'])
            metadata['GPS GPSLatitudeRef'] = str(tags['GPS GPSLatitudeRef'])
            metadata['GPS GPSLongitude'] = str(tags['GPS GPSLongitude'])
            metadata['GPS GPSLongitudeRef'] = str(tags['GPS GPSLongitudeRef'])

        metadata['File Size'] = getFileSize(fullPath)

        # Generate LQIP from thumbnail (thumbnails are generated before metadata)
        thumbPath = f'{thumbDir}/{name}.jpg'
        try:
            with Image.open(thumbPath) as thumb_img:
                lqip = thumb_img.copy()
                lqip.thumbnail((20, 20), Image.LANCZOS)
                buf = io.BytesIO()
                lqip.save(buf, format='JPEG', quality=20, optimize=True)
                metadata['lqip'] = 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()
        except Exception:
            pass  # LQIP is optional — graceful degradation

        return (name, metadata)

    except Exception as e:
        return (name, {"Error": str(e)})

def getMetadatas(check=False):
    all_metadata = {}
    if check and os.path.exists(metadataJSON):
        try:
            with open(metadataJSON, 'r') as f:
                all_metadata = json.load(f)
        except json.JSONDecodeError:
            print(f"Warning: Could not decode existing {metadataJSON}. Starting fresh.")
            all_metadata = {}

    tasks = []
    for name in imgNames:
        # If check is True, only process missing ones
        if not check or name not in all_metadata or "Error" in all_metadata.get(name, {}):
            tasks.append((name, os.path.join(fullDir, sourceFiles[name])))

    if tasks:
        with Pool(cpu_count()) as pool:
            results = list(tqdm(pool.imap_unordered(process_metadata, tasks), total=len(tasks), desc="Extracting Metadata"))
        
        for name, meta in results:
            all_metadata[name] = meta
    
    if os.path.isfile('captions.json'):
        with open('captions.json', encoding='utf-8') as f:
            captions = json.load(f)
        for name in imgNames:
            for key in ('title', 'subtitle'):
                value = captions.get(name, {}).get(key)
                if isinstance(value, str) and value.strip():
                    all_metadata[name][key] = value.strip()

    for name in imgNames:
        if sourceFiles[name] != name + '.jpg':
            all_metadata[name]['sourceFile'] = sourceFiles[name]
    all_metadata['image_order'] = imgNames

    with open(metadataJSON, 'w') as metadataFile:
        json.dump(all_metadata, metadataFile, indent=4)

def createSampleImages(N=25, size=(4000, 3000), quality=85):
    q = int(max(1, min(quality, 100)))
    if not os.path.exists(fullDir): os.mkdir(fullDir)

    for i in tqdm(range(N), desc="Creating Sample Images"):
        sample = np.zeros(size[::-1], np.uint8)
        cv.putText(sample, str(i), (size[0]//2, size[1]//2), cv.FONT_HERSHEY_SIMPLEX, 10, 255, 20, cv.LINE_AA)
        sample = cv.copyMakeBorder(sample, 100, 100, 100, 100, cv.BORDER_CONSTANT, None, value=255)
        sample = cv.copyMakeBorder(sample, 75, 75, 75, 75, cv.BORDER_CONSTANT, None, value=0)
        cv.imwrite(f'{fullDir}/{i}.jpg', sample, [cv.IMWRITE_JPEG_QUALITY, q, cv.IMWRITE_JPEG_PROGRESSIVE, 1])


def package_site(destination):
    # Package only the current collection and its thumbnails.
    os.makedirs(destination, exist_ok=True)
    for filename in ('index.html', 'immersive.html', 'license.html', 'LICENSE'):
        shutil.copy2(filename, destination)
    for directory in ('css', 'js'):
        shutil.copytree(directory, os.path.join(destination, directory))
    os.makedirs(os.path.join(destination, metadataDir), exist_ok=True)
    shutil.copy2(metadataJSON, os.path.join(destination, metadataJSON))
    for directory in (fullDir, thumbDir):
        target = os.path.join(destination, directory)
        os.makedirs(target, exist_ok=True)
        for name in imgNames:
            filename = sourceFiles[name] if directory == fullDir else name + '.jpg'
            shutil.copy2(os.path.join(directory, filename), target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Prepare site images and metadata.')
    parser.add_argument('-n', '--number', type=int, default=25, help='Number of sample images.')
    parser.add_argument('-q', '--quality', type=int, default=85, help='Quality (1-100).')
    parser.add_argument('--dist', metavar='DIRECTORY', help='Package the site in an empty directory.')
    args = parser.parse_args()

    # Setup Stats
    stats = {}
    start_time = time.time()

    # Ensure directories exist
    for d in [fullDir, thumbDir, metadataDir]:
        if not os.path.exists(d): os.mkdir(d)

    if not os.listdir(fullDir):
        createSampleImages(N=args.number, quality=args.quality)

    print('Processing existing images...')

    # Keep camera filenames untouched. Only generated thumbnails use a uniform extension.
    image_files_for_sorting = []
    for file in os.listdir(fullDir):
        name_without_ext, ext = os.path.splitext(file)
        if ext.lower() not in ('.jpg', '.jpeg'):
            continue
        if name_without_ext in sourceFiles:
            raise ValueError(f'Duplicate photograph name: {name_without_ext}')
        sourceFiles[name_without_ext] = file
        full_path = os.path.join(fullDir, file)
        exif_date_time = None
        try:
            with open(full_path, 'rb') as f:
                tags = exifread.process_file(f, stop_tag='DateTimeOriginal')
                if 'EXIF DateTimeOriginal' in tags:
                    try:
                        exif_date_time = datetime.strptime(str(tags['EXIF DateTimeOriginal']), "%Y:%m:%d %H:%M:%S")
                    except ValueError: pass
        except: pass
        
        sort_key = exif_date_time.timestamp() if exif_date_time else os.path.getmtime(full_path)
        image_files_for_sorting.append((name_without_ext, sort_key))

    image_files_for_sorting.sort(key=lambda x: x[1])
    imgNames = [name for name, _ in image_files_for_sorting]
    
    # 2. THUMBNAILS
    t0 = time.time()
    print('Generating thumbnails...')
    getThumbs(quality=args.quality, check=False)
    stats['thumbs_time'] = time.time() - t0

    # 3. METADATA
    t1 = time.time()
    print('Extracting metadata...')
    getMetadatas()
    if args.dist:
        package_site(args.dist)
    stats['metadata_time'] = time.time() - t1

    stats['total_time'] = time.time() - start_time

    print('\n=== Processing Complete ===')
    print(f"Total Time:    {stats['total_time']:.2f}s")
    print(f"Thumbs Time:   {stats['thumbs_time']:.2f}s")
    print(f"Metadata Time: {stats['metadata_time']:.2f}s")

