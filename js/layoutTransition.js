// Store photo poses relative to the eye. The Museum walks around a ring while
// Orbit uses a fixed camera, so world-space interpolation would cross the wall.
export function scenePoses(view) {
    const poses = new Map();
    const inverse = view.camera.quaternion.clone().invert();
    for (const mesh of view.frames) {
        if (!mesh.visible) continue;
        const u = mesh.material.uniforms;
        const alpha = u ? u.alpha.value : mesh.material.opacity;
        if (alpha <= 0.01) continue;
        poses.set(mesh, {
            position: mesh.position.clone().sub(view.camera.position).applyQuaternion(inverse),
            rotation: mesh.quaternion.clone().premultiply(inverse),
            scale: mesh.scale.clone(), alpha,
            rim: u?.rim.value || 0, light: u?.light.value ?? 1, blur: u?.blur.value || 0
        });
    }
    return poses;
}

// Project visible thumbnail rectangles onto a plane in front of the camera.
// This also works when the grid is scrolled or has a custom column count.
export function gridPoses(view, grid) {
    const poses = new Map();
    const bounds = grid.getBoundingClientRect();
    const {width, height} = view.stage.getBoundingClientRect();
    const depth = view.gridDepth;
    const unit = 2 * depth * Math.tan(view.camera.fov * Math.PI / 360) / height;
    const thumbs = grid.getElementsByClassName('thumb');
    for (let i = 0; i < thumbs.length; i++) {
        const rect = thumbs[i].getBoundingClientRect();
        if (rect.top >= bounds.bottom) break;
        if (rect.bottom <= bounds.top || !rect.width || !rect.height) continue;
        poses.set(view.frames[i], {
            position: new THREE.Vector3((rect.left + rect.width / 2 - width / 2) * unit,
                (height / 2 - rect.top - rect.height / 2) * unit, -depth),
            rotation: new THREE.Quaternion(),
            scale: new THREE.Vector3(rect.width * unit, rect.height * unit, 1),
            alpha: 1, rim: 0, light: 1, blur: 0
        });
    }
    return poses;
}

// Both renderers place their normal scene first. Mix that live pose with the
// stored one, reversing the blend when the grid is the destination.
export function blendLayout(view) {
    const transition = view.transition;
    if (!transition) return;
    const {poses, weight} = transition;
    const {camera} = view;
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const mix = THREE.MathUtils.lerp;
    for (const mesh of view.frames) {
        const pose = poses.get(mesh);
        if (!mesh.visible && !pose) continue;
        const u = mesh.material.uniforms;
        const inScene = mesh.visible;
        const alpha = inScene ? (u ? u.alpha.value : mesh.material.opacity) : 0;
        if (pose) {
            position.copy(pose.position).applyQuaternion(camera.quaternion).add(camera.position);
            rotation.copy(pose.rotation).premultiply(camera.quaternion);
            if (inScene) {
                mesh.position.lerp(position, weight);
                mesh.quaternion.slerp(rotation, weight);
                mesh.scale.lerp(pose.scale, weight);
            } else {
                mesh.visible = true;
                mesh.position.copy(position);
                mesh.quaternion.copy(rotation);
                mesh.scale.copy(pose.scale).multiplyScalar(0.72 + 0.28 * weight);
            }
        } else {
            mesh.scale.multiplyScalar(1 - 0.28 * weight);
        }
        const opacity = mix(alpha, pose?.alpha || 0, weight);
        if (u) {
            u.size.value.set(mesh.scale.x, mesh.scale.y);
            u.alpha.value = opacity;
            u.rim.value = mix(inScene ? u.rim.value : 0, pose?.rim || 0, weight);
            u.light.value = mix(inScene ? u.light.value : 1, pose?.light ?? 1, weight);
            u.blur.value = mix(inScene ? u.blur.value : 0, pose?.blur || 0, weight);
            mesh.userData.reflection.visible = false;
        } else mesh.material.opacity = opacity;
    }
    for (const stand of view.plinths || []) {
        if (!stand.visible) continue;
        const fade = Math.max(0, 1 - weight * 2);
        stand.visible = fade > 0;
        for (const {material} of stand.children) {
            if (material.uniforms) material.uniforms.alpha.value *= fade;
            else material.opacity *= fade;
        }
    }
}
