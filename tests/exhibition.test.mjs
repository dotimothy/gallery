import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

async function loadModule(name) {
    const source = await readFile(new URL('../js/' + name + '.js', import.meta.url));
    return import('data:text/javascript;base64,' + source.toString('base64'));
}

const {caption, exhibitDetails, cameraSettings, captureDate, coordinates} = await loadModule('photoMetadata');
const {distanceOnRing, galleryPath, photoSize} = await loadModule('exhibition');
const {ViewStateManager} = await loadModule('ViewStateManager');

test('walking wraps on the shortest path in either direction', () => {
    assert.equal(distanceOnRing(0, 79, 80), 1);
    assert.equal(distanceOnRing(11, 0, 12), -1);
    assert.equal(distanceOnRing(1, 160.75, 80), 0.25);
    assert.equal(distanceOnRing(0, 0, 0), 0);
    for (const count of [1, 2, 3, 12, 25, 55, 80, 500]) {
        const {radius, angle} = galleryPath(count, 16 / 9, 2);
        assert.ok(radius > 0 && Number.isFinite(radius));
        assert.ok(angle > 0 && angle <= Math.PI / 4);
        for (const offset of [0, 0.26, 0.51, 0.85]) {
            const visible = Array.from({length: count}, (_, i) => distanceOnRing(i, offset, count))
                .filter(d => Math.abs(d) < 1.85);
            assert.ok(visible.length <= 4, 'each visible exhibit has a plinth');
        }
    }
});

test('the whole photograph fits with its aspect ratio intact', () => {
    for (const aspect of [0.15, 0.66, 1, 1.5, 2, 5]) {
        const [w, h] = photoSize(aspect, 5.5, 3.15);
        assert.ok(w <= 5.5 && h <= 3.15 + Number.EPSILON * 2);
        assert.ok(Math.abs(w / h - aspect) < 1e-9);
    }
});

test('personal captions take precedence over camera labels and original filenames survive', () => {
    const meta = {'Image DateTime': '2025:02:16 13:00:00', 'Image Model': 'Canon EOS REBEL T5'};
    assert.deepEqual(caption('_MG_0174', meta), ['February 16, 2025', 'Canon EOS REBEL T5']);
    assert.deepEqual(caption('test', {...meta, title: 'Blue Hour', subtitle: 'Yosemite'}), ['Blue Hour', 'Yosemite']);
    assert.deepEqual(caption('DSC_4321'), ['DSC_4321', '']);
    assert.deepEqual(caption('0', {'Image Width': 4350, 'Image Height': 3350}), ['0', '4350 × 3350']);
});

test('the camera row survives a custom subtitle and clears on a numbered sample', () => {
    const photo = exhibitDetails('_MG_0174', {
        title: 'Alpine Light', subtitle: 'Yosemite Valley',
        'Image Model': 'Canon EOS REBEL T5', 'EXIF FocalLength': '40',
        'EXIF FNumber': '8', 'EXIF ExposureTime': '1/250', 'EXIF ISOSpeedRatings': '100'
    });
    assert.equal(photo.subtitle, 'Yosemite Valley');
    assert.deepEqual(photo.settings, {
        Camera: 'Canon EOS REBEL T5', 'Focal Length': '40 mm', Aperture: 'f/8',
        Exposure: '1/250 s', ISO: 'ISO 100'
    });
    const sample = exhibitDetails('0', {'Image Width': 4350, 'Image Height': 3350});
    assert.equal(sample.subtitle, '4350 × 3350');
    assert.equal(Object.values(sample.settings).some(Boolean), false);
});

test('fractional shutter times and partial EXIF records keep their recorded values', () => {
    assert.equal(cameraSettings({'EXIF ExposureTime': '2/5'}).Exposure, '0.4 s');
    assert.equal(cameraSettings({'EXIF ExposureTime': '27962/44739201'}).Exposure, '1/1600 s');
    assert.equal(cameraSettings({'EXIF ExposureTime': '0/0'}).Exposure, '');
    assert.equal(cameraSettings({'EXIF ISOSpeedRatings': 'N/A', 'EXIF PhotographicSensitivity': 800}).ISO, 'ISO 800');
});

test('closing during camera travel restores explore without dropping the next selection', () => {
    const state = new ViewStateManager();
    assert.equal(state.transition('preview'), true);
    assert.equal(state.transition('detail'), true);
    assert.equal(state.transition('explore'), true);
    assert.equal(state.transition('preview'), true);
    assert.equal(state.transition('explore'), true);
    assert.equal(state.getState(), 'explore');
});

test('EXIF fractions, original capture dates, and missing fields work without caption files', () => {
    const data = {
        'Image Model': 'Galaxy S24 Ultra', 'Image DateTime': '2026:01:12 09:44:00',
        'EXIF DateTimeOriginal': '2024:09:01 20:59:07', 'EXIF ExposureTime': '123/5',
        'EXIF FocalLength': '63/10', 'EXIF FNumber': '17/10', 'EXIF ISOSpeedRatings': '1600'
    };
    assert.equal(captureDate(data), 'September 1, 2024');
    assert.deepEqual(caption('20240901_210212', data),
        ['September 1, 2024', 'Galaxy S24 Ultra · 6.3 mm · f/1.7 · 24.6 s · ISO 1600']);
    assert.deepEqual(caption('MtFujiStars', {'Image Width': 6000, 'Image Height': 4000}),
        ['Mt Fuji Stars', '6000 × 4000']);
    assert.equal(cameraSettings({'EXIF ExposureTime': '1/500'}).Exposure, '1/500 s');
    assert.equal(cameraSettings({'EXIF FNumber': '1/0'}).Aperture, '');
    assert.equal(cameraSettings({'EXIF FocalLength': '1+2'})['Focal Length'], '');
});

test('maps require valid EXIF coordinate pairs and directions', () => {
    const tags = {
        'GPS GPSLatitude': '[10, 12, 9/2]', 'GPS GPSLatitudeRef': 'S',
        'GPS GPSLongitude': '[70, 30, 0]', 'GPS GPSLongitudeRef': 'W'
    };
    assert.deepEqual(coordinates(tags), {lat: '-10.2013', lon: '-70.5000'});
    assert.equal(coordinates({...tags, 'GPS GPSLongitude': '[20, 30, 1/0]'}), null);
    assert.equal(coordinates({...tags, 'GPS GPSLatitudeRef': ''}), null);
});
