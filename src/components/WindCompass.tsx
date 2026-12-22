import React, { useRef, useState } from 'react';
import { WindState } from '../types/gunbound';

interface WindCompassProps {
  wind: WindState;
  onChange: (wind: WindState) => void;
}

export const WindCompass: React.FC<WindCompassProps> = ({ wind, onChange }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const updateAngleFromPointer = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = -(clientY - cy); // Y up
    let deg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
    if (deg < 0) deg += 360;
    onChange({ ...wind, angleDeg: deg });
  };

  const rad = (wind.angleDeg * Math.PI) / 180;
  const arrowLen = wind.strength === 0 ? 0 : 12 + (wind.strength / 26) * 20;
  const x2 = 44 + Math.cos(rad) * arrowLen;
  const y2 = 44 - Math.sin(rad) * arrowLen;

  const randomizeWind = () => {
    onChange({
      strength: Math.floor(Math.random() * 27),
      angleDeg: Math.floor(Math.random() * 360),
    });
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <svg
        ref={svgRef}
        width={88}
        height={88}
        viewBox="0 0 88 88"
        style={{
          cursor: 'crosshair',
          flexShrink: 0,
          userSelect: 'none',
          touchAction: 'none',
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          updateAngleFromPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (dragging) updateAngleFromPointer(e.clientX, e.clientY);
        }}
        onPointerUp={() => setDragging(false)}
      >
        <defs>
          <radialGradient id="compassBg" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#162440" />
            <stop offset="100%" stopColor="#09101f" />
          </radialGradient>
        </defs>
        <circle cx={44} cy={44} r={41} fill="url(#compassBg)" stroke="#334e7d" strokeWidth={2} />
        <circle cx={44} cy={44} r={30} fill="none" stroke="rgba(148,163,184,0.18)" strokeDasharray="3 3" />

        {/* Cardinal ticks */}
        <line x1={44} y1={5} x2={44} y2={11} stroke="#64748b" strokeWidth={1.5} />
        <line x1={44} y1={77} x2={44} y2={83} stroke="#64748b" strokeWidth={1.5} />
        <line x1={5} y1={44} x2={11} y2={44} stroke="#64748b" strokeWidth={1.5} />
        <line x1={77} y1={44} x2={83} y2={44} stroke="#64748b" strokeWidth={1.5} />

        {/* Wind vector arrow */}
        {wind.strength > 0 ? (
          <g>
            <line
              x1={44}
              y1={44}
              x2={x2}
              y2={y2}
              stroke="#38bdf8"
              strokeWidth={3.2}
              strokeLinecap="round"
            />
            <circle cx={x2} cy={y2} r={4} fill="#f59e0b" />
          </g>
        ) : (
          <circle cx={44} cy={44} r={4} fill="#64748b" />
        )}

        {/* Center strength badge */}
        <circle cx={44} cy={44} r={13} fill="#0a1222" stroke="#38bdf8" strokeWidth={1.5} />
        <text
          x={44}
          y={48}
          textAnchor="middle"
          fill="#f8fafc"
          fontSize={12}
          fontWeight={700}
          fontFamily="JetBrains Mono, monospace"
        >
          {wind.strength}
        </text>
      </svg>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: 1, minWidth: 0 }}>
        <div className="hud-label-row">
          <span>Vento</span>
          <span className="font-mono" style={{ color: '#38bdf8', fontSize: 12 }}>
            {wind.strength} · {wind.angleDeg}°
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={26}
          step={1}
          value={wind.strength}
          onChange={(e) => onChange({ ...wind, strength: Number(e.target.value) })}
        />
        <div className="quick-row">
          <button
            className="mini-btn"
            title="Zerar vento"
            onClick={() => onChange({ ...wind, strength: 0 })}
          >
            0
          </button>
          <button
            className="mini-btn"
            title="Vento para Direita (0°)"
            onClick={() => onChange({ ...wind, angleDeg: 0 })}
          >
            →
          </button>
          <button
            className="mini-btn"
            title="Vento para Esquerda (180°)"
            onClick={() => onChange({ ...wind, angleDeg: 180 })}
          >
            ←
          </button>
          <button
            className="mini-btn"
            title="Vento para Cima (90°)"
            onClick={() => onChange({ ...wind, angleDeg: 90 })}
          >
            ↑
          </button>
          <button
            className="mini-btn"
            title="Vento Aleatório"
            onClick={randomizeWind}
          >
            🎲
          </button>
        </div>
      </div>
    </div>
  );
};
