// Match the spacing of the WebGL previews and the full-resolution Grid viewer.
export const slideDuration = 520;

export function slideDistance(fromWidth, toWidth, viewportWidth) {
    return (fromWidth + toWidth) / 2 + viewportWidth * 0.035;
}

// The camera already faces the new photo. Move the old and new frames in
// camera space so their edges stay together across different sizes and depths.
export function slidePreview(view) {
    const {camera, frames, currentIndex, photoTransition} = view;
    const {poses, previous, direction, progress} = photoTransition;
    const target = frames[currentIndex];
    const start = poses.get(target);
    const depth = target.position.distanceTo(camera.position);
    const width = 2 * Math.tan(camera.fov * Math.PI / 360) * camera.aspect;
    // A second Next can arrive while the first photo is still sliding in.
    // Include its remaining travel to avoid stacking the frames on top of it.
    const travel = start ? start.position.x / -start.position.z :
        previous.position.x / -previous.position.z + direction * slideDistance(
            previous.scale.x / -previous.position.z, target.scale.x / depth, width
        );
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();

    for (const [mesh, pose] of poses) {
        position.copy(pose.position).applyQuaternion(camera.quaternion).add(camera.position);
        rotation.copy(pose.rotation).premultiply(camera.quaternion);
        if (mesh === target) {
            // A quick reversal resumes from the frame's actual on-screen position.
            mesh.position.lerp(position, 1 - progress);
            mesh.quaternion.slerp(rotation, 1 - progress);
            mesh.scale.lerp(pose.scale, 1 - progress);
            setPreview(mesh, pose.alpha + (1 - pose.alpha) * progress);
        } else {
            mesh.visible = true;
            mesh.position.copy(position).addScaledVector(right, travel * pose.position.z * progress);
            mesh.quaternion.copy(rotation);
            mesh.scale.copy(pose.scale).multiplyScalar(1 - 0.06 * progress);
            setPreview(mesh, pose.alpha * (1 - progress * progress));
        }
    }
    if (!start) {
        const remaining = 1 - progress;
        target.position.addScaledVector(right, travel * depth * remaining);
        target.scale.multiplyScalar(1 - 0.06 * remaining);
        setPreview(target, 1 - remaining * remaining);
    }
}

function setPreview(mesh, alpha) {
    const u = mesh.material.uniforms;
    if (u) {
        u.size.value.set(mesh.scale.x, mesh.scale.y);
        u.alpha.value = alpha;
        u.rim.value = 0;
        u.light.value = 1;
        u.blur.value = 0;
        mesh.userData.reflection.visible = false;
    } else {
        mesh.material.opacity = alpha;
    }
}

export function slideImages(oldImage, newImage, direction, reducedMotion) {
    if (reducedMotion || !oldImage || !direction) {
        oldImage?.remove();
        return;
    }

    const distance = direction * slideDistance(oldImage.offsetWidth, newImage.offsetWidth,
        newImage.parentElement.clientWidth);
    const timing = {duration: slideDuration, easing: 'cubic-bezier(.45, 0, .55, 1)'};
    const offset = x => `translate3d(${x}px, 0, 0) scale(0.94)`;
    const current = freezeImage(oldImage);
    const returning = [...newImage.parentElement.querySelectorAll('img:not(.active)')]
        .find(img => img.dataset.source === newImage.dataset.source);
    const start = returning ? freezeImage(returning) : {transform: offset(distance), opacity: 0};
    returning?.remove();
    oldImage.classList.remove('active');
    oldImage.animate([current, {opacity: current.opacity * 0.75}, {transform: offset(-distance), opacity: 0}],
        {...timing, fill: 'forwards'}).onfinish = () => oldImage.remove();
    newImage.animate([start, {opacity: 0.75 + start.opacity * 0.25}, {transform: 'none', opacity: 1}], timing);
}

function freezeImage(image) {
    const style = getComputedStyle(image);
    const current = {transform: style.transform, opacity: Number(style.opacity)};
    image.getAnimations().forEach(animation => animation.cancel());
    return current;
}
