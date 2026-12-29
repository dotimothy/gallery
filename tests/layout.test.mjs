import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';

async function loadModule(name) {
    const source = await readFile(new URL('../js/' + name + '.js', import.meta.url));
    return import('data:text/javascript;base64,' + source.toString('base64'));
}

const {galleryIcon} = await loadModule('galleryIcon');
const {scenePoses, gridPoses, blendLayout} = await loadModule('layoutTransition');
globalThis.THREE = createRequire(import.meta.url)('../js/vendor/three-r128.min.js');

test('each collection resolves its own emoji without changing its photo layout', () => {
    assert.equal(galleryIcon({override: ' 👩🏽‍🚀 ', shape: '🌳', name: 'Food'}), '👩🏽‍🚀');
    assert.equal(galleryIcon({override: ' ', shape: '✈️'}), '✈️');
    assert.equal(galleryIcon({fallback: '🐋', shape: '🌳'}), '🐋');
    assert.equal(galleryIcon({shape: 'unknown', name: ' Wildlife '}), '🦉');
    assert.equal(galleryIcon({name: 'Food', path: '/planes/'}), '🍽️');
    assert.equal(galleryIcon({path: '/portfolio/landscape/index.html'}), '🏔️');
    assert.equal(galleryIcon({path: '/ASTRONOMY/'}), '🌌');
    assert.equal(galleryIcon({path: '/gallery/'}), '🪐');
});

test('the same photo starts at its previous screen position after the camera turns', () => {
    const camera = new THREE.PerspectiveCamera(46, 1.5, 0.1, 1000);
    camera.position.set(15, 0, 0);
    camera.rotation.y = Math.PI / 2;
    const mesh = new THREE.Mesh();
    mesh.position.set(5, 0, -2);
    mesh.rotation.y = Math.PI / 2;
    mesh.scale.set(4, 3, 1);
    const view = {frames: [mesh], camera};
    view.transition = {poses: scenePoses(view), weight: 1};
    camera.position.set(0, 0, 10);
    camera.rotation.y = 0;
    mesh.position.set(0, 1, 4);
    mesh.scale.set(1, 1, 1);
    blendLayout(view);
    assert.ok(mesh.position.distanceTo(new THREE.Vector3(2, 0, 0)) < 1e-9);
    assert.ok(mesh.quaternion.angleTo(new THREE.Quaternion()) < 1e-9);
    assert.deepEqual(mesh.scale.toArray(), [4, 3, 1]);
});

test('grid transitions follow scrolled thumbnail bounds at either camera depth', () => {
    const thumbs = [0, 220, 820].map(top => ({
        getBoundingClientRect: () => ({left: 100, top, width: 200, height: 80, bottom: top + 80})
    }));
    const grid = {
        getElementsByClassName: () => thumbs,
        getBoundingClientRect: () => ({top: 90, bottom: 800})
    };
    const stage = {getBoundingClientRect: () => ({width: 1200, height: 800})};
    for (const [gridDepth, fov] of [[10, 46], [2.5, 60]]) {
        const camera = new THREE.PerspectiveCamera(fov, 1.5, 0.1, 1000);
        const poses = gridPoses({frames: [0, 1, 2], stage, gridDepth, camera}, grid);
        assert.deepEqual([...poses.keys()], [1]);
        const {position, scale} = poses.get(1);
        const center = position.clone().project(camera);
        assert.ok(Math.abs((center.x + 1) * 600 - 200) < 1e-9);
        assert.ok(Math.abs((1 - center.y) * 400 - 260) < 1e-9);
        assert.ok(Math.abs(scale.x / scale.y - 2.5) < 1e-9);
    }
});

const {slidePreview, slideImages} = await loadModule('photoTransition');

test('preview slides keep the previous and next photos in view when the camera changes', () => {
    for (const direction of [-1, 1]) {
        const camera = new THREE.PerspectiveCamera(46, 1.6, 0.1, 1000);
        const outgoing = new THREE.Mesh();
        const incoming = new THREE.Mesh();
        const view = {camera, frames: [outgoing, incoming], currentIndex: 1};
        outgoing.position.z = -8;
        outgoing.scale.set(5, 3, 1);
        incoming.visible = false;
        const poses = scenePoses(view);

        // Change the viewing angle, distance and aspect ratio of the photo.
        camera.position.x = 12;
        camera.rotation.y = Math.PI / 2;
        camera.updateMatrixWorld();
        incoming.visible = true;
        incoming.position.x = 8;
        incoming.rotation.y = Math.PI / 2;
        incoming.scale.set(1.5, 2, 1);
        outgoing.visible = false;
        view.photoTransition = {poses, previous: poses.get(outgoing), direction, progress: 0.5};
        slidePreview(view);
        const a = outgoing.position.clone().project(camera);
        const b = incoming.position.clone().project(camera);
        assert.ok(outgoing.visible && a.x * direction < 0 && b.x * direction > 0);
        assert.ok(Math.abs(a.x + b.x) < 1e-9);
        assert.equal(outgoing.material.opacity, 0.75);
        assert.equal(incoming.material.opacity, 0.75);
        assert.ok(Math.abs(outgoing.scale.x / outgoing.scale.y - 5 / 3) < 1e-9);
        assert.ok(Math.abs(incoming.scale.x / incoming.scale.y - 0.75) < 1e-9);

        // Reverse the direction while both photos are visible.
        const midSlide = scenePoses(view);
        view.currentIndex = 0;
        view.photoTransition = {poses: midSlide, previous: midSlide.get(incoming), direction: -direction, progress: 0};
        outgoing.position.set(4, 0, 0);
        incoming.visible = false;
        slidePreview(view);
        assert.ok(outgoing.position.clone().project(camera).distanceTo(a) < 1e-9);
        assert.ok(incoming.position.clone().project(camera).distanceTo(b) < 1e-9);
    }
});

test('Grid changes without animation for reduced motion or the same selection', () => {
    for (const [direction, reducedMotion] of [[1, true], [-1, true], [0, false]]) {
        let removed = false;
        const old = {remove: () => { removed = true; }};
        slideImages(old, {}, direction, reducedMotion);
        assert.ok(removed);
    }
});
