import { View3D } from './view3d.js?v=14';
import { shapePositions } from './shapes.js';
import { exhibitDetails, renderCameraSettings } from './photoMetadata.js?v=2';
import { distanceOnRing, galleryPath, photoSize } from './exhibition.js';
import { createExhibit, createPlinth, setExhibitTexture } from './exhibitFrame.js?v=2';

const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
const floorY = -1.89;
const starDensity = { aurora: 0.35, night: 0.35, 'blue-hour': 0.08, 'golden-hour': 0 };

export class DesktopView3D extends View3D {
    createFrames() {
        this.camera.fov = 46;
        this.gridDepth = 10;
        this.camera.position.z = this.gridDepth;
        this.layout = 'EXPLORE';
        this.position = this.destination = 0;
        this.focus = 0;
        this.zoom = 1;
        this.hovered = null;
        this.dimming = 0;
        this.velocity = new THREE.Vector2();
        this.pointer = new THREE.Vector2();
        this.parallax = new THREE.Vector2();
        this.orbit = new THREE.Quaternion();
        this.turn = new THREE.Quaternion();
        this.euler = new THREE.Euler();
        this.eye = new THREE.Vector3();
        this.ray = new THREE.Raycaster();
        this.guide = document.getElementById('exhibit-guide');
        this.track = document.getElementById('exhibit-track');
        this.track.max = Math.max(1, this.images.length);
        this.track.disabled = this.images.length < 2;
        const plane = new THREE.PlaneGeometry();
        // Only nearby photos ever need a physical stand.
        this.plinths = Array.from({length: 4}, () => createPlinth(plane));
        this.pivot.add(...this.plinths);
        this.images.forEach((image, index) => {
            const mesh = createExhibit(plane, index, this.metadata[image] || {}, () => this.requestRender());
            this.pivot.add(mesh);
            this.frames.push(mesh);
            this.textureQueue.push({mesh, image});
        });
        this.applyArrangement();
        this.resize();
        this.updateGuide();
        // Load the previous and next work with the first one, even at the loop boundary.
        if (this.textureQueue.length > 2) this.textureQueue.splice(2, 0, this.textureQueue.pop());
        this.loadQueuedTextures();
    }

