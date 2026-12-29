import { cameraSettings, renderCameraSettings, renderPhotoInfo } from './photoMetadata.js?v=2';

import { addAurora } from './aurora.js?v=2';
import { setGalleryIcon } from './galleryIcon.js';
import { gridPoses, scenePoses } from './layoutTransition.js';
import { DesktopView3D } from './desktopView3d.js?v=6';
import { MobileView3D } from './mobileView3d.js?v=6';
import { View2D } from './view2d.js?v=5';
import { SettingsManager } from './settings.js?v=3';
import { ViewStateManager } from './ViewStateManager.js?v=2';
import { TouchManager } from './TouchManager.js';

class App {
    constructor() {
        setGalleryIcon();
        const params = new URLSearchParams(window.location.search);
        this.mode = params.get('mode') === '2d' || params.has('gallery') ? '2D' : '3D';
        this.currentIndex = 0;
        this.images = [];
        this.metadata = {};
        this.isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1);

        // Debug Flag
        this.isDebug = params.has('debug');
        document.getElementById('fps-counter').hidden = !this.isDebug;

        // Touch State
        this.touchStartX = 0;
        this.touchEndX = 0;
        this.swipeThresh = 75;

        // Slideshow State
        this.isSlideshowActive = false;
        this.slideshowInterval = 3000;
        this.slideshowTimer = null;
        this.slideshowActivityTimer = null;
        this.viewerCloseTimer = null; // Prevent reliability issues

        // Elements
        this.ui = {
            title: document.getElementById('title'),
            stage: document.getElementById('gallery-stage'),
            layoutButtons: document.querySelectorAll('#layout-switch button'),
            sphereHint: document.getElementById('sphere-hint'),
            footer: document.getElementById('gallery-footer'),
            grid: document.getElementById('gallery-2d'),
            controlsContainer: document.getElementById('controls-container'), // New
            controlsToggle: document.getElementById('controls-toggle'), // New

            // Viewer Controls
            viewerControlsContainer: document.getElementById('viewer-controls-container'),
            viewerControlsToggle: document.getElementById('viewer-controls-toggle'),

            viewerSlideshow: document.getElementById('viewer-slideshow'), // Added
            metadataViewer: document.getElementById('metadataViewer'),
            toggleMetadata: document.getElementById('toggleMetadata'),
            globalFullscreen: document.getElementById('global-fullscreen'),
            imageViewer: document.getElementById('imageViewer'),
            exitViewer: document.getElementById('exitViewer'),
            fullscreenToggle: document.getElementById('fullscreenToggle'),
            fullImageContainer: document.getElementById('full-image-container'),
            leftArrow: document.getElementById('leftArrow'),
            rightArrow: document.getElementById('rightArrow'),
            lightPollutionOverlay: document.getElementById('lightPollutionMapOverlay'),
            lightPollutionClose: document.getElementById('lightPollutionMapCloseButton'),
            lightPollutionIframe: document.getElementById('lightPollutionMapIframe'),
            loadingScreen: document.getElementById('loading-screen'),
            loadingIndicator: document.getElementById('gallery-loading'),
            loadingProgress: document.getElementById('gallery-progress'),
            galleryDock: document.getElementById('gallery-dock'),
            immersiveFrame: document.getElementById('immersive-frame'), // Added
            refresh: document.getElementById('refresh'),
            imageCounter: document.getElementById('image-counter'),
            viewerExifStrip: document.getElementById('viewer-exif-strip'),
            viewerHint: document.getElementById('viewer-hint'),
        };

        // Initialize Views
        const CanvasView = this.isMobile || matchMedia('(pointer: coarse), (max-width: 600px)').matches
            ? MobileView3D : DesktopView3D;
        this.view3d = new CanvasView(document.getElementById('gallery-3d'), this.ui.stage);
        this.desktop = CanvasView === DesktopView3D;
        if (this.desktop) {
            document.body.classList.add('desktop-gallery');
            document.querySelector('[data-scene="orbit"]').hidden = false;
            document.querySelector('[data-scene="museum"] span').textContent = 'Museum';
            this.view3d.onNavigate = index => this.selectImage(index);
            document.querySelector('#set-sensitivity').previousElementSibling.textContent = 'Drag Sensitivity';
            this.view3d.museum = params.get('mode') === 'museum' || (params.get('mode') !== 'orbit' && !this.view3d.shapeEmoji);
        }
        this.view2d = new View2D(this.ui.grid);
        // (Init called in loadData)

        // Settings System
        this.settings = new SettingsManager((key, value) => this.applySetting(key, value), this.isMobile);
        // Apply initial settings
        this.applyAllSettings();

        // State Management System
        this.viewState = new ViewStateManager();
        this.setupStateHooks();

