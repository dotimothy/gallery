import { View3D } from './view3d.js?v=14';
import { shapePositions } from './shapes.js';

// Share WebGL setup, the bounded texture queue and gallery callbacks with desktop.
// Rotate the photo locations independently of the cards so images stay upright.
export class MobileView3D extends View3D {
    createFrames() {
        this.gridDepth = 2.5;
        const count = this.images.length;
        const geometry = new THREE.PlaneGeometry();
        this.orbit = new THREE.Quaternion();
        this.velocity = new THREE.Vector2();
        this.turn = new THREE.Quaternion();
        this.euler = new THREE.Euler();
        this.focus = this.layout === 'LINE' ? 1 : 0;
        this.zoom = 1;
        this.images.forEach((image, index) => {
            const material = new THREE.MeshBasicMaterial({
                color: 0x262626, transparent: true, depthWrite: false
            });
            const mesh = new THREE.Mesh(geometry, material);
            mesh.userData = { index, anchor: new THREE.Vector3(), aspect: 1.4 };
            this.pivot.add(mesh);
            this.frames.push(mesh);
            this.textureQueue.push({ mesh, image });
        });
        this.applyArrangement();
        this.resize();
        this.loadQueuedTextures();
    }

    fitTexture(mesh, texture) {
        mesh.userData.aspect = texture.image.width / texture.image.height;
        mesh.material.color.set(0xffffff);
        this.requestRender();
    }

    createParticles() {
        super.createParticles();
        this.particleGroup.children.forEach(points => {
            points.material.opacity *= 0.3;
            points.renderOrder = -1;
            points.geometry.setDrawRange(0, Math.ceil(points.geometry.attributes.position.count / 4));
        });
    }

    applyArrangement() {
        const count = this.frames.length;
        const shape = this.useShape && shapePositions(this.shapeEmoji, count, 1);
        this.orbit.identity();
        this.velocity.set(0, 0);
        this.zoom = 1;
        this.frames.forEach(({ userData }, i) => {
            // Equal-area spiral with the first photograph facing the camera.
            const z = 1 - 2 * i / count;
            const r = Math.sqrt(1 - z * z);
            const angle = i * Math.PI * (3 - Math.sqrt(5));
            userData.anchor.set(...(shape ? shape[i] : [r * Math.cos(angle), r * Math.sin(angle), z]));
        });
        this.updateShapeButton();
        this.requestRender();
    }

    resize() {
        if (!this.renderer) return;
        const width = this.container.clientWidth || innerWidth;
        const height = this.container.clientHeight || innerHeight;
        this.renderer.setSize(width, height);
        this.camera.aspect = width / height;
        this.camera.position.z = this.gridDepth;
        this.camera.updateProjectionMatrix();
        this.requestRender();
    }

    centerOrbit(index) {
        this.currentIndex = index;
        this.velocity.set(0, 0);
        if (!this.useShape) {
            this.orbit.setFromUnitVectors(this.frames[index].userData.anchor, new THREE.Vector3(0, 0, 1));
        }
    }

    positionCards() {
        const aspect = this.camera.aspect;
        const width = Math.min(aspect, 1);
        const density = Math.min(1, Math.sqrt(25 / this.frames.length));
        const sparse = this.frames.length <= 5;
        const size = density * (this.useShape ? 0.32 : 0.64) / (1 + this.sphereSpacing * 0.035);
        const focus = this.focus;
        const mix = THREE.MathUtils.lerp;
        for (const mesh of this.frames) {
            const info = mesh.userData;
            const pos = mesh.position.copy(info.anchor).applyQuaternion(this.orbit);
            const depth = pos.z;
            const selected = info.index === this.currentIndex;
            mesh.visible = (focus < 1 && (this.useShape || sparse || depth > 0.05)) || (selected && focus > 0);
            if (!mesh.visible) continue;

            const span = this.useShape ? width : 0.76;
            pos.x = mix(pos.x * width * 0.84 * this.zoom, 0, focus);
            pos.y = mix(pos.y * span * this.zoom, 0, focus);
            pos.z = mix(depth, 0, focus);
            const cardWidth = size * width * this.zoom * Math.min(1, info.aspect);
            const previewWidth = Math.min(2.65 * aspect, 2.05 * info.aspect);
            const w = mix(cardWidth, previewWidth, focus);
            mesh.scale.set(w, w / info.aspect, 1);
            const opacity = this.useShape ? 1 : THREE.MathUtils.smoothstep(depth, 0.05, 0.85);
            mesh.material.opacity = mix(sparse ? Math.max(0.4, opacity) : opacity, selected ? 1 : 0, focus);
        }
    }