    createParticles() {
        super.createParticles();
        const sky = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)];
        this.particleGroup.children.forEach(points => {
            points.material.clippingPlanes = sky;
            points.userData.brightness = points.material.opacity * 0.48;
            points.renderOrder = -2;
            points.material.depthWrite = false;
        });
        this.updateSky();
    }

    updateSky() {
        if (!this.particleGroup) return;
        // Keep stars above the horizon in Museum and all around the camera in Orbit.
        this.renderer.localClippingEnabled = this.museum;
        const theme = this.stage.dataset.theme;
        const fraction = !this.museum && (theme === 'night' || theme === 'aurora') ? 1 : starDensity[theme];
        for (const { geometry } of this.particleGroup.children) {
            geometry.setDrawRange(0, Math.floor(geometry.attributes.position.count * fraction));
        }
    }

    fitTexture(mesh, texture) {
        setExhibitTexture(mesh, texture);
        this.requestRender();
    }

    onTextureError(mesh) {
        mesh.userData.failed = true;
        if (mesh.userData.index === this.currentIndex) this.updateGuide();
        this.requestRender();
    }

    updateGuide() {
        const name = this.images[this.currentIndex];
        if (!name) return;
        const {title, subtitle, settings} = exhibitDetails(name, this.metadata[name]);
        const number = n => String(n).padStart(2, '0');
        const ordinal = this.currentIndex + 1;
        const total = this.images.length;
        document.getElementById('exhibit-index').textContent = `Exhibit ${number(ordinal)}  /  ${number(total)}`;
        const label = document.getElementById('exhibit-title');
        label.textContent = title;
        label.style.setProperty('--title-limit', `${Math.floor(935 / Math.max(1, title.length))}px`);
        this.guide.querySelector('#open-exhibit').title = [title, subtitle].filter(Boolean).join(' — ');
        document.getElementById('exhibit-subtitle').textContent =
            this.frames[this.currentIndex].userData.failed ? 'Preview Unavailable' : subtitle;
        renderCameraSettings(document.getElementById('exhibit-settings'), settings);
        this.track.value = ordinal;
        this.track.setAttribute('aria-valuetext', `${ordinal} of ${total}, ${title}`);
        this.track.style.setProperty('--step', 100 / Math.min(24, Math.max(total - 1, 1)) + '%');
        this.guide.classList.toggle('single', total === 1);
    }

    setMuseum(museum, index) {
        this.museum = museum;
        this.updateSky();
        this.currentIndex = index;
        this.position = this.destination = index;
        this.didSelect = true;
        this.pointer.set(0, 0);
        this.hovered = null;
        this.velocity.set(0, 0);
        this.applyArrangement();
        this.updateGuide();
    }

    applyArrangement() {
        const count = this.frames.length;
        const shape = this.useShape && shapePositions(this.shapeEmoji, count, 1);
        this.orbit.identity();
        this.zoom = 1;
        this.frames.forEach(({ userData }, i) => {
            const z = 1 - 2 * i / count;
            const r = Math.sqrt(1 - z * z);
            const a = i * Math.PI * (3 - Math.sqrt(5));
            userData.anchor.set(...(shape ? shape[i] : [r * Math.cos(a), r * Math.sin(a), z]));
        });
        this.updateShapeButton();
        if (!this.museum && !this.useShape) this.centerOrbit(this.currentIndex);
        this.idleUntil = performance.now() + 12000;
        this.requestRender();
    }

    centerOrbit(index) {
        const anchor = this.frames[index]?.userData.anchor;
        if (anchor) this.orbit.setFromUnitVectors(anchor, new THREE.Vector3(0, 0, 1));
    }

    goToIndex(index, opening = false) {
        if (!this.frames[index]) return;
        this.currentIndex = index;
        this.destination = Math.round(this.position + distanceOnRing(index, this.position, this.frames.length));
        if (this.layout === 'LINE' || this.reducedMotion || !this.didSelect) this.position = this.destination;
        this.didSelect = true;
        if (!opening && !this.museum && !this.useShape && this.layout !== 'LINE') {
            this.centerOrbit(index);
        }
        const priority = entry => Math.abs(distanceOnRing(entry.mesh.userData.index, index, this.frames.length));
        this.textureQueue.sort((a, b) => priority(a) - priority(b));
        this.updateGuide();
        this.requestRender();
    }

    navigate(index) {
        const n = this.frames.length;
        if (!n) return;
        this.hovered = null;
        this.onNavigate(((index % n) + n) % n);
    }

    // Walk around the circular wall. Keep the nearest work at eye level and
    // turn the neighboring works slightly inward so they remain legible.
    placeMuseum() {
        const aspect = this.camera.aspect;
        const { angle, radius } = galleryPath(this.frames.length, aspect, this.sphereSpacing);
        const heading = this.position * angle;
        const distance = radius + this.gridDepth + Math.sin(this.position * Math.PI) ** 2 * 0.32;
        this.camera.position.set(Math.sin(heading) * distance, 0, Math.cos(heading) * distance);
        this.camera.rotation.set(0, heading, 0);
        this.plinths.forEach(stand => stand.visible = false);
        let used = 0;
        for (const mesh of this.frames) {
            const info = mesh.userData;
            const delta = distanceOnRing(info.index, this.position, this.frames.length);
            const depth = Math.abs(delta);
            mesh.visible = depth < 1.85;
            if (!mesh.visible) continue;
            const a = heading + delta * angle;
            const side = THREE.MathUtils.smoothstep(depth, 0, 1.45);
            const scale = (1 - side * 0.26) * (1 + 0.045 * info.hover);
            const [w, h] = photoSize(info.aspect, Math.min(5.5, aspect * 3.32), 3.15);
            const r = radius - side * 0.78 + info.hover * 0.22;
            mesh.position.set(Math.sin(a) * r, floorY + 0.38 + h * scale / 2, Math.cos(a) * r);
            mesh.rotation.set(0, heading - clamp(delta, -1, 1) * 0.33, 0);
            const opacity = 1 - THREE.MathUtils.smoothstep(depth, 1.1, 1.85);
            this.finishFrame(mesh, w * scale, h * scale, side, opacity);
            const stand = this.plinths[used++];
            stand.visible = this.focus < 1;
            stand.position.copy(mesh.position);
            stand.position.y = floorY;
            stand.rotation.copy(mesh.rotation);
            stand.scale.x = mesh.scale.x * 1.04;
            for (const part of stand.children) {
                const fade = opacity * (1 - this.focus);
                if (part.material.uniforms) part.material.uniforms.alpha.value = fade;
                else part.material.opacity = fade;
            }
        }
    }

    placeOrbit() {
        this.camera.position.set(0, 0, this.gridDepth);
        this.camera.rotation.set(0, 0, 0);
        this.plinths.forEach(stand => stand.visible = false);
        const count = this.frames.length;
        const span = Math.min(1, this.camera.aspect);
        const space = new THREE.Vector3(Math.min(5.45, this.camera.aspect * 2.96), 2.64, 3.25).multiplyScalar(this.zoom);
        const density = Math.min(1.06, Math.sqrt(25 / count));
        const size = (this.useShape ? 0.89 : 2.01) * density * this.zoom * span / (0.92 + this.sphereSpacing * 0.04);
        for (const mesh of this.frames) {
            const info = mesh.userData;
            const v = mesh.position.copy(info.anchor).applyQuaternion(this.orbit);
            const z = v.z;
            mesh.visible = this.useShape || count < 6 || z > -0.55 || info.index === this.currentIndex;
            if (!mesh.visible) continue;
            mesh.rotation.set(-v.y * 0.3, v.x * 0.36, 0);
            v.multiply(space);
            const [w, h] = photoSize(info.aspect, size, size * 0.8);
            const depth = this.useShape ? 0.12 : clamp(1 - z, 0, 1);
            const fade = this.useShape ? 1 : THREE.MathUtils.smoothstep(z, -0.55, 0.72);
            const scale = 1 + 0.14 * info.hover;
            this.finishFrame(mesh, w * scale, h * scale, depth, count < 6 ? Math.max(0.5, fade) : fade);
        }
    }

    finishFrame(mesh, width, height, depth, opacity) {
        const info = mesh.userData;
        const u = mesh.material.uniforms;
        const selected = info.index === this.currentIndex;
        const highlight = info.hover;
        const dim = this.dimming * (1 - highlight) * 0.24;
        const rim = (this.museum ? 0.075 : 0.022) * (1 - this.focus);
        mesh.scale.set(width + 2 * rim, height + 2 * rim, 1);
        u.size.value.set(mesh.scale.x, mesh.scale.y);
        u.rim.value = rim;
        u.hover.value = highlight;
        u.alpha.value = selected ? opacity + this.focus * (1 - opacity) : opacity * (1 - this.focus);
        u.light.value = 1 - (depth * 0.35 * (1 - highlight) + dim) * (1 - this.focus);
        u.blur.value = (1 - info.reveal) * 5 + depth * (this.museum ? 0.55 : 1.6) * (1 - this.focus) * (1 - highlight);
        info.reflection.visible = this.museum && this.focus < 0.25;
        info.reflection.position.y = (floorY - mesh.position.y) * 2 / mesh.scale.y;
    }

    enterLineView(index) {
        this.layout = 'LINE';
        this.currentIndex = index;
        this.velocity.set(0, 0);
        this.hovered = null;
        this.flyTo(1);
    }

    exitLineView() {
        if (this.layout !== 'LINE') return;
        this.layout = 'EXPLORE';
        this.position = this.destination;
        this.flyTo(0);
    }

    flyTo(focus) {
        this.updateShapeButton();
        this.renderer.domElement.style.cursor = focus ? 'zoom-in' : '';
        gsap.to(this, {
            focus, duration: this.reducedMotion ? 0 : 0.72, ease: 'power3.inOut',
            overwrite: 'auto', onUpdate: () => this.requestRender()
        });
    }

    // Move only the camera. Returning from inspection restores the same scene.
    approach() {
        const photo = this.frames[this.currentIndex];
        if (!photo || !this.focus) return;
        const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
        const fit = Math.max(photo.scale.x / (0.87 * this.camera.aspect), photo.scale.y / 0.77);
        this.eye.set(0, 0, fit / (2 * half)).applyQuaternion(photo.quaternion).add(photo.position);
        this.camera.position.lerp(this.eye, this.focus);
        this.camera.quaternion.slerp(photo.quaternion, this.focus);
    }

    rotate(dx, dy) {
        this.euler.set(dy, dx, 0, 'YXZ');
        this.orbit.premultiply(this.turn.setFromEuler(this.euler)).normalize();
    }

    pick() {
        this.ray.setFromCamera(this.pointer, this.camera);
        const hit = this.ray.intersectObjects(this.frames, false).find(({object}) =>
            object.visible && object.material.uniforms.alpha.value > 0.2);
        return hit?.object.userData.index ?? null;
    }

    bindEvents() {
        const canvas = this.renderer.domElement;
        const setPointer = e => {
            const bounds = canvas.getBoundingClientRect();
            this.pointer.set(2 * (e.clientX - bounds.left) / bounds.width - 1, 1 - 2 * (e.clientY - bounds.top) / bounds.height);
        };
        let start, last, releaseSpeed = 0;
        canvas.addEventListener('pointerdown', e => {
            if (e.button !== 0) return;
            canvas.setPointerCapture(e.pointerId);
            setPointer(e);
            start = last = e;
            releaseSpeed = 0;
            this.isDragging = false;
            this.idleUntil = 0;
            this.velocity.set(0, 0);
        });
        canvas.addEventListener('pointermove', e => {
            setPointer(e);
            if (start && this.layout !== 'LINE' && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 5) {
                this.isDragging = true;
                const dx = e.clientX - last.clientX;
                const dy = e.clientY - last.clientY;
                const dt = Math.max(8, e.timeStamp - last.timeStamp) / 1000;
                if (this.museum) {
                    const travel = -dx * this.sensitivity / (canvas.clientWidth * 0.4);
                    this.position += travel;
                    releaseSpeed = clamp(travel / dt, -6, 6);
                } else {
                    const s = this.sensitivity * 0.004;
                    this.rotate(dx * s, dy * s);
                    this.velocity.set(dx * s / dt, dy * s / dt).clampLength(0, 3);
                }
                last = e;
            }
            this.hovered = this.isDragging || this.layout === 'LINE' ? null : this.pick();
            canvas.style.cursor = this.isDragging ? 'grabbing' : this.layout === 'LINE' ? 'zoom-in' :
                this.hovered !== null ? 'pointer' : 'grab';
            this.requestRender();
        });
        const release = e => {
            if (!start) return;
            const drag = this.isDragging;
            this.isDragging = false;
            start = null;
            const coast = e.type === 'pointerup' && !this.reducedMotion && e.timeStamp - last.timeStamp < 90;
            if (!coast) this.velocity.set(0, 0);
            if (drag && this.museum) {
                this.navigate(Math.round(this.position + (coast ? releaseSpeed * 0.15 : 0)));
            } else if (!drag && e.type === 'pointerup') {
                setPointer(e);
                const hit = this.pick();
                if (hit !== null) {
                    if (this.layout === 'LINE') this.onMagnify();
                    else this.selectIndex(hit);
                }
            }
            canvas.style.cursor = '';
            this.requestRender();
        };
        canvas.addEventListener('pointerup', release);
        canvas.addEventListener('lostpointercapture', release);
        canvas.addEventListener('pointerleave', () => {
            this.hovered = null;
            this.pointer.set(0, 0);
            this.requestRender();
        });

        let lastStep = -Infinity;
        canvas.addEventListener('wheel', e => {
            if (e.ctrlKey || e.metaKey) return;
            e.preventDefault();
            const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
            if (this.layout === 'LINE') {
                if (delta < 0 && this.focus === 1) this.onMagnify();
                if (delta > 0 && this.focus === 1) document.getElementById('exitViewer').click();
            } else if (this.museum) {
                if (e.timeStamp - lastStep < 380 || Math.abs(delta) < 2) return;
                lastStep = e.timeStamp;
                this.navigate(this.currentIndex + Math.sign(delta));
            } else {
                this.zoom = clamp(this.zoom * Math.exp(-0.001 * delta), 0.58, 1.95);
                this.requestRender();
            }
        }, { passive: false });
        document.getElementById('previous-exhibit').onclick = () => this.navigate(this.currentIndex - 1);
        document.getElementById('next-exhibit').onclick = () => this.navigate(this.currentIndex + 1);
        document.getElementById('open-exhibit').onclick = () => this.selectIndex(this.currentIndex);
        this.track.oninput = () => this.navigate(this.track.valueAsNumber - 1);
    }

    animate() {
        this.animationId = null;
        if (this.isPaused) return;
        const dt = Math.min(this.clock.getDelta(), 0.055);
        let moving = false;
        const ease = (x, target, rate) => {
            if (this.reducedMotion || Math.abs(x - target) < 0.001) return target;
            moving = true;
            return target + (x - target) * Math.exp(-dt * rate);
        };
        if (!this.isDragging && this.layout !== 'LINE') {
            if (Math.abs(this.position - this.destination) > 2.2) this.position = this.destination;
            this.position = ease(this.position, this.destination, 8.5);
            if (!this.museum && !this.reducedMotion) {
                if (this.velocity.lengthSq() > 0.0001) {
                    this.rotate(this.velocity.x * dt, this.velocity.y * dt);
                    this.velocity.multiplyScalar(Math.exp(-4.8 * dt));
                    moving = true;
                } else if (!this.useShape && this.hovered === null && performance.now() < this.idleUntil) {
                    this.rotate(0.035 * dt, 0);
                    moving = true;
                }
            }
        }
        this.dimming = ease(this.dimming, this.hovered === null ? 0 : 1, 12);
        for (const mesh of this.frames) {
            const info = mesh.userData;
            info.hover = ease(info.hover, info.index === this.hovered ? 1 : 0, 13);
            if (mesh.material.map) info.reveal = ease(info.reveal, 1, 10);
        }
        if (!this.reducedMotion) {
            this.parallax.x = ease(this.parallax.x, this.pointer.x, 7);
            this.parallax.y = ease(this.parallax.y, this.pointer.y, 7);
        }
        this.stage.style.setProperty('--shift-x', `${-this.parallax.x * 7}px`);
        this.stage.style.setProperty('--shift-y', `${this.parallax.y * 4}px`);
        if (this.museum) this.placeMuseum();
        else this.placeOrbit();
        this.approach();
        this.particleGroup.visible = this.focus < 1;
        for (const points of this.particleGroup.children) {
            points.material.opacity = points.userData.brightness * (1 - this.focus);
        }
        this.particleGroup.rotation.set(this.parallax.y * 0.014, -this.parallax.x * 0.018, 0);
        this.adjustResolution(dt, moving);
        this.renderFrame();
        if (this.isDebug) this.updateFPS();
        if (moving || this.isDebug) this.requestRender();
    }

    adjustResolution(dt, moving) {
        // Lower the drawing buffer only during sustained motion on slower GPUs.
        this.slowFrames = moving && dt > 0.027 ? (this.slowFrames || 0) + 1 : 0;
        const quality = this.resolution || 1;
        if (this.slowFrames >= 6 && !this.reducedMotion) this.adaptive = true;
        if (!moving && !this.isDragging && (this.focus === 0 || this.focus === 1)) this.adaptive = false;
        const ratio = this.adaptive ? quality * 0.75 : quality;
        if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    }

    resize() {
        if (!this.renderer) return;
        const w = this.container.clientWidth || innerWidth;
        const h = this.container.clientHeight || innerHeight;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
        this.requestRender();
    }

    updateSettings(key, value) {
        if (key === 'sphereSpacing') this.sphereSpacing = value;
        else super.updateSettings(key, value);
        if (key === 'museumTheme') this.updateSky();
        this.requestRender();
    }
}
