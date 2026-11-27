const counts = {low:145, medium:235, high:350};
const goldenAngle = Math.PI * (3 - Math.sqrt(5));
const dotGroups = new Map();

function spherePoints(count) {
  if (dotGroups.has(count)) return dotGroups.get(count);
  const points = Array.from({length:count}, (_, index) => {
    const y = 1 - (index + .5) * 2 / count;
    const ring = Math.sqrt(1 - y * y);
    const theta = index * goldenAngle;
    return {x:Math.cos(theta) * ring, y, z:Math.sin(theta) * ring};
  });
  dotGroups.set(count, points);
  return points;
}

function particleShades(color) {
  const channels = color.slice(1).match(/../g).map(channel => parseInt(channel, 16));
  return [-.48, -.29, -.09, .13, .45].map(mix => {
    const target = mix < 0 ? 0 : 255;
    return 'rgb(' + channels.map(channel =>
      Math.round(channel + (target - channel) * Math.abs(mix))).join(' ') + ')';
  });
}

export function mountParticleOrb(surface, appearance, repaint) {
  const canvas = document.createElement('canvas');
  canvas.className = 'sotto-orb-canvas';
  canvas.dataset.orbMaterial = 'particles-orb';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d', {alpha:true});
  surface.append(canvas);
  const observer = new ResizeObserver(repaint);
  observer.observe(surface);

  let size = 0;
  let ratio = 1;
  let dots = [];
  let colors;
  let selectedColor;

  return {
    paint(time, _warmth, energy, voice) {
      if (!ctx) return;
      const bounds = Math.min(surface.clientWidth, surface.clientHeight);
      if (!bounds) return;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const {color, density} = appearance();
      if (size !== bounds || ratio !== dpr) {
        size = bounds;
        ratio = dpr;
        canvas.width = canvas.height = Math.round(size * ratio);
      }
      const multiplier = size > 76 ? 1.35 : size < 40 ? .66 : 1;
      const count = Math.round(counts[density] * multiplier);
      if (dots.length !== count) dots = spherePoints(count);
      if (color !== selectedColor) {
        selectedColor = color;
        colors = particleShades(color);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const center = size / 2;
      const radius = size * .44;
      const turn = time * (.41 + energy * .13);
      const tilt = -.26 + .13 * Math.sin(time * .35);
      const sinTurn = Math.sin(turn), cosTurn = Math.cos(turn);
      const sinTilt = Math.sin(tilt), cosTilt = Math.cos(tilt);
      const pixel = Math.max(.4, size * (size > 76 ? .008 : .010));

      for (const point of dots) {
        const x = point.x * cosTurn + point.z * sinTurn;
        const axis = point.z * cosTurn - point.x * sinTurn;
        const y = point.y * cosTilt - axis * sinTilt;
        const z = point.y * sinTilt + axis * cosTilt;
        const lens = 1 + z * .08;
        const rim = 1 - Math.abs(z);
        const light = Math.max(0, Math.min(.99, .49 + z * .18 - x * .25 - y * .25));
        const wave = 1 + voice * .07 * Math.sin(6 * y - time * 5);
        const near = (z + 1) / 2;
        const dotRadius = pixel * (.67 + near * .51 + rim * .18 + voice * .18);
        ctx.globalAlpha = Math.min(1, .20 + near * .54 + rim * .27 + voice * .14);
        ctx.fillStyle = colors[Math.floor(light * colors.length)];
        ctx.beginPath();
        ctx.arc(center + x * radius * lens * wave, center + y * radius * lens * wave,
          dotRadius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
    dispose() {
      observer.disconnect();
      canvas.remove();
    },
  };
}
