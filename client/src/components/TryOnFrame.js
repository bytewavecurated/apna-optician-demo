import React, { useRef } from 'react';

export const START = { x: 50, y: 42, size: 46, tilt: 0 };

/* A frame photo laid over the camera. Product photos sit on white, so
   "multiply" lets the face show through the background. */
export default function TryOnFrame({ image, value, onChange }) {
  const drag = useRef(null);

  const down = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, x: value.x, y: value.y };
  };
  const move = (e) => {
    if (!drag.current) return;
    const box = e.currentTarget.parentElement.getBoundingClientRect();
    const clamp = (n) => Math.min(100, Math.max(0, n));
    onChange({
      ...value,
      x: clamp(drag.current.x + ((e.clientX - drag.current.px) / box.width) * 100),
      y: clamp(drag.current.y + ((e.clientY - drag.current.py) / box.height) * 100),
    });
  };
  const up = () => {
    drag.current = null;
  };

  return (
    <img
      data-testid="tryon-frame"
      src={image}
      alt="Frame preview. Drag it into place."
      crossOrigin="anonymous"
      draggable={false}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      style={{
        position: 'absolute',
        left: `${value.x}%`,
        top: `${value.y}%`,
        width: `${value.size}%`,
        transform: `translate(-50%, -50%) rotate(${value.tilt}deg)`,
        mixBlendMode: 'multiply',
        cursor: 'move',
        touchAction: 'none',
      }}
    />
  );
}

export function TryOnControls({ value, onChange }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', marginBottom: 12 }}>
      {[
        ['Size', 'size', 20, 90],
        ['Tilt', 'tilt', -25, 25],
      ].map(([label, key, min, max]) => (
        <label key={key} style={{ flex: '1 1 160px', fontSize: 13 }}>
          {label}
          <input
            type="range"
            min={min}
            max={max}
            value={value[key]}
            onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })}
            style={{ width: '100%' }}
          />
        </label>
      ))}
      <button type="button" className="btn" onClick={() => onChange(START)}>
        Reset
      </button>
    </div>
  );
}

/* Draws the mirrored camera exactly as the box shows it, then the frame. */
export function composePhoto(canvas, video, frameImage, value) {
  const width = video.clientWidth * 2;
  const height = video.clientHeight * 2;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const scale = Math.max(width / video.videoWidth, height / video.videoHeight);
  const w = video.videoWidth * scale;
  const h = video.videoHeight * scale;
  ctx.save();
  ctx.translate(width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, (width - w) / 2, (height - h) / 2, w, h);
  ctx.restore();
  if (frameImage?.naturalWidth) {
    const fw = (width * value.size) / 100;
    const fh = (fw * frameImage.naturalHeight) / frameImage.naturalWidth;
    ctx.globalCompositeOperation = 'multiply';
    ctx.translate((width * value.x) / 100, (height * value.y) / 100);
    ctx.rotate((value.tilt * Math.PI) / 180);
    ctx.drawImage(frameImage, -fw / 2, -fh / 2, fw, fh);
  }
}
