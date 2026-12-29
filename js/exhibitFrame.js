// The image, brushed metal surround and floor reflection share one texture.
// Sampling coarser mip levels softens distant pictures without a full-screen blur.
const vertexShader = `
    varying vec2 coord;
    void main() {
        coord = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const fragmentShader = `
    uniform sampler2D photo;
    uniform float light, alpha, blur, rim, ready, hover;
    uniform vec2 size;
    varying vec2 coord;
    void main() {
        vec2 uv = coord;
        float opacity = alpha;
        float bias = blur;
        #ifdef REFLECTION
            uv.y = 1.0 - uv.y;
            opacity *= 0.38 * pow(coord.y, 4.0);
            bias += 3.0 + uv.y * 5.0;
        #endif
        vec2 pad = rim / size;
        vec2 sampleAt = clamp((uv - pad) / (1.0 - 2.0 * pad), 0.0, 1.0);
        vec3 rgb = mix(vec3(0.055, 0.070, 0.095), texture2D(photo, sampleAt, bias).rgb, ready);
        vec2 edge = min(uv, 1.0 - uv) * size;
        float d = min(edge.x, edge.y);
        #ifndef REFLECTION
        if (d < rim) {
            float bevel = d / rim;
            float glint = pow(abs(sin(uv.x * 4.4 + uv.y * 2.0)), 8.0);
            vec3 steel = vec3(0.32, 0.35, 0.38) + glint * 0.55;
            vec3 brass = vec3(1.0, 0.78, 0.49);
            rgb = bevel < 0.18 ? mix(steel, brass, hover) :
                  bevel > 0.90 ? brass * (0.38 + glint * 0.5 + hover * 0.25) :
                  vec3(0.028, 0.038, 0.052) + 0.05 * glint;
        }
        #endif
        gl_FragColor = vec4(rgb * light, opacity);
    }
`;

export function createExhibit(plane, index, metadata, render) {
    const uniforms = {
        photo: { value: null }, ready: { value: 0 }, light: { value: 1 },
        alpha: { value: 1 }, blur: { value: 0 }, rim: { value: 0.08 },
        hover: { value: 0 }, size: { value: new THREE.Vector2() }
    };
    const material = new THREE.ShaderMaterial({
        uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false
    });
    const mesh = new THREE.Mesh(plane, material);
    const reflection = new THREE.Mesh(plane, new THREE.ShaderMaterial({
        uniforms, fragmentShader, vertexShader, defines: { REFLECTION: 1 },
        depthWrite: false, transparent: true
    }));
    reflection.renderOrder = -1;
    mesh.add(reflection);

    const ratio = metadata['Image Width'] / metadata['Image Height'];
    mesh.userData = {
        index, reflection, aspect: ratio > 0 && isFinite(ratio) ? ratio : 1.5,
        anchor: new THREE.Vector3(), reveal: 0, hover: 0
    };
    if (metadata.lqip) {
        new THREE.TextureLoader().load(metadata.lqip, texture => {
            if (mesh.material.map) return texture.dispose();
            uniforms.photo.value = texture;
            uniforms.ready.value = 1;
            render();
        });
    }
    return mesh;
}

export function setExhibitTexture(mesh, texture) {
    const { photo, ready } = mesh.material.uniforms;
    photo.value?.dispose();
    photo.value = texture;
    ready.value = 1;
    mesh.userData.aspect = texture.image.width / texture.image.height;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.needsUpdate = true;
}

// Shallow graphite plinth with a recessed pool of warm light on the floor.
export function createPlinth(plane) {
    const base = new THREE.Group();
    const box = new THREE.BoxGeometry();
    const band = (width, height, depth, y, color) => {
        const part = new THREE.Mesh(box, new THREE.MeshBasicMaterial({color, transparent: true, depthWrite: false}));
        part.scale.set(width, height, depth);
        part.position.y = y;
        base.add(part);
    };
    band(1, 0.10, 0.42, 0.05, 0x080a0f);
    band(1, 0.016, 0.43, 0.105, 0xa6a39b);
    band(0.97, 0.025, 0.39, 0.13, 0x20232a);
    band(0.76, 0.012, 0.44, 0.053, 0xffdaa0);
    const light = new THREE.Mesh(plane, new THREE.ShaderMaterial({
        vertexShader, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { alpha: {value: 1} },
        fragmentShader: `
            varying vec2 coord;
            uniform float alpha;
            void main() {
                vec2 d = abs(coord - 0.5) * 2.0;
                float a = (1.0 - smoothstep(0.1, 1.0, d.x)) * pow(1.0 - d.y, 3.0);
                gl_FragColor = vec4(1., .69, .38, a * alpha * .42);
            }`
    }));
    light.scale.set(1.4, 0.52, 1);
    light.position.set(0, 0.05, 0.23);
    base.add(light);
    return base;
}