        this.bindEvents();
        this.loadData();
    }

    log(msg, ...args) {
        if (this.isDebug) {
            console.log(`[App] ${msg}`, ...args);
        }
    }

    hideFooter() {
        if (this.ui.footer) {
            this.ui.footer.classList.add('hidden');
        }
    }

    showFooter() {
        if (this.ui.footer) {
            this.ui.footer.classList.remove('hidden');
        }
    }

    setupStateHooks() {
        // EXPLORE/DETAIL -> PREVIEW: Single image fit-to-screen (viewer)
        this.viewState.registerHook('preview', 'onEnter', (fromState) => {
            this.log(`Entering PREVIEW state from ${fromState}`);
            this.ui.stage.classList.add('inspecting');
            this.hideFooter();

            // Standard Preview Initialization
            this.ui.imageViewer.hidden = false;
            this.ui.imageViewer.classList.add('visible');

            this.ui.sphereHint.hidden = true;
            this.ui.controlsContainer.inert = true;
            if (this.mode === '2D') this.ui.grid.inert = true;

            this.ui.viewerHint.textContent = this.view3d instanceof MobileView3D
                ? 'Swipe for Next or Previous Photo'
                : '← → Navigate · Esc Close · I Info';
            this.ui.viewerHint.hidden = false;
            clearTimeout(this.viewerHintTimer);
            this.viewerHintTimer = setTimeout(() => { this.ui.viewerHint.hidden = true; }, 4000);

            // Move keyboard focus into the dialog
            setTimeout(() => {
                if (!this.ui.imageViewer.hidden) this.ui.imageViewer.focus();
            }, 50);

            // 3D Rendering Management:
            // In 3D mode, PREVIEW is interactive Line View, so we MUST keep it rendering.
            // In 2D mode, the viewer is a solid overlay, so we should pause to save resources.
            if (this.mode === '3D') {
                this.view3d.resumeRendering();
            } else {
                this.view3d.pauseRendering();
            }

            // Logic specifically for returning from DETAIL (Magnifier)
            if (fromState === 'detail') {
                this.ui.fullImageContainer.style.display = 'none';

                // Restore 3D visibility components
                if (this.mode === '3D') {
                    document.getElementById('gallery-3d').style.display = 'block';
                    this.ui.imageViewer.classList.add('transparent');
                }

                // Update zoom button
                const zoomBtn = document.getElementById('zoomBtn');
                if (zoomBtn) {
                    const iconZoom = zoomBtn.querySelector('.icon-zoom');
                    const iconBack = zoomBtn.querySelector('.icon-back');
                    if (iconZoom) iconZoom.classList.remove('hidden');
                    if (iconBack) iconBack.classList.add('hidden');
                    zoomBtn.title = 'Zoom / Magnify';
                }

                // Restore arrows AND thumbnails if not in slideshow
                if (!this.isSlideshowActive) {
                    this.ui.leftArrow.hidden = false;
                    this.ui.rightArrow.hidden = false;

                    const thumbs = document.getElementById('thumbnail-selector');
                    if (thumbs) thumbs.classList.remove('hidden');
                }
            }
        });

        // PREVIEW -> DETAIL: Enter magnifier
        this.viewState.registerHook('detail', 'onEnter', (fromState) => {
            this.log('Entering DETAIL state');
            this.hideFooter();
            this.ui.imageViewer.classList.remove('transparent');
            this.ui.fullImageContainer.style.display = 'flex';

            // Completely hide 3D canvas and pause rendering to prevent event leakage/resource usage
            if (this.mode === '3D') {
                document.getElementById('gallery-3d').style.display = 'none';
                this.view3d.pauseRendering();
            }

            // Update zoom button
            const zoomBtn = document.getElementById('zoomBtn');
            if (zoomBtn) {
                const iconZoom = zoomBtn.querySelector('.icon-zoom');
                const iconBack = zoomBtn.querySelector('.icon-back');
                if (iconZoom) iconZoom.classList.add('hidden');
                if (iconBack) iconBack.classList.remove('hidden');
                zoomBtn.title = 'Return to Preview';
            }

            // Hide arrows in magnifier
            this.ui.leftArrow.hidden = true;
            this.ui.rightArrow.hidden = true;

            // Hide Thumbnails in Magnifier Mode
            const thumbs = document.getElementById('thumbnail-selector');
            if (thumbs) thumbs.classList.add('hidden');
        });

        // PREVIEW -> EXPLORE: Close viewer
        this.viewState.registerHook('explore', 'onEnter', (fromState) => {
            this.log('Entering EXPLORE state');
            this.ui.stage.classList.remove('inspecting');
            this.showFooter();
            this.ui.imageViewer.classList.remove('visible');
            this.ui.imageViewer.classList.remove('transparent');

            // Resume 3D rendering
            if (this.mode === '3D') {
                document.getElementById('gallery-3d').style.display = 'block';
                this.view3d.resumeRendering();
                this.view3d.exitLineView();
            }

            // Explicitly Hide arrows for Grid/Sphere
            this.ui.leftArrow.hidden = true;
            this.ui.rightArrow.hidden = true;

            // Hide Thumbs
            const thumbs = document.getElementById('thumbnail-selector');
            if (thumbs) thumbs.classList.add('hidden');
        });
    }

    handleURLParams() {
        const urlParams = new URLSearchParams(window.location.search);
        this.useDataSaver = urlParams.has('datasaver');

        // Initial Selection (Deep link)
        let initialIndex = 0;
        const targetImg = urlParams.get('img');
        if (targetImg) {
            const idx = this.images.indexOf(targetImg.replace(/\.jpe?g$/i, ''));
            if (idx !== -1) initialIndex = idx;
        }
        this.selectImage(initialIndex);

        // Slideshow Params
        if (urlParams.has('interval')) {
            const interval = parseInt(urlParams.get('interval'));
            if (!isNaN(interval) && interval > 0) {
                this.settings.set('slideshowInterval', interval / 1000);
            }
        }
        if (urlParams.has('slideshow')) {
            this.startSlideshow();
        }

        // Fullscreen (Chrome/Kiosk support)
        // Store flag to trigger on first interaction (opening viewer)
        if (urlParams.has('fullscreen')) {
            this.autoFullscreen = true;
        }
    }

    async loadData() {
        const controller = new AbortController();
        const metadataTimeout = setTimeout(() => controller.abort(), 8000);
        try {
            const response = await fetch('./metadata/metadata.json', { signal: controller.signal });
            if (!response.ok) throw new Error(`Metadata request failed (${response.status})`);
            this.metadata = await response.json();
            this.images = this.metadata.image_order || Object.keys(this.metadata);
        } catch (error) {
            this.log('Metadata unavailable, using the static image list.', error);
            this.useStaticFallback();
        } finally {
            clearTimeout(metadataTimeout);
        }

        // Each view loads thumbnails as it renders. Browsing can start while they arrive.
        this.trackThumbnailLoading();
        this.view2d.init(this.images, (index) => this.selectImage(index, true), this.metadata, this.isDebug, this.thumbnailSettled);
        if (this.mode === '3D' && !await this.initializeSphere()) this.mode = '2D';
        this.switchMode(this.mode);
        this.handleURLParams();
        this.ui.galleryDock.prepend(this.ui.loadingIndicator);
        this.ui.loadingScreen.classList.add('hidden');
    }

    trackThumbnailLoading() {
        const urls = new Set(this.images.map(name => new URL(`./thumbs/${encodeURIComponent(name)}.jpg`, document.baseURI).href));
        const total = urls.size;
        const completed = new Set();
        const failed = new Set();
        const { loadingIndicator, loadingProgress } = this.ui;
        const percent = document.getElementById('gallery-percent');
        const count = document.getElementById('gallery-count');
        const data = document.getElementById('gallery-data');
        const speed = document.getElementById('gallery-speed');
        const formatBytes = bytes => bytes >= 1e6
            ? `${(bytes / 1e6).toFixed(2)} MB`
            : `${(bytes / 1e3).toFixed(1)} KB`;

        // Measure the existing image requests without fetching thumbnails twice.
        // Cache hits have zero transferSize. Sample recent transfers so a pause
        // in lazy loading doesn't dilute the rate when scrolling resumes.
        let bytes = 0;
        const samples = [{ time: performance.now(), bytes }];
        let timer;
        const updateRate = () => {
            const now = performance.now();
            const elapsed = now - samples[0].time;
            const delta = bytes - samples[0].bytes;
            speed.textContent = `${formatBytes(delta * 1000 / Math.max(elapsed, 1))}/s`;
            if (completed.size === total) return;
            samples.push({ time: now, bytes });
            while (samples.length > 1 && now - samples[0].time >= 1500) samples.shift();
            if (delta) timer = setTimeout(updateRate, 250);
            else timer = null;
        };

        const observer = typeof PerformanceObserver === 'function' && new PerformanceObserver(list => {
            for (const entry of list.getEntries()) {
                if (!urls.has(entry.name) || !entry.transferSize) continue;
                if (!timer) {
                    samples[0] = { time: entry.startTime, bytes };
                    timer = setTimeout(updateRate, 250);
                }
                bytes += entry.transferSize;
            }
            data.textContent = formatBytes(bytes);
        });
        if (observer) observer.observe({ entryTypes: ['resource'] });

        const update = () => {
            const done = completed.size;
            const progress = total ? 100 * done / total : 100;
            loadingProgress.style.setProperty('--progress', `${progress}%`);
            loadingProgress.setAttribute('aria-valuenow', Math.floor(progress));
            percent.textContent = `${Math.floor(progress)}%`;
            count.textContent = `${done} / ${total} Images`;
            if (failed.size) count.textContent += ` (${failed.size} Failed)`;
        };

        this.thumbnailSettled = (name, success) => {
            if (completed.has(name)) return;
            completed.add(name);
            if (!success) failed.add(name);
            update();
            if (completed.size === total) {
                setTimeout(() => {
                    if (observer) observer.disconnect();
                    clearTimeout(timer);
                    loadingIndicator.classList.add('finished');
                    setTimeout(() => { loadingIndicator.hidden = true; }, 250);
                }, 750);
            }
        };
        update();
        if (!total) {
            if (observer) observer.disconnect();
            loadingIndicator.hidden = true;
        }
    }

    async initializeSphere() {
        if (this.sphereReady) return true;

        const buttons = [...this.ui.layoutButtons].filter(button => button.dataset.layout === '3D');
        buttons.forEach(button => button.disabled = true);
        try {
            await Promise.all([
                this.loadSphereScript('./js/vendor/three-r128.min.js', 'THREE'),
                this.loadSphereScript('./js/vendor/gsap-3.12.2.min.js', 'gsap')
            ]);
            this.view3d.init(
                this.images,
                (index, openViewer) => this.selectImage(index, openViewer),
                (index) => this.preloadHighRes(index),
                this.isMobile,
                this.isDebug,
                () => { if (!this.isSlideshowActive) this.toggleMagnifier(); },
                this.thumbnailSettled,
                this.metadata
            );
            this.sphereReady = true;
            buttons.forEach(button => button.removeAttribute('title'));
            return true;
        } catch (error) {
            this.log('3D view unavailable, showing the grid.', error);
            buttons.forEach(button => button.title = 'Retry 3D');
            this.ui.sphereHint.hidden = false;
            this.ui.sphereHint.textContent = error.name === 'WebGLUnavailableError'
                ? 'WebGL Unavailable · Opening Grid'
                : '3D Unavailable · Opening Grid';
            clearTimeout(this.sphereHintTimer);
            this.sphereHintTimer = setTimeout(() => { this.ui.sphereHint.hidden = true; }, 5000);
            return false;
        } finally {
            buttons.forEach(button => button.disabled = false);
        }
    }

    loadSphereScript(url, globalName) {
        if (window[globalName]) return Promise.resolve();

        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            const finish = () => {
                clearTimeout(timeout);
                script.onload = null;
                script.onerror = null;
                script.remove();
                if (window[globalName]) resolve();
                else reject(new Error(`Could not load ${globalName}`));
            };
            const timeout = setTimeout(finish, 4000);
            script.onload = finish;
            script.onerror = finish;
            script.src = url;
            document.head.append(script);
        });
    }

    applySetting(key, value) {
        // Update view logic
        if (key === 'museumTheme') {
            const theme = document.getElementById('set-theme');
            theme.value = value;
            if (!theme.value) theme.value = this.settings.defaults.museumTheme;
            this.ui.stage.dataset.theme = theme.value;
            if (theme.value === 'aurora') addAurora(this.ui.stage);
            this.view3d.updateSettings(key, theme.value);
            this.updateThemeControls();
        }
        if (key === 'resolution' || key === 'sphereSpacing' || key === 'particleCount' || key === 'sensitivity') {
            this.view3d.updateSettings(key, value);
        }
        if (key === 'gridColumns') {
            this.view2d.updateSettings(key, value);
        }
        if (key === 'slideshowInterval') {
            this.slideshowInterval = value * 1000; // Store as ms
            // Restart if running
            if (this.isSlideshowActive) {
                this.stopSlideshow();
                this.startSlideshow();
            }
        }

        // Update display values in settings modal
        const displayMap = {
            'resolution': { id: 'disp-resolution', suffix: 'x' },
            'sphereSpacing': { id: 'disp-sphere', suffix: '' },
            'particleCount': { id: 'disp-particles', suffix: '' },
            'slideshowInterval': { id: 'disp-interval', suffix: 's' },
            'sensitivity': { id: 'disp-sensitivity', suffix: 'x' }
        };

        if (displayMap[key]) {
            const display = document.getElementById(displayMap[key].id);
            if (display) {
                display.innerText = value + displayMap[key].suffix;
            }
        }
    }

    applyAllSettings() {
        // Sync all settings from manager to views
        const keys = ['museumTheme', 'resolution', 'sphereSpacing', 'particleCount', 'gridColumns', 'slideshowInterval', 'sensitivity'];
        keys.forEach(k => this.applySetting(k, this.settings.get(k)));
    }

    useStaticFallback() {
        this.metadata = {};
        // Fallback list based on known files
        this.images = [
            "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
            "10", "11", "12", "13", "14", "15", "16", "17", "18", "19",
            "20", "21", "22", "23", "24"
        ];
    }



    bindEvents() {
        if (this.ui.globalFullscreen) {
            this.ui.globalFullscreen.addEventListener('click', () => this.toggleNativeFullscreen());
        }

        if (this.ui.refresh) {
            this.ui.refresh.onclick = () => location.reload();
        }

        if (this.ui.controlsToggle && this.ui.controlsContainer) {
            this.ui.controlsToggle.onclick = () => {
                const isExpanded = this.ui.controlsContainer.classList.toggle('expanded');
                this.ui.controlsToggle.setAttribute('aria-expanded', String(isExpanded));
                const iconMenu = this.ui.controlsToggle.querySelector('.icon-menu');
                const iconClose = this.ui.controlsToggle.querySelector('.icon-close');
                if (iconMenu && iconClose) {
                    iconMenu.classList.toggle('hidden');
                    iconClose.classList.toggle('hidden');
                }
            };
        }

        // Viewer Controls Toggle
        if (this.ui.viewerControlsToggle && this.ui.viewerControlsContainer) {
            this.ui.viewerControlsToggle.onclick = () => {
                const isExpanded = this.ui.viewerControlsContainer.classList.toggle('expanded');
                this.ui.viewerControlsToggle.setAttribute('aria-expanded', String(isExpanded));
                const iconMenu = this.ui.viewerControlsToggle.querySelector('.icon-menu');
                const iconClose = this.ui.viewerControlsToggle.querySelector('.icon-close');
                if (iconMenu && iconClose) {
                    iconMenu.classList.toggle('hidden');
                    iconClose.classList.toggle('hidden');
                }
            };
        }

        // Monitor Fullscreen State Changes (Esc key, F11, etc.)
        document.addEventListener('fullscreenchange', () => this.onFullscreenChange());
        document.addEventListener('webkitfullscreenchange', () => this.onFullscreenChange());
        document.addEventListener('mozfullscreenchange', () => this.onFullscreenChange());
        document.addEventListener('msfullscreenchange', () => this.onFullscreenChange());

        // Slideshow Toggle
        if (this.ui.btnSlideshow) {
            this.ui.btnSlideshow.onclick = () => this.toggleSlideshow();
        }
        if (this.ui.viewerSlideshow) {
            this.ui.viewerSlideshow.onclick = (e) => {
                e.stopPropagation();
                this.toggleSlideshow();
            };
        }

        this.ui.layoutButtons.forEach(button => {
            button.onclick = async () => {
                if (!this.images.length || button.getAttribute('aria-pressed') === 'true') return;
                const layout = button.dataset.layout;
                if (layout === '3D' && !await this.initializeSphere()) return;
                if (this.viewState.getState() !== 'explore') return;
                this.changeLayout(layout, button.dataset.scene === 'museum');
            };
        });
        window.addEventListener('resize', () => {
            this.view3d.finishTransition();
            if (this.mode === '3D') this.view3d.resize();
        });

        // Navigation
        this.ui.leftArrow.onclick = () => this.prev();
        this.ui.rightArrow.onclick = () => this.next();


        // Keyboard
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !settingsModal.classList.contains('hidden')) {
                closeSettings.click();
                return;
            }
            if (e.target.matches('input, select, textarea') || e.altKey || e.metaKey || e.ctrlKey) return;
            if (!settingsModal.classList.contains('hidden') || licenseOverlay.classList.contains('visible')) return;
            if (this.ui.lightPollutionOverlay.classList.contains('visible')) {
                if (e.key === 'Escape') this.hideLightPollutionMap();
                return;
            }
            if (this.desktop && this.mode === '3D' && this.viewState.getState() === 'explore') {
                if (e.key === 'Enter' && !e.target.closest('button,a')) this.view3d.selectIndex(this.currentIndex);
                if (this.view3d.museum) {
                    if (['w', 'W', 'd', 'D', 'ArrowUp'].includes(e.key)) this.next();
                    if (['s', 'S', 'a', 'A', 'ArrowDown'].includes(e.key)) this.prev();
                }
                if (e.key === 'Escape') return;
            }
            if (e.key === 'ArrowLeft') this.prev();
            if (e.key === 'ArrowRight') this.next();
            if (e.key === 'Escape') {
                // If in 3D and Magnifier is active (viewer not transparent), exit Magnifier first
                if (this.mode === '3D' && !this.ui.imageViewer.classList.contains('transparent')) {
                    this.toggleMagnifier();
                } else {
                    this.closeFullscreen();
                }
            }
            if (e.key === 'i' || e.key === 'I') this.toggleMetadata();
            if (e.key === 't' || e.key === 'T') {
                const thumbs = document.getElementById('thumbnail-selector');
                if (thumbs) thumbs.classList.toggle('hidden');
            }
        });

        // Touch Swipe
        document.addEventListener('touchstart', (e) => {
            if (this.isSlideshowActive) this.resetSlideshowActivityTimer();
            this.touchStartX = e.changedTouches[0].screenX;
        }, { passive: false });

        document.addEventListener('touchend', (e) => {
            if (this.isSlideshowActive) this.resetSlideshowActivityTimer();
            this.touchEndX = e.changedTouches[0].screenX;
            this.handleSwipe();
        });

        // Activity Monitor for Slideshow
        document.addEventListener('mousemove', () => {
            if (this.isSlideshowActive) this.resetSlideshowActivityTimer();
        });
        document.addEventListener('click', () => {
            if (this.isSlideshowActive) this.resetSlideshowActivityTimer();
        });

        // Metadata Toggles
        this.ui.toggleMetadata.onclick = () => this.toggleMetadata();

        // Viewer Controls
        this.ui.exitViewer.onclick = () => this.closeFullscreen();
        if (this.ui.fullscreenToggle) {
            this.ui.fullscreenToggle.addEventListener('click', () => this.toggleNativeFullscreen());
        }
        const zoomBtn = document.getElementById('zoomBtn');
        if (zoomBtn) {
            zoomBtn.onclick = (e) => {
                e.stopPropagation(); // Prevent propagation
                this.log("Zoom Btn Clicked");
                this.toggleMagnifier();
            };
        } else {
            console.error("Zoom Btn not found in DOM");
        }

        // Light Pollution Map
        this.ui.lightPollutionClose.onclick = () => this.hideLightPollutionMap();

        // License Overlay Logic
        const openLicenseBtn = document.getElementById('openLicense');
        const closeLicenseBtn = document.getElementById('closeLicense');
        const licenseOverlay = document.getElementById('licenseOverlay');

        if (openLicenseBtn && licenseOverlay) {
            openLicenseBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.showLicense();
            };

            if (closeLicenseBtn) closeLicenseBtn.onclick = () => this.hideLicense();

            // Close on click outside
            licenseOverlay.onclick = (e) => {
                if (e.target === licenseOverlay) this.hideLicense();
            };
        }

        // --- Settings UI Events ---
        const settingsModal = document.getElementById('settingsModal');
        const openSettings = document.getElementById('toggleSettings');
        const closeSettings = document.getElementById('closeSettings');
        const resetSettings = document.getElementById('resetSettings');

        if (openSettings) {
            openSettings.onclick = () => {
                settingsModal.classList.remove('hidden');
                setTimeout(() => settingsModal.classList.add('visible'), 10);

                // Toggle Groups based on Mode
                const group3d = document.getElementById('group-3d');
                const group2d = document.getElementById('group-2d');
                if (group3d) group3d.style.display = (this.mode === '3D') ? 'block' : 'none';
                if (group2d) group2d.style.display = (this.mode === '2D') ? 'block' : 'none';

                // Sync sliders to current values
                document.getElementById('set-resolution').value = this.settings.get('resolution');
                document.getElementById('set-sphere').value = this.settings.get('sphereSpacing');
                document.getElementById('set-particles').value = this.settings.get('particleCount');
                document.getElementById('set-grid').value = this.settings.get('gridColumns');
                document.getElementById('set-interval').value = this.settings.get('slideshowInterval');
            };
        }

        if (closeSettings) {
            closeSettings.onclick = () => {
                settingsModal.classList.remove('visible');
                setTimeout(() => settingsModal.classList.add('hidden'), 300);
            };
        }

        // Inputs
        const bindInput = (id, key, isFloat = false) => {
            const el = document.getElementById(id);
            if (el) {
                el.oninput = (e) => {
                    const val = isFloat ? parseFloat(e.target.value) : parseInt(e.target.value);
                    this.settings.set(key, val);
                };
            }
        };

        bindInput('set-resolution', 'resolution', true);
        bindInput('set-sphere', 'sphereSpacing', true);
        bindInput('set-particles', 'particleCount', false);
        document.getElementById('set-theme').onchange = ({ target }) => {
            this.settings.set('museumTheme', target.value);
        };
        document.getElementById('set-grid').onchange = ({ target }) => {
            this.settings.set('gridColumns', target.value === 'auto' ? 'auto' : Number(target.value));
        };
        bindInput('set-interval', 'slideshowInterval', true);
        bindInput('set-sensitivity', 'sensitivity', true);

        if (resetSettings) {
            resetSettings.onclick = () => {
                this.settings.reset();
                // Update slider UI
                document.getElementById('set-resolution').value = this.settings.get('resolution');
                document.getElementById('set-sphere').value = this.settings.get('sphereSpacing');
                document.getElementById('set-particles').value = this.settings.get('particleCount');
                document.getElementById('set-grid').value = this.settings.get('gridColumns');
                document.getElementById('set-interval').value = this.settings.get('slideshowInterval');
            };
        }
        // Listen for messages from Independent Viewers (Immersive & License)
        window.addEventListener('message', (e) => {
            if (e.source !== this.ui.immersiveFrame.contentWindow &&
                e.source !== document.getElementById('licenseIframe').contentWindow) return;
            if (e.data?.action === 'close') {
                // Close requests from the immersive iframe should fully exit
                // to gallery, not drop back to the PREVIEW line view.
                this.closeFullscreen(true);
            } else if (e.data?.action === 'closeLicense') {
                this.hideLicense();
            } else if (e.data?.action === 'next') {
                this.next(true); // Determine next index -> update iframe
            } else if (e.data?.action === 'prev') {
                this.prev();
            } else if (e.data?.action === 'startSlideshow') {
                if (!this.isSlideshowActive) this.startSlideshow();
            } else if (e.data?.action === 'stopSlideshow') {
                if (this.isSlideshowActive) this.stopSlideshow();
            }
        });

        // Global Escape for any open overlays when focus is on parent
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                const licenseOverlay = document.getElementById('licenseOverlay');
                if (licenseOverlay && licenseOverlay.classList.contains('visible')) {
                    this.hideLicense();
                }
            }
        });
    }

    handleSwipe() {
        // 1. ONLY navigate if the viewer is open. 
        // If hidden, we are probably rotating the 3D sphere or browsing the 2D grid.
        if (this.ui.imageViewer.hidden) return;

        // 2. Block navigation ONLY if specifically zoomed in (panning)
        if (this.viewState.getState() === 'detail') return;
        if (this.ui.fullImageContainer.isZoomed && this.ui.fullImageContainer.isZoomed()) return;

        if (Math.abs(this.touchStartX - this.touchEndX) > this.swipeThresh) {
            if (this.touchEndX < this.touchStartX) this.next();
            if (this.touchEndX > this.touchStartX) this.prev();
        }
    }

    updateThemeControls() {
        const museum = this.desktop && this.mode === '3D' && this.view3d.museum;
        const theme = document.getElementById('set-theme');
        theme.previousElementSibling.textContent = museum ? 'Museum Theme' : 'Sky Theme';
        document.getElementById('set-particles').closest('label').hidden = theme.value === 'golden-hour';
    }

    changeLayout(layout, museum) {
        const view = this.view3d;
        const {grid, stage} = this.ui;
        const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
        const toGrid = layout === '2D';
        const fromGrid = this.mode === '2D';
        const poses = animate && !toGrid
            ? (fromGrid && !view.transition ? gridPoses(view, grid) : scenePoses(view))
            : null;
        view.finishTransition();
        if (animate) {
            // Crossfade only the sky gradient. Keep the aurora and the controls live.
            const sky = document.createElement('div');
            sky.className = 'previous-sky';
            sky.style.background = getComputedStyle(stage, '::before').background;
            stage.append(sky);
            sky.animate([{opacity: 1}, {opacity: 0}], 550).onfinish = () => sky.remove();
        }
        if (!toGrid) {
            if (this.desktop) view.setMuseum(museum, this.currentIndex);
            else view.centerOrbit(this.currentIndex);
            if (animate) view.beginTransition(poses, false, grid);
        }
        this.switchMode(layout, toGrid && animate);
        if (toGrid) {
            this.view2d.goToIndex(this.currentIndex, 'instant');
            if (animate) view.beginTransition(gridPoses(view, grid), true, grid);
        }
    }

    switchMode(newMode, keepCanvas = false) {
        // ALWAYS close fullscreen/viewer when switching modes.
        this.closeFullscreen();

        this.mode = newMode;
        const museum = this.desktop && newMode === '3D' && this.view3d.museum;
        document.body.classList.toggle('museum', museum);
        document.body.classList.toggle('orbit', newMode === '3D' && !museum);
        document.body.classList.toggle('grid', newMode === '2D');
        document.getElementById('set-sphere').previousElementSibling.textContent = museum ? 'Exhibit Spacing' : 'Sphere Scale';
        this.updateThemeControls();
        this.ui.layoutButtons.forEach(button => {
            const match = button.dataset.layout === newMode && (!this.desktop || newMode === '2D' ||
                button.dataset.scene === (museum ? 'museum' : 'orbit'));
            button.setAttribute('aria-pressed', String(match));
        });
        document.getElementById('exhibit-guide').hidden = !museum || !this.images.length;
        document.getElementById('museum-hint').hidden = !museum;
        if (newMode === '3D') {
            this.ui.sphereHint.hidden = museum;
            if (!museum) {
                this.ui.sphereHint.textContent = this.desktop
                    ? 'Drag to Rotate · Scroll to Zoom · Click to View' : 'Swipe to Rotate · Tap a Photo';
                clearTimeout(this.sphereHintTimer);
                this.sphereHintTimer = setTimeout(() => { this.ui.sphereHint.hidden = true; }, 5000);
            }
        } else if (this.sphereReady) this.ui.sphereHint.hidden = true;

        if (newMode === '2D') this.ui.grid.append(this.ui.footer);
        else this.ui.galleryDock.insertBefore(this.ui.footer, this.ui.sphereHint);

        if (newMode === '3D') {
            this.view2d.hide();
            this.view3d.show();

            this.ui.leftArrow.hidden = true;
            this.ui.rightArrow.hidden = true;
        } else {
            if (!keepCanvas) {
                this.view3d.hide();
                this.view3d.pauseRendering();
            }
            this.view2d.show();

            this.ui.leftArrow.hidden = true;
            this.ui.rightArrow.hidden = true;
        }
    }

    selectImage(index, openViewer = false, direction = 0) {
        this.view3d.finishTransition();
        // If we are already in detail mode, stay there and update the content
        const isDetail = this.viewState.getState() === 'detail';

        this.log(`selectImage Idx:${index} Open:${openViewer} Detail:${isDetail}`);
        if (index < 0 || index >= this.images.length) return;

        // Infer direction if not explicitly given and we are close
        if (direction === 0 && this.currentIndex !== index) {
            direction = index > this.currentIndex ? 1 : -1;
            // Wrap-around logic? If jumping from last to first (future feature), handle here.
        }

        if (this.mode === '2D' && openViewer && this.viewState.getState() === 'explore') {
            this.gridOpener = index;
        }
        this.currentIndex = index;

        // Sync Views
        if (this.mode === '3D') this.view3d.goToIndex(index, openViewer);
        else this.view2d.goToIndex(index);

        // Update image counter
        if (this.ui.imageCounter) {
            this.ui.imageCounter.textContent = `${index + 1} / ${this.images.length}`;
        }

        // Use the same EXIF formatting for the exhibit, preview, and magnifier.
        const data = this.metadata[this.images[index]] || {};
        renderCameraSettings(this.ui.viewerExifStrip, cameraSettings(data));

        // Check visibility
        const isViewerVisible = !this.ui.imageViewer.hidden;
        this.log(`selectImage: ViewerVisible? ${isViewerVisible} ReqOpen? ${openViewer}`);

        // If requested (by 2D click OR 3D active click), open fullscreen viewer
        // Note: Legacy viewer is a 2D overlay, so it works on top of canvas nicely.
        if (openViewer || isViewerVisible) {
            this.log("Calling openFullscreenViewer...");
            this.openFullscreenViewer(index, direction);
        }

        // Preload neighbors
        if (openViewer || isViewerVisible) this.preloadImages(index);
    }

    preloadImages(index) {
        const toPreload = [index + 1, index - 1];
        toPreload.forEach(i => {
            if (i >= 0 && i < this.images.length) {
                this.preloadHighRes(i);
            }
        });
    }

    photoURL(index) {
        const name = this.images[index];
        if (this.useDataSaver) return `./thumbs/${encodeURIComponent(name)}.jpg`;
        const filename = this.metadata[name]?.sourceFile || `${name}.jpg`;
        return `./fulls/${encodeURIComponent(filename)}`;
    }

    preloadHighRes(index) {
        if (!this.images[index] || this.useDataSaver) return;
        const image = new Image();
        image.fetchPriority = index === this.currentIndex ? 'high' : 'low';
        image.src = this.photoURL(index);
    }

    next(openViewer = false) {
        let nextIndex = this.currentIndex + 1;
        if (nextIndex >= this.images.length) nextIndex = 0; // Loop to start
        this.selectImage(nextIndex, openViewer, 1);
    }

    prev() {
        let prevIndex = this.currentIndex - 1;
        if (prevIndex < 0) prevIndex = this.images.length - 1; // Loop to end
        this.selectImage(prevIndex, false, -1);
    }

    // --- Slideshow Logic ---
    toggleSlideshow() {
        if (this.isSlideshowActive) {
            this.stopSlideshow();
        } else {
            this.startSlideshow();
        }
    }

    startSlideshow() {
        if (this.isSlideshowActive) return;
        this.isSlideshowActive = true;
        this.log(`Starting slideshow. Interval: ${this.slideshowInterval}ms`);


        if (this.ui.viewerSlideshow) {
            const iconPlay = this.ui.viewerSlideshow.querySelector('.icon-play');
            const iconPause = this.ui.viewerSlideshow.querySelector('.icon-pause');
            if (iconPlay) iconPlay.classList.add('hidden');
            if (iconPause) iconPause.classList.remove('hidden');
            this.ui.viewerSlideshow.title = "Stop Slideshow";
        }

        // Feature: Slideshow "goes into image viewer"
        // Ensure viewer is open AND update state (hide arrows, zoom 3D)
        this.selectImage(this.currentIndex, true);

        // Hide Thumbs for Slideshow
        const thumbs = document.getElementById('thumbnail-selector');
        if (thumbs) thumbs.classList.add('hidden');

        // Start Activity Timer to hide controls
        this.resetSlideshowActivityTimer();

        // IMMEDIATE FADE: Override the default 3s timer for the initial start
        if (this.slideshowActivityTimer) clearTimeout(this.slideshowActivityTimer);
        this.slideshowActivityTimer = setTimeout(() => {
            if (this.isSlideshowActive) this.toggleControlsVisibility(false);
        }, 500);

        this.slideshowTimer = setInterval(() => {
            // Keep viewer open if slideshow is running
            this.next(true);
        }, this.slideshowInterval);
    }

    stopSlideshow() {
        if (!this.isSlideshowActive) return;
        this.isSlideshowActive = false;
        this.log("Stopping slideshow.");

        if (this.slideshowTimer) {
            clearInterval(this.slideshowTimer);
            this.slideshowTimer = null;
        }

        if (this.slideshowActivityTimer) {
            clearTimeout(this.slideshowActivityTimer);
            this.slideshowActivityTimer = null;
        }

        // Ensure controls are visible when stopping
        this.toggleControlsVisibility(true);

        if (this.ui.viewerSlideshow) {
            const iconPlay = this.ui.viewerSlideshow.querySelector('.icon-play');
            const iconPause = this.ui.viewerSlideshow.querySelector('.icon-pause');
            if (iconPlay) iconPlay.classList.remove('hidden');
            if (iconPause) iconPause.classList.add('hidden');
            this.ui.viewerSlideshow.title = "Start Slideshow";
        }

        // Restore UI state (Arrows, standard zoom)
        this.selectImage(this.currentIndex, true);

        // Restore Thumbs
        const thumbs = document.getElementById('thumbnail-selector');
        if (thumbs) thumbs.classList.remove('hidden');
    }

    resetSlideshowActivityTimer() {
        this.toggleControlsVisibility(true);
        if (this.slideshowActivityTimer) clearTimeout(this.slideshowActivityTimer);

        this.slideshowActivityTimer = setTimeout(() => {
            if (this.isSlideshowActive) {
                this.toggleControlsVisibility(false);
            }
        }, 3000);
    }

    toggleControlsVisibility(show) {
        const controls = [
            this.ui.viewerControlsContainer,
            this.ui.leftArrow,
            this.ui.rightArrow,
            // Add top controls too if they are visible? Usually viewer covers them.
        ];

        controls.forEach(el => {
            if (!el) return;
            if (show) el.classList.remove('fade-out');
            else el.classList.add('fade-out');
        });

        // Also hide/show cursor?
        this.ui.imageViewer.style.cursor = show ? 'auto' : 'none';
    }

    // --- Metadata Logic ---
    updateMetadata(index) {
        const name = this.images[index];
        if (name) renderPhotoInfo(this.ui.metadataViewer, name, this.metadata[name] || {},
            url => this.showLightPollutionMap(url));
    }

    toggleMetadata() {
        if (this.ui.imageViewer.hidden) return;
        const isVisible = this.ui.metadataViewer.classList.toggle('visible');
        this.ui.metadataViewer.classList.toggle('hidden', !isVisible);
        this.ui.toggleMetadata.setAttribute('aria-expanded', String(isVisible));
    }

    activateImmersiveViewer(index) {
        const iframe = this.ui.immersiveFrame;
        if (!iframe) return;

        // Ensure Metadata Panel is hidden
        if (this.ui.metadataViewer.classList.contains('visible')) this.toggleMetadata();

        // Show Iframe Container
        iframe.classList.remove('hidden');
        iframe.style.display = 'block';

        // Hide Viewer Controls (User Request 1/2)
        // Hide Viewer Controls (User Request 1/2) - FORCE HIDE
        if (this.ui.viewerControlsContainer) {
            this.ui.viewerControlsContainer.style.display = 'none';
        }
        // Also hide Global Controls Container
        if (this.ui.controlsContainer) {
            this.ui.controlsContainer.style.display = 'none';
        }
        this.hideFooter();

        // Construct URL

        let nextIdx = index + 1;
        if (nextIdx >= this.images.length) nextIdx = 0;
        let prevIdx = index - 1;
        if (prevIdx < 0) prevIdx = this.images.length - 1;

        const mainPath = this.photoURL(index);
        const nextPath = this.photoURL(nextIdx);
        const prevPath = this.photoURL(prevIdx);

        let url = `immersive.html?img=${encodeURIComponent(mainPath)}`;
        url += `&next=${encodeURIComponent(nextPath)}`;
        url += `&prev=${encodeURIComponent(prevPath)}`;

        if (this.isSlideshowActive) {
            url += `&slideshow=1`;
            url += `&interval=${this.slideshowInterval}`;
        }

        // Update if different (prevents reloading if just showing/hiding, but we usually want to update state)
        if (iframe.contentWindow && iframe.src.indexOf(url) === -1) {
            iframe.src = url;
            iframe.contentWindow.focus();
        } else {
            iframe.contentWindow.focus();
        }
    }

    async openFullscreenViewer(index, direction = 0) {
        if (this.viewerCloseTimer) {
            clearTimeout(this.viewerCloseTimer);
            this.viewerCloseTimer = null;
        }

        this.log(`Opening Viewer Idx:${index} Mode:${this.mode}`);

        // Auto-Fullscreen Trigger (User Gesture)
        if (this.autoFullscreen) {
            try {
                const el = document.documentElement;
                if (!document.fullscreenElement) {
                    // Try to wait for fullscreen to engage before transitioning
                    // This reduces jank/flicker as the browser resizes the window.
                    if (el.requestFullscreen) await el.requestFullscreen();
                    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
                    else if (el.msRequestFullscreen) await el.msRequestFullscreen();

                    // Small buffer to allow resize events to propagate
                    await new Promise(r => setTimeout(r, 100));
                }
            } catch (e) {
                console.warn("Fullscreen trigger failed:", e);
            }
        }

        if (this.mode === '3D') {
            const isDetail = this.viewState.getState() === 'detail';

            if (isDetail) {
                this.activateImmersiveViewer(index);
                this.updateMetadata(index);
                this.updateThumbSelector(index);
                return;
            }

            // 3D Preview Mode (Line View)
            const iframe = this.ui.immersiveFrame;
            if (iframe) {
                iframe.classList.add('hidden');
                iframe.style.display = 'none';
            }

            // Ensure 3D Canvas is VISIBLE
            document.getElementById('gallery-3d').style.display = 'block';
            this.view3d.resumeRendering();

            // Transition State
            if (this.viewState.getState() !== 'preview') {
                this.viewState.transition('preview');
            }
            this.view3d.enterLineView(index);
            // Hide Global Top Controls to prevent overlap
            if (this.ui.controlsContainer) {
                this.ui.controlsContainer.style.opacity = '0';
                this.ui.controlsContainer.style.pointerEvents = 'none';
            }
            if (this.ui.title) this.ui.title.style.opacity = '0';
            this.hideFooter();

            // Show DOM Controls (Arrows, Zoom Btn) BUT CLEAR IMAGE
            this.ui.fullImageContainer.innerHTML = '';
            this.ui.imageViewer.hidden = false;
            this.ui.imageViewer.classList.add('visible');
            this.ui.imageViewer.classList.add('transparent'); // Let 3D show through

            // Ensure Zoom button is "Magnify"
            const zoomBtn = document.getElementById('zoomBtn');
            if (zoomBtn) {
                const iconZoom = zoomBtn.querySelector('.icon-zoom');
                const iconBack = zoomBtn.querySelector('.icon-back');
                if (iconZoom) iconZoom.classList.remove('hidden');
                if (iconBack) iconBack.classList.add('hidden');
                zoomBtn.title = 'Magnify';
            }

            // Metadata & Thumbs
            this.updateMetadata(index);
            if (!this.thumbnailsCreated) { this.createThumbSelector(); this.thumbnailsCreated = true; }
            this.updateThumbSelector(index);

        } else {
            // 2D Mode -> Use Legacy Viewer for PREVIEW (Restores Navigation)
            // The unified Immersive Viewer (Iframe) is only used when MAGNIFIED in 2D.
            // This restores the "transition between images" capability using the global arrows.

            // Ensure 3D is hidden/paused
            this.view3d.pauseRendering();

            // Transition State
            if (this.viewState.getState() !== 'preview') {
                this.viewState.transition('preview');
            }

            // Hide Iframe (if it was active)
            if (this.ui.immersiveFrame) {
                this.ui.immersiveFrame.classList.add('hidden');
                this.ui.immersiveFrame.style.display = 'none';
            }

            // Show Legacy Viewer (Overlay)
            this.ui.imageViewer.hidden = false;
            this.ui.imageViewer.classList.add('visible');
            this.ui.imageViewer.classList.remove('transparent'); // Solid background for 2D
            this.ui.fullImageContainer.style.display = 'flex';

            // Override Cursor
            this.ui.imageViewer.style.cursor = 'auto';

            // Metadata & Thumbs
            this.updateMetadata(index);
            if (!this.thumbnailsCreated) { this.createThumbSelector(); this.thumbnailsCreated = true; }
            this.updateThumbSelector(index);

            // RESTORE ARROWS for Navigation
            this.ui.leftArrow.hidden = false;
            this.ui.rightArrow.hidden = false;

            // Zoom Button -> "Magnify"
            const zoomBtn = document.getElementById('zoomBtn');
            if (zoomBtn) {
                const iconZoom = zoomBtn.querySelector('.icon-zoom');
                const iconBack = zoomBtn.querySelector('.icon-back');
                if (iconZoom) iconZoom.classList.remove('hidden');
                if (iconBack) iconBack.classList.add('hidden');
                zoomBtn.title = 'Enter Immersive View';
            }

            // Hide Global UI Overlay (Title, Top Controls)
            if (this.ui.controlsContainer) {
                this.ui.controlsContainer.style.opacity = '0';
                this.ui.controlsContainer.style.pointerEvents = 'none';
            }
            if (this.ui.title) this.ui.title.style.opacity = '0';
            this.hideFooter();

            // Hide 2D Grid
            const g2d = document.getElementById('gallery-2d');
            if (g2d) g2d.style.display = 'none';

            // Mount the Image (Legacy Way)
            this.mountActiveImage(index, direction);
        }
    }

    mountActiveImage(index, direction = 0) {
        this.log(`mountActiveImage called for Idx:${index}`);
        const container = this.ui.fullImageContainer;

        // --- 1. CLEANUP & UI RESET ---
        const zoomBtn = document.getElementById('zoomBtn');
        if (zoomBtn) {
            const iconZoom = zoomBtn.querySelector('.icon-zoom');
            const iconBack = zoomBtn.querySelector('.icon-back');
            if (iconZoom) iconZoom.classList.remove('hidden');
            if (iconBack) iconBack.classList.add('hidden');
            zoomBtn.title = 'Use Scroll Wheel or Pinch to Zoom';
        }

        const oldImg = container.querySelector('img.active');
        const oldOverlay = container.querySelector('.input-overlay');

        if (oldOverlay) oldOverlay.remove();

        // Handle Old Image Exit
        if (oldImg) {
            oldImg.classList.remove('active');
            oldImg.style.zIndex = '0';

            if (direction !== 0) {
                const exitX = direction > 0 ? '-100%' : '100%';
                oldImg.style.transition = 'transform 0.4s ease-in-out, opacity 0.4s ease';
                oldImg.style.transform = `translate(${exitX}, 0) scale(1)`;
                oldImg.style.opacity = '0.5';
            } else {
                oldImg.style.opacity = 0;
            }
            setTimeout(() => { if (oldImg.parentElement) oldImg.remove(); }, 500);
        }

        // --- 2. SETUP NEW VISUALS ---
        const newImg = document.createElement('img');
        newImg.className = 'active';

        Object.assign(newImg.style, {
            opacity: '0',
            position: 'absolute',
            maxWidth: '100%',
            maxHeight: '100%',
            width: 'auto',
            height: 'auto',
            objectFit: 'contain',
            transformOrigin: 'center center',
            zIndex: '10',
            pointerEvents: 'none',
            userSelect: 'none',
            webkitUserSelect: 'none',
            transition: 'none'
        });

        if (direction !== 0) {
            const enterX = direction > 0 ? '100%' : '-100%';
            newImg.style.transform = `translate(${enterX}, 0) scale(1)`;
        } else {
            newImg.style.transform = 'translate(0, 0) scale(1)';
        }

        // --- 3. SETUP INPUT OVERLAY ---
        const overlay = document.createElement('div');
        overlay.className = 'input-overlay';
        Object.assign(overlay.style, {
            position: 'absolute',
            top: '0',
            left: '0',
            width: '100%',
            height: '100%',
            zIndex: '20',
            cursor: 'default',
            touchAction: 'none'
        });

        // --- 4. STATE VARIABLES ---
        let zoomLevel = 1;
        let pannedX = 0;
        let pannedY = 0;
        let isDragging = false;
        let startX = 0, startY = 0;

        // --- 5. TRANSFORM LOGIC ---
        const clamp = (val, min, max) => Math.min(Math.max(val, min), max);

        const updateTransform = (animate = false) => {
            if (animate) {
                newImg.style.transition = 'transform 0.3s cubic-bezier(0.1, 0.57, 0.1, 1)';
            } else {
                newImg.style.transition = 'none';
            }

            const currentW = newImg.offsetWidth * zoomLevel;
            const currentH = newImg.offsetHeight * zoomLevel;
            const screenW = container.offsetWidth;
            const screenH = container.offsetHeight;

            const maxX = currentW > screenW ? (currentW - screenW) / 2 : 0;
            const maxY = currentH > screenH ? (currentH - screenH) / 2 : 0;

            pannedX = clamp(pannedX, -maxX, maxX);
            pannedY = clamp(pannedY, -maxY, maxY);

            newImg.style.transform = `translate(${pannedX}px, ${pannedY}px) scale(${zoomLevel})`;

            if (zoomLevel > 1) {
                overlay.style.cursor = isDragging ? 'grabbing' : 'grab';
            } else {
                overlay.style.cursor = 'default';
            }
        };

        // --- FIX: DEFINE TOGGLE ZOOM HANDLER ---
        // This attaches the internal state (zoomLevel) to the container so the button can use it
        container.toggleZoom = () => {
            if (zoomLevel > 1) {
                // Reset to 1x
                zoomLevel = 1;
                pannedX = 0;
                pannedY = 0;
                updateTransform(true);
                return false; // isZoomed = false
            } else {
                // Zoom In to 2.5x
                zoomLevel = 2.5;
                updateTransform(true);
                return true; // isZoomed = true
            }
        };

        container.isZoomed = () => zoomLevel > 1;


        // --- 6. EVENT LISTENERS (On Overlay) ---
        overlay.onwheel = (e) => {
            e.preventDefault();
            const delta = -Math.sign(e.deltaY) * 0.2;
            const nextZoom = Math.min(Math.max(1, zoomLevel + delta), 5);

            if (nextZoom !== zoomLevel) {
                zoomLevel = nextZoom;
                if (zoomLevel === 1) { pannedX = 0; pannedY = 0; }
                updateTransform(false);
            }
        };

        overlay.ondblclick = (e) => {
            e.preventDefault();
            // Manually trigger the toggle and update UI button state if needed
            const isNowZoomed = container.toggleZoom();

            // Optional: Sync the Zoom Button UI immediately
            if (zoomBtn) {
                const iconZoom = zoomBtn.querySelector('.icon-zoom');
                const iconBack = zoomBtn.querySelector('.icon-back');
                if (isNowZoomed) {
                    if (iconZoom) iconZoom.classList.add('hidden');
                    if (iconBack) iconBack.classList.remove('hidden');
                    zoomBtn.title = "Reset Zoom";
                } else {
                    if (iconZoom) iconZoom.classList.remove('hidden');
                    if (iconBack) iconBack.classList.add('hidden');
                    zoomBtn.title = "Zoom / Magnify";
                }
            }
        };

        overlay.onpointerdown = (e) => {
            if (e.pointerType === 'touch') return;
            if (zoomLevel <= 1) return;

            e.preventDefault();
            isDragging = true;
            startX = e.clientX - pannedX;
            startY = e.clientY - pannedY;
            overlay.setPointerCapture(e.pointerId);
            updateTransform(false);
        };

        overlay.onpointermove = (e) => {
            if (!isDragging) return;
            e.preventDefault();
            pannedX = e.clientX - startX;
            pannedY = e.clientY - startY;
            updateTransform(false);
        };

        overlay.onpointerup = (e) => {
            if (!isDragging) return;
            isDragging = false;
            overlay.releasePointerCapture(e.pointerId);
            updateTransform(true);
        };

        // Touch Manager
        const touchManager = new TouchManager(overlay);
        touchManager.setHysteresis(1.05, 0.98);

        touchManager.registerGesture('onPinch', (scale, thresholds) => {
            const currentState = this.viewState.getState();
            if (this.mode === '3D' && currentState === 'preview' && scale > thresholds.enterThreshold && !this.isMobile) {
                this.viewState.transition('detail');
            }

            if (currentState === 'detail' || this.mode === '2D' || currentState === 'preview') {
                // NEW LOGIC: Use the frame-to-frame scale for smoother movement
                const frameScale = thresholds.frameScale || 1;

                // Sensitivity of 1.0 makes it 1:1 with finger movement
                const sensitivity = 1.0;
                const delta = (frameScale - 1) * sensitivity;

                let nextZoom = zoomLevel + delta;
                nextZoom = Math.min(Math.max(1, nextZoom), 5);

                if (nextZoom !== zoomLevel) {
                    zoomLevel = nextZoom;
                    // Reset panning if we are back at 1x zoom
                    if (zoomLevel === 1) { pannedX = 0; pannedY = 0; }
                    updateTransform(false);
                }
            }
        });

        touchManager.registerGesture('onPan', (incX, incY, state) => {
            if (zoomLevel <= 1) return;
            if (state === 'start') {
                newImg.style.transition = 'none';
            } else if (state === 'move') {
                pannedX += incX;
                pannedY += incY;
                updateTransform(false);
            } else if (state === 'end') {
                updateTransform(true);
            }
        });

        touchManager.registerGesture('onPullDown', (totalY, state) => {
            if (zoomLevel > 1) return;
            if (state === 'move') {
                const progress = Math.min(totalY / 300, 1);
                const scale = 1 - (progress * 0.15);
                newImg.style.transform = `translate(0, ${totalY * 0.5}px) scale(${scale})`;
                container.style.backgroundColor = `rgba(0,0,0,${0.9 * (1 - progress)})`;
            } else if (state === 'end') {
                if (totalY > 120 && !this.isMobile) {
                    this.viewState.transition('explore');
                } else {
                    newImg.style.transition = 'transform 0.3s ease-out';
                    newImg.style.transform = 'translate(0,0) scale(1)';
                    container.style.backgroundColor = 'rgba(0,0,0,0.9)';
                }
            }
        });

        touchManager.registerGesture('onTap', () => {
            const currentState = this.viewState.getState();
            if (this.mode === '3D' && currentState === 'preview') {
                this.viewState.transition('detail');
            } else if (this.mode === '2D' && currentState === 'preview') {
                this.toggleMagnifier();
            }
        });

        // --- 7. LOAD HANDLING ---
        let loader = null;
        const loaderTimeout = setTimeout(() => {
            loader = document.createElement('div');
            loader.className = 'loader';
            container.appendChild(loader);
        }, 500);

        newImg.onload = () => {
            clearTimeout(loaderTimeout);
            if (loader && loader.parentNode) loader.parentNode.removeChild(loader);

            newImg.getBoundingClientRect();

            requestAnimationFrame(() => {
                newImg.style.transition = 'transform 0.4s ease-out, opacity 0.4s ease';
                newImg.style.opacity = '1';
                newImg.style.transform = 'translate(0, 0) scale(1)';
            });

            if (!this.thumbnailsCreated) {
                this.createThumbSelector();
                this.thumbnailsCreated = true;
            }
            this.updateThumbSelector(index);
        };

        // --- 8. MOUNT & SET SRC ---
        container.appendChild(newImg);
        container.appendChild(overlay);

        // Datasaver Logic
        newImg.src = this.photoURL(index);
    }

    toggleMagnifier() {
        const currentState = this.viewState.getState();
        if (this.mode === '3D') {
            if (currentState === 'preview') {
                // Enter DETAIL (Immersive Iframe)
                this.viewState.transition('detail');

                // Hide 3D, Show Iframe
                this.view3d.pauseRendering();
                document.getElementById('gallery-3d').style.display = 'none';

                this.activateImmersiveViewer(this.currentIndex);

                // --- CLEAN UI FIX ---
                // Hide Legacy Viewer and its global controls (Thumb viewer, Info, Zoom/Magnify, etc.)
                this.ui.imageViewer.hidden = true;
                this.ui.imageViewer.classList.remove('visible');

                // Hide Global UI Overlay (Title, Top Controls)
                if (this.ui.controlsContainer) {
                    this.ui.controlsContainer.style.opacity = '0';
                    this.ui.controlsContainer.style.pointerEvents = 'none';
                }
                if (this.ui.title) this.ui.title.style.opacity = '0';

                // Hide Navigation Arrows & Thumbs
                this.ui.leftArrow.hidden = true;
                this.ui.rightArrow.hidden = true;
                const thumbs = document.getElementById('thumbnail-selector');
                if (thumbs) thumbs.classList.add('hidden');

            } else if (currentState === 'detail') {
                // Exit DETAIL -> PREVIEW (Stay in Line View)
                this.viewState.transition('preview');

                // Hide Iframe, Show 3D
                this.ui.immersiveFrame.classList.add('hidden');
                this.ui.immersiveFrame.style.display = 'none';
                this.ui.immersiveFrame.src = 'about:blank'; // Stop media
                window.focus(); // Restore focus to main window for keyboard events

                document.getElementById('gallery-3d').style.display = 'block';
                this.view3d.resumeRendering();

                // Ensure we stay in Line View centered on current item
                this.view3d.enterLineView(this.currentIndex);

                // Restore Legacy Viewer visibility for preview logic (controls overlay)
                this.ui.imageViewer.hidden = false;
                this.ui.imageViewer.classList.add('visible');
                this.ui.imageViewer.classList.add('transparent');

                // Restore Viewer Controls (User Request 1/2)
                if (this.ui.viewerControlsContainer) {
                    this.ui.viewerControlsContainer.style.display = 'flex';
                }
                // Restore Global Controls Container
                if (this.ui.controlsContainer) {
                    this.ui.controlsContainer.style.display = 'flex';
                }

                const zoomBtn = document.getElementById('zoomBtn');
                if (zoomBtn) {
                    const iconZoom = zoomBtn.querySelector('.icon-zoom');
                    const iconBack = zoomBtn.querySelector('.icon-back');
                    if (iconZoom) iconZoom.classList.remove('hidden');
                    if (iconBack) iconBack.classList.add('hidden');
                }
                const thumbs = document.getElementById('thumbnail-selector');
                if (thumbs) thumbs.classList.remove('hidden');

                // Restore Global Arrows (if not slideshow)
                if (!this.isSlideshowActive) {
                    this.ui.leftArrow.hidden = false;
                    this.ui.rightArrow.hidden = false;
                }
            }
        } else {
            // 2D Mode: Toggle between Legacy Preview and Immersive Viewer
            if (currentState === 'preview') {
                // Enter Immersive Viewer
                this.viewState.transition('detail');

                // Hide Legacy Image & Viewer UI
                this.ui.fullImageContainer.style.display = 'none';
                this.ui.imageViewer.hidden = true;
                this.ui.imageViewer.classList.remove('visible');

                // Activate Iframe
                this.activateImmersiveViewer(this.currentIndex);

                // Hide Global UI
                if (this.ui.controlsContainer) {
                    this.ui.controlsContainer.style.opacity = '0';
                    this.ui.controlsContainer.style.pointerEvents = 'none';
                }
                if (this.ui.title) this.ui.title.style.opacity = '0';

                // Hide Arrows, Thumbs & Grid
                this.ui.leftArrow.hidden = true;
                this.ui.rightArrow.hidden = true;
                const thumbs = document.getElementById('thumbnail-selector');
                if (thumbs) thumbs.classList.add('hidden');
                document.getElementById('gallery-2d').style.display = 'none';

            } else {
                // Exit Immersive -> Back to Legacy Preview
                this.viewState.transition('preview');

                // Hide Iframe
                this.ui.immersiveFrame.classList.add('hidden');
                this.ui.immersiveFrame.style.display = 'none';
                this.ui.immersiveFrame.src = 'about:blank'; // Clear to stop media/memory
                window.focus(); // Restore focus to main window for keyboard events

                // Keep Grid Hidden in Preview (consistent with openFullscreenViewer 2D)
                document.getElementById('gallery-2d').style.display = 'none';

                // Restore Legacy Image & Viewer UI
                this.ui.fullImageContainer.style.display = 'flex';
                this.ui.imageViewer.hidden = false;
                this.ui.imageViewer.classList.add('visible');
                this.ui.imageViewer.classList.remove('transparent');

                // Restore Viewer Controls (User Request 1/2)
                if (this.ui.viewerControlsContainer) {
                    this.ui.viewerControlsContainer.style.display = 'flex';
                }
                // Restore Global Controls Container
                if (this.ui.controlsContainer) {
                    this.ui.controlsContainer.style.display = 'flex';
                }

                // Restore Buttons
                const btn = document.getElementById('zoomBtn');
                if (btn) {
                    const iconZoom = btn.querySelector('.icon-zoom');
                    const iconBack = btn.querySelector('.icon-back');
                    if (iconZoom) iconZoom.classList.remove('hidden');
                    if (iconBack) iconBack.classList.add('hidden');
                    btn.title = "Enter Immersive View";
                }

                // Restore Arrows & Thumbs
                if (!this.isSlideshowActive) {
                    this.ui.leftArrow.hidden = false;
                    this.ui.rightArrow.hidden = false;
                }
                const thumbs = document.getElementById('thumbnail-selector');
                if (thumbs) thumbs.classList.remove('hidden');
            }
        }
    }

    closeFullscreen(fromMagnifier = false) {
        const currentState = this.viewState.getState();
        this.log(`closeFullscreen called from state: ${currentState}`);

        // Stop Slideshow
        if (this.isSlideshowActive) this.stopSlideshow();

        if (currentState === 'detail' && !fromMagnifier) {
            // If in DETAIL (Immersive Frame), return to PREVIEW (Line View / Legacy Overlay)
            this.toggleMagnifier();
            return;
        }

        // 1. Hide Iframe (Immersive Viewer)
        const iframe = this.ui.immersiveFrame;
        if (iframe) {
            iframe.classList.add('hidden');
            iframe.style.display = 'none';
            iframe.src = 'about:blank'; // Clear to stop media/memory
        }

        // 2. Hide Legacy Viewer (2DOverlay)
        if (this.ui.imageViewer) {
            this.ui.imageViewer.classList.remove('visible');
            this.ui.imageViewer.classList.remove('transparent');
            this.ui.imageViewer.hidden = true;
            this.ui.imageViewer.style.cursor = 'auto'; // Reset cursor
        }

        // Collapse viewer controls menu so it doesn't sit invisibly over outer buttons
        if (this.ui.viewerControlsContainer) {
            this.ui.viewerControlsContainer.classList.remove('expanded');
            if (this.ui.viewerControlsToggle) {
                this.ui.viewerControlsToggle.setAttribute('aria-expanded', 'false');
                const iconMenu = this.ui.viewerControlsToggle.querySelector('.icon-menu');
                const iconClose = this.ui.viewerControlsToggle.querySelector('.icon-close');
                if (iconMenu) iconMenu.classList.remove('hidden');
                if (iconClose) iconClose.classList.add('hidden');
            }
        }

        if (this.ui.fullImageContainer) {
            this.ui.fullImageContainer.innerHTML = '';
            this.ui.fullImageContainer.style.display = 'none';
        }

        // 3. Close Metadata, Thumbs & Arrows
        this.ui.metadataViewer.classList.remove('visible');
        this.ui.metadataViewer.classList.add('hidden');
        this.ui.toggleMetadata.setAttribute('aria-expanded', 'false');
        const thumbs = document.getElementById('thumbnail-selector');
        if (thumbs) thumbs.classList.add('hidden');
        if (this.ui.leftArrow) this.ui.leftArrow.hidden = true;
        if (this.ui.rightArrow) this.ui.rightArrow.hidden = true;

        // 4. TRANSITION STATE
        // Transition -> 'explore' (Sphere/Grid)
        this.viewState.transition('explore');

        if (this.mode === '2D') {
            const g2d = document.getElementById('gallery-2d');
            if (g2d) {
                g2d.style.display = 'grid';
                g2d.inert = false;
            }
            if (currentState === 'preview' && this.gridOpener !== undefined) {
                this.view2d.focusThumbnail(this.gridOpener);
            }
            this.gridOpener = undefined;
        }

        // 5. Restore Global UI
        if (this.ui.controlsContainer) {
            // activateImmersiveViewer sets display:none inline; clear it so
            // the controls participate in layout again and can fade in.
            this.ui.controlsContainer.inert = false;
            this.ui.controlsContainer.style.display = '';
            this.ui.controlsContainer.style.opacity = '1';
            this.ui.controlsContainer.style.pointerEvents = 'auto';
            this.ui.controlsContainer.style.visibility = 'visible';
        }
        if (this.ui.title) this.ui.title.style.opacity = '0.9';
        this.showFooter();

        this.log("Fullscreen Closed. Returned to Explore.");
    }

    showLicense() {
        const overlay = document.getElementById('licenseOverlay');
        const iframe = document.getElementById('licenseIframe');
        if (overlay && iframe) {
            iframe.src = 'license.html';
            overlay.classList.add('visible');
        }
    }

    hideLicense() {
        const overlay = document.getElementById('licenseOverlay');
        const iframe = document.getElementById('licenseIframe');
        if (overlay && iframe) {
            overlay.classList.remove('visible');
            setTimeout(() => {
                iframe.src = 'about:blank';
                window.focus();
            }, 300);
        }
    }

    createThumbSelector() {
        const container = document.getElementById('thumbnail-selector');
        if (!container) return;
        container.innerHTML = '';
        this.images.forEach((imgName, i) => {
            const img = document.createElement('img');
            img.src = `./thumbs/${encodeURIComponent(imgName)}.jpg`;
            img.className = 'thumb-small';
            img.dataset.index = i;
            img.onclick = (e) => {
                e.stopPropagation();
                this.selectImage(i, true);
            };
            container.appendChild(img);
        });

        // Bind Toggle Button
        const toggleBtn = document.getElementById('toggleThumbs');
        if (toggleBtn) {
            toggleBtn.onclick = (e) => {
                e.stopPropagation();
                container.classList.toggle('hidden');
            };
        }
    }

    updateThumbSelector(index) {
        const container = document.getElementById('thumbnail-selector');
        if (!container) return;
        const thumbs = container.querySelectorAll('.thumb-small');
        thumbs.forEach(t => t.classList.remove('active'));
        if (thumbs[index]) {
            thumbs[index].classList.add('active');
            thumbs[index].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
    }

    toggleNativeFullscreen() {
        const doc = window.document;
        const docEl = doc.documentElement;

        const isFS = !!(doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || doc.msFullscreenElement);

        if (!isFS) {
            // Enter Fullscreen
            const request = docEl.requestFullscreen || docEl.webkitRequestFullscreen || docEl.mozRequestFullScreen || docEl.msRequestFullscreen;
            if (request) {
                const p = request.call(docEl);
                if (p && p.catch) p.catch(err => console.error("Fullscreen error:", err));
            }
        } else {
            // Exit Fullscreen
            const exit = doc.exitFullscreen || doc.webkitExitFullscreen || doc.mozCancelFullScreen || doc.msExitFullscreen;
            if (exit) {
                const p = exit.call(doc);
                if (p && p.catch) p.catch(err => console.error("Exit Fullscreen error:", err));
            }
        }
    }

    onFullscreenChange() {
        const isFS = !!(document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement);
        this.log(`Fullscreen State: ${isFS}`);

        // Update All Fullscreen Buttons
        const btns = [this.ui.globalFullscreen, this.ui.fullscreenToggle].filter(Boolean);
        btns.forEach(btn => {
            const iconExpand = btn.querySelector('.icon-expand');
            const iconCompress = btn.querySelector('.icon-compress');
            if (iconExpand && iconCompress) {
                if (isFS) {
                    iconExpand.classList.add('hidden');
                    iconCompress.classList.remove('hidden');
                    btn.title = 'Exit Fullscreen';
                } else {
                    iconExpand.classList.remove('hidden');
                    iconCompress.classList.add('hidden');
                    btn.title = 'Go Fullscreen';
                }
            }
        });

        // Feature: Auto-close viewer on fullscreen exit (User Request)
        // If we just exited fullscreen, close the viewer experience to sync states.
        if (!isFS) {
            this.closeFullscreen();
        }
    }

    // --- Light Pollution Map ---
    showLightPollutionMap(url) {
        this.ui.lightPollutionIframe.src = url;
        this.ui.lightPollutionOverlay.classList.add('visible');
    }

    hideLightPollutionMap() {
        this.ui.lightPollutionOverlay.classList.remove('visible');
        this.ui.lightPollutionIframe.src = 'about:blank';
    }
}

// Start App
window.onload = () => {
    window.galleryApp = new App();
};
