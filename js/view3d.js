import { resolveShape } from './shapes.js';
import { blendLayout, scenePoses } from './layoutTransition.js';
import { slideDuration, slidePreview } from './photoTransition.js';

// Three.js is loaded when the sphere is requested.
let THREE;

export class View3D {
    constructor(container, stage) {
        this.container = container;
        this.stage = stage;
        this.camera = null;
        this.scene = null;
        this.renderer = null;
        this.pivot = null;
        this.frames = [];
        this.textureQueue = [];
        this.activeTextureLoads = 0;
        this.images = [];

        // Config
        this.currentIndex = 0;
        this.shapeEmoji = resolveShape(document.querySelector('meta[name="gallery-shape-emoji"]')?.content);
        this.useShape = Boolean(this.shapeEmoji);
        this.motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.isDragging = false;
        // Time & Stats
        this.clock = null;
        this.frameCount = 0;
        this.lastTime = 0;
        this.fpsElement = document.getElementById('fps-counter');

        // Settings State
        this.sphereSpacing = 10.0;
        this.particleCount = 4800;
        this.sensitivity = 1.0;

        // Rendering Control
        this.isPaused = false;
        this.animationId = null;
    }

    get reducedMotion() {
        return this.motionPreference.matches;
    }

    init(images, onSelect, onPreload, isMobile = false, isDebug = false, onMagnify = null, onThumbnailSettled = null, metadata = {}) {
        this.metadata = metadata;
        this.onMagnify = onMagnify;
        this.onThumbnailSettled = onThumbnailSettled;
        THREE = window.THREE;
        this.clock = new THREE.Clock();

        this.images = images;
        this.onSelect = onSelect;
        this.onPreload = onPreload;
        this.isMobile = isMobile;
        this.isDebug = isDebug;


        // 1. SETUP RENDERER
        if (!this.renderer) {
            try {
                this.renderer = new THREE.WebGLRenderer({
                    alpha: true,
                    antialias: !isMobile
                });
            } catch (cause) {
                const error = new Error('Could not create a WebGL renderer', { cause });
                error.name = 'WebGLUnavailableError';
                throw error;
            }
            this.renderer.outputEncoding = THREE.sRGBEncoding;
            this.renderer.toneMapping = THREE.NoToneMapping;
            this.renderer.setSize(window.innerWidth, window.innerHeight);
            // Use stored resolution setting
            this.renderer.setPixelRatio(this.resolution || Math.min(window.devicePixelRatio, 2));
            this.container.innerHTML = ''; // Clear container
            this.container.appendChild(this.renderer.domElement);
        }

        // 2. SETUP SCENE
        this.scene = new THREE.Scene();

        // 3. SETUP CAMERA
        this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);

        // 5. CREATE PIVOT & FRAMES
        this.pivot = new THREE.Group();
        this.scene.add(this.pivot);
        this.createFrames();
        this.createParticles();
        if (this.shapeEmoji && !this.shapeButton) {
            const button = document.createElement('button');
            button.type = 'button';
            button.id = 'shape-toggle';
            button.addEventListener('click', event => {
                event.stopPropagation();
                if (this.layout === 'LINE') return;
                this.useShape = !this.useShape;
                this.applyArrangement(true);
            });
            document.getElementById('gallery-dock').prepend(button);
            this.shapeButton = button;
            this.updateShapeButton();
        }

        // 6. EVENTS
        if (!this.eventsBound) {
            this.bindEvents();
            this.eventsBound = true;
        }

        // 7. START LOOP
        if (!this.isAnimating) {
            this.isAnimating = true;
            this.animate = this.animate.bind(this);
            this.animate();
        }