    enterLineView(index) {
        this.layout = 'LINE';
        this.currentIndex = index;
        this.velocity.set(0, 0);
        this.setFocus(1);
    }

    exitLineView() {
        if (this.layout !== 'LINE') return;
        this.layout = 'SPHERE';
        this.setFocus(0);
    }

    setFocus(focus) {
        this.updateShapeButton();
        gsap.to(this, {
            focus, duration: this.reducedMotion ? 0 : 0.35, ease: 'power2.out',
            overwrite: 'auto', onUpdate: () => this.requestRender()
        });
    }

    rotate(dx, dy) {
        this.euler.set(dy, dx, 0, 'YXZ');
        this.orbit.premultiply(this.turn.setFromEuler(this.euler)).normalize();
    }

    bindEvents() {
        const canvas = this.renderer.domElement;
        canvas.style.touchAction = 'none';
        const pointers = new Map();
        const distance = () => {
            const [a, b] = pointers.values();
            return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        };
        let start, moved, pinch;
        canvas.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            canvas.setPointerCapture(event.pointerId);
            pointers.set(event.pointerId, event);
            this.isDragging = true;
            this.velocity.set(0, 0);
            start = event;
            moved = pointers.size > 1;
            if (pointers.size === 2) pinch = this.zoom / Math.max(1, distance());
        });
        canvas.addEventListener('pointermove', event => {
            const previous = pointers.get(event.pointerId);
            if (!previous) return;
            pointers.set(event.pointerId, event);
            if (!moved && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 7) return;
            moved = true;
            if (this.layout === 'LINE') return; // Viewer handles swipes.
            this.requestRender();
            if (pointers.size >= 2) {
                this.zoom = THREE.MathUtils.clamp(distance() * pinch, 0.7, 2);
                return;
            }
            const scale = (1 + this.sensitivity * 0.3) / Math.min(canvas.clientWidth, canvas.clientHeight);
            const dx = (event.clientX - previous.clientX) * scale;
            const dy = (event.clientY - previous.clientY) * scale;
            this.rotate(dx, dy);
            this.velocity.set(dx, dy).multiplyScalar(1000 / Math.max(8, event.timeStamp - previous.timeStamp)).clampLength(0, 4);
        });
        const release = event => {
            const previous = pointers.get(event.pointerId);
            if (!previous) return;
            pointers.delete(event.pointerId);
            this.isDragging = pointers.size > 0;
            if (event.type !== 'pointerup' || event.timeStamp - previous.timeStamp > 80 || this.reducedMotion) {
                this.velocity.set(0, 0);
            }
            if (event.type === 'pointerup' && !moved) this.pick(event);
            this.requestRender();
        };
        canvas.addEventListener('pointerup', release);
        canvas.addEventListener('lostpointercapture', release);
    }

    pick(event) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(
            2 * (event.clientX - rect.left) / rect.width - 1,
            1 - 2 * (event.clientY - rect.top) / rect.height
        ), this.camera);
        const hit = ray.intersectObjects(this.frames).find(({ object }) =>
            object.visible && object.material.opacity > 0.15);
        if (!hit) return;
        if (this.layout === 'LINE') this.onMagnify?.();
        else this.selectIndex(hit.object.userData.index);
    }

    updateSettings(key, value) {
        super.updateSettings(key, value);
        this.requestRender();
    }

    animate() {
        this.animationId = null;
        if (this.isPaused) return;
        const dt = Math.min(this.clock.getDelta(), 0.05);
        if (!this.isDragging && this.velocity.lengthSq() > 0.0001) {
            this.rotate(this.velocity.x * dt, this.velocity.y * dt);
            this.velocity.multiplyScalar(Math.exp(-5 * dt));
            this.requestRender();
        }
        this.positionCards();
        this.particleGroup.visible = this.focus < 1 && this.stage.dataset.theme !== 'golden-hour';
        this.renderFrame();
        if (this.isDebug) {
            this.updateFPS();
            this.requestRender();
        }
    }
}