        if (this.isDebug) console.log(`[View3D] Initialized with ${images.length} images.`);
    }

    loadQueuedTextures() {
        while (this.activeTextureLoads < 3 && this.textureQueue.length) {
            const { mesh, image } = this.textureQueue.shift();
            if (mesh.parent !== this.pivot) continue;

            this.activeTextureLoads++;
            const finish = success => {
                if (mesh.parent === this.pivot) {
                    this.onThumbnailSettled?.(image, success);
                }
                this.activeTextureLoads--;
                this.loadQueuedTextures();
            };

            new THREE.TextureLoader().load(`./thumbs/${encodeURIComponent(image)}.jpg`, (texture) => {
                if (mesh.parent === this.pivot) {
                    texture.encoding = THREE.sRGBEncoding;
                    texture.minFilter = THREE.LinearFilter;
                    mesh.material.map = texture;
                    mesh.material.needsUpdate = true;
                    this.fitTexture(mesh, texture);
                } else {
                    texture.dispose();
                }
                finish(true);
            }, undefined, () => {
                this.onTextureError?.(mesh);
                finish(false);
            });
        }
    }

    updateShapeButton() {
        if (!this.shapeButton) return;
        this.shapeButton.textContent = this.useShape ? 'View Sphere' : `View ${this.shapeEmoji} Shape`;
        this.shapeButton.setAttribute('aria-label', this.shapeButton.textContent);
        this.shapeButton.hidden = this.museum || this.layout === 'LINE' || this.container.style.display === 'none';
    }

    createParticles() {
        this.particleGroup = new THREE.Group();
        this.scene.add(this.particleGroup);

        const createSystem = (count, size, opacity) => {
            const geometry = new THREE.BufferGeometry();
            const positions = new Float32Array(count * 3);

            for (let i = 0; i < count; i++) {
                const r = 400 + Math.random() * 800; // Distance 400-1200
                const theta = Math.random() * Math.PI * 2;
                const phi = Math.acos((Math.random() * 2) - 1);

                positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
                positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
                positions[i * 3 + 2] = r * Math.cos(phi);
            }

            geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            const material = new THREE.PointsMaterial({
                color: 0xffffff,
                size: size,
                transparent: true,
                opacity: opacity,
                sizeAttenuation: true
            });

            const points = new THREE.Points(geometry, material);
            this.particleGroup.add(points);
        };

        // 1. Dust (Small, many) - 80% of total
        createSystem(Math.floor(this.particleCount * 0.8), 1.2, 0.4);

        // 2. Stars (Larger, fewer) - 20% of total
        createSystem(Math.floor(this.particleCount * 0.2), 2.5, 0.8);
    }

    selectIndex(index) {
        if (!this.frames[index]) return;
        this.currentIndex = index;
        if (this.onPreload) this.onPreload(index);

        this.onSelect(index, true);
    }

    goToIndex(index, opening = false) {
        if (!this.frames[index]) return;
        const changed = this.currentIndex !== index;
        this.currentIndex = index;
        if (!opening && !this.museum && !this.useShape && this.layout !== 'LINE') {
            this.centerOrbit(index, changed && this.didSelect);
        }
        this.didSelect = true;
        this.requestRender();
    }

    centerOrbit(index, animate = false) {
        this.orbitTween?.kill();
        this.currentIndex = index;
        this.velocity.set(0, 0);
        const anchor = this.frames[index]?.userData.anchor;
        if (!anchor || this.useShape) return;
        const start = this.orbit.clone();
        const facing = anchor.clone().applyQuaternion(start);
        const end = new THREE.Quaternion().setFromUnitVectors(facing, new THREE.Vector3(0, 0, 1)).multiply(start);
        if (!animate || this.reducedMotion) {
            this.orbit.copy(end);
            return;
        }
        const turn = {progress: 0};
        this.orbitTween = gsap.to(turn, {
            progress: 1, duration: 0.55, ease: 'power2.inOut',
            onUpdate: () => {
                this.orbit.copy(start).slerp(end, turn.progress);
                this.requestRender();
            }
        });
    }

    updateFPS() {
        const time = this.clock.elapsedTime;

        // FPS Calculation
        this.frameCount++;
        if (time >= this.lastTime + 1.0) {
            const fps = Math.round((this.frameCount * 1.0) / (time - this.lastTime));
            if (this.fpsElement) this.fpsElement.innerText = `FPS: ${fps}`;
            this.frameCount = 0;
            this.lastTime = time;
        }
    }

    beginPhotoTransition(direction) {
        this.finishPhotoTransition();
        if (this.reducedMotion || !direction) return;

        const poses = scenePoses(this);
        const previous = poses.get(this.frames[this.currentIndex]) || poses.values().next().value;
        if (!previous || previous.position.z >= 0) return;

        // If navigation interrupts the opening flight, keep its last rendered
        // pose and use the normal, fully focused pose for the destination.
        gsap.killTweensOf(this, 'focus');
        this.focus = 1;
        const slide = this.photoTransition = {poses, previous, direction, progress: 0};
        slide.tween = gsap.to(slide, {
            progress: 1, duration: slideDuration / 1000, ease: 'sine.inOut',
            onUpdate: () => this.requestRender(),
            onComplete: () => this.finishPhotoTransition()
        });
    }

    finishPhotoTransition() {
        if (!this.photoTransition) return;
        this.photoTransition.tween.kill();
        this.photoTransition = null;
        this.requestRender();
    }

    beginTransition(poses, toGrid, grid) {
        const transition = this.transition = {poses, toGrid, grid, weight: toGrid ? 0 : 1};
        this.stage.classList.add('changing-layout');
        if (toGrid) grid.style.opacity = '0';
        transition.tween = gsap.to(transition, {
            weight: toGrid ? 1 : 0, duration: 0.68, ease: 'power2.inOut',
            onUpdate: () => {
                // Hand off only once the projected frames are within a few pixels of the grid.
                if (toGrid) grid.style.opacity = Math.max(0, (transition.weight - 0.996) / 0.004);
                this.requestRender();
            },
            onComplete: () => this.finishTransition()
        });
    }

    finishTransition() {
        if (!this.transition) return;
        const {tween, grid, toGrid} = this.transition;
        this.transition = null;
        tween.kill();
        this.stage.classList.remove('changing-layout');
        if (toGrid) {
            grid.style.removeProperty('opacity');
            this.hide();
            this.pauseRendering();
        } else this.requestRender();
    }

    renderFrame() {
        if (this.transition) blendLayout(this);
        if (this.photoTransition) slidePreview(this);
        this.renderer.render(this.scene, this.camera);
    }

    requestRender() {
        if (this.isAnimating && !this.isPaused && this.animationId === null) {
            this.animationId = requestAnimationFrame(this.animate);
        }
    }

    pauseRendering() {
        this.isPaused = true;
        if (this.animationId) {
            cancelAnimationFrame(this.animationId);
            this.animationId = null;
        }
        console.log('[View3D] Rendering paused');
    }

    resumeRendering() {
        if (!this.isPaused) return;
        this.isPaused = false;
        if (!this.clock) return;
        this.clock.getDelta();
        this.animate();
        console.log('[View3D] Rendering resumed');
    }

    updateSettings(key, value) {
        if (this.isDebug) console.log(`[View3D] Update ${key}: ${value}`);

        if (key === 'resolution') {
            this.resolution = value;
            if (this.renderer) this.renderer.setPixelRatio(value);
        }

        if (key === 'sphereSpacing') {
            this.sphereSpacing = value;
            if (this.pivot) {
                // Re-create frames to adjust radius
                // We need to clear old frames first
                this.frames.forEach(f => {
                    this.pivot.remove(f);
                    if (f.geometry) f.geometry.dispose();
                    if (f.material) {
                        if (f.material.map) f.material.map.dispose();
                        f.material.dispose();
                    }
                });
                this.frames = [];
                this.textureQueue = [];
                this.createFrames();
                if (this.layout === 'LINE') this.enterLineView(this.currentIndex);
            }
        }

        if (key === 'particleCount') {
            this.particleCount = value;
            if (this.scene) {
                if (this.particleGroup) {
                    this.scene.remove(this.particleGroup);
                    this.particleGroup.traverse(c => {
                        if (c.geometry) c.geometry.dispose();
                        if (c.material) c.material.dispose();
                    });
                    this.particleGroup = null;
                }
                this.createParticles();
            }
        }

        if (key === 'sensitivity') {
            this.sensitivity = value;
        }
    }

    show() {
        this.container.style.display = 'block';
        this.updateShapeButton();
        this.resize();
        this.resumeRendering();
    }
    hide() {
        this.container.style.display = 'none';
        this.updateShapeButton();
    }
}
