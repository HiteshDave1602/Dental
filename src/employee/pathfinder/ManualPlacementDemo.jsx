import { useState } from 'react';
import { Box } from '@mui/material';

// Looping animated demo of manual placement: a scan body sitting in the arch
// between teeth. Look down → click the flat top (green), the view turns to the
// side → click the side wall (yellow), then the scan body is placed.
// Pure SVG/SMIL, so no video asset to ship.
const DUR = '8s';
const loop = { dur: DUR, repeatCount: 'indefinite' };
const GREEN = '#00e676';
const YELLOW = '#ffd600';
const BLUE = '#4fc3f7';
const CLICK_TOP = 0.24;
const CLICK_SIDE = 0.58;

// Molar/premolar crown outline centred on cx; the gum hides the root end.
const tooth = (cx, w, top) =>
  `M${cx - w / 2} 122 C${cx - w / 2} 96 ${cx - w / 2 - 3} ${top + 8} ${cx - w / 4} ${top + 3} ` +
  `Q${cx - w / 8} ${top - 3} ${cx} ${top + 4} Q${cx + w / 8} ${top - 3} ${cx + w / 4} ${top + 3} ` +
  `C${cx + w / 2 + 3} ${top + 8} ${cx + w / 2} 96 ${cx + w / 2} 122 Z`;

// Top face is seen nearly face-on while "looking down", then flattens as the
// view turns to the side.
const TOP_RY = { values: '13;13;6;6;13', keyTimes: '0;0.30;0.40;0.95;1' };

function Tooth({ cx, w, top }) {
  return (
    <g>
      <path d={tooth(cx, w, top)} fill="url(#mpd-tooth)" />
      <ellipse cx={cx - w / 6} cy={top + 18} rx={w / 9} ry="9" fill="#fff" opacity="0.45" />
    </g>
  );
}

function Click({ x, y, color, at }) {
  return (
    <g>
      <circle cx={x} cy={y} r="0" fill="none" stroke={color} strokeWidth="2.5">
        <animate attributeName="r" values="0;0;18;18" keyTimes={`0;${at};${at + 0.07};1`} {...loop} />
        <animate attributeName="opacity" values="0;0;1;0;0" keyTimes={`0;${at};${at + 0.01};${at + 0.07};1`} {...loop} />
      </circle>
      <circle cx={x} cy={y} r="5.5" fill={color} stroke="#0b1020" strokeWidth="1.5" opacity="0" filter="url(#mpd-glow)">
        <animate attributeName="opacity" values="0;0;1;1;0" keyTimes={`0;${at};${at + 0.01};0.95;1`} {...loop} />
      </circle>
    </g>
  );
}

function Caption({ children, color, values, keyTimes }) {
  return (
    <text x="150" y="160" textAnchor="middle" fontSize="11" fontWeight="700" fill={color} opacity="0">
      {children}
      <animate attributeName="opacity" calcMode="discrete" values={values} keyTimes={keyTimes} {...loop} />
    </text>
  );
}

// One clip showing both steps (top click, then side click). If it fails to load, the SVG below shows.
const VIDEO_SRC = '/videos/3D_dental_scan_workflow_render_3fc2ad6c_1080p.mp4';

export default function ManualPlacementDemo() {
  const [videoFailed, setVideoFailed] = useState(false);

  if (!videoFailed) {
    return (
      <Box sx={{ borderRadius: 2, overflow: 'hidden', lineHeight: 0, bgcolor: '#0b1020', boxShadow: '0 4px 14px rgba(11,16,32,0.25)' }}>
        <video
          src={VIDEO_SRC}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          disablePictureInPicture
          width="100%"
          style={{ display: 'block', aspectRatio: '16 / 9', objectFit: 'cover' }}
          aria-label="Video: look down and click the centre of the flat top of the scan body, then turn to a side view and click its side wall halfway down"
          onError={() => setVideoFailed(true)}
        />
      </Box>
    );
  }
  return (
    <Box sx={{ borderRadius: 2, overflow: 'hidden', lineHeight: 0, boxShadow: '0 4px 14px rgba(11,16,32,0.25)' }}>
      <svg viewBox="0 0 300 170" width="100%" role="img" aria-label="Animation: look down and click the centre of the flat top of the scan body, turn to a side view and click its side wall halfway down, then press Place Scan Body">
        <defs>
          <radialGradient id="mpd-bg" cx="50%" cy="35%" r="75%">
            <stop offset="0" stopColor="#2a3354" />
            <stop offset="1" stopColor="#0f1428" />
          </radialGradient>
          <linearGradient id="mpd-tooth" x1="0" x2="1">
            <stop offset="0" stopColor="#d9cfb8" />
            <stop offset="0.4" stopColor="#fffaf0" />
            <stop offset="1" stopColor="#cdbf9f" />
          </linearGradient>
          <linearGradient id="mpd-wall" x1="0" x2="1">
            <stop offset="0" stopColor="#6f7c91" />
            <stop offset="0.3" stopColor="#f4f7fb" />
            <stop offset="0.45" stopColor="#c9d1dd" />
            <stop offset="1" stopColor="#5f6b80" />
          </linearGradient>
          <radialGradient id="mpd-topface" cx="40%" cy="40%" r="70%">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#c9d2de" />
          </radialGradient>
          <linearGradient id="mpd-gum" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#eea3ad" />
            <stop offset="1" stopColor="#b85c6c" />
          </linearGradient>
          <filter id="mpd-glow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="2.5" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>

        <rect width="300" height="170" fill="url(#mpd-bg)" />

        {/* neighbouring teeth */}
        <Tooth cx={38} w={42} top={64} />
        <Tooth cx={86} w={40} top={60} />
        <Tooth cx={214} w={40} top={60} />
        <Tooth cx={262} w={42} top={64} />

        {/* scan body: wall + flat top */}
        <rect x="124" y="40" width="52" height="80" fill="url(#mpd-wall)" />
        <ellipse cx="150" cy="40" rx="26" ry="13" fill="url(#mpd-topface)" stroke="#aab4c3">
          <animate attributeName="ry" {...TOP_RY} {...loop} />
        </ellipse>

        {/* target hints: top face pulses before click 1, side wall before click 2 */}
        <ellipse cx="150" cy="40" rx="29" ry="15.5" fill="none" stroke={GREEN} strokeWidth="2.5" opacity="0" filter="url(#mpd-glow)">
          <animate attributeName="opacity" values="0;0.9;0.2;0.9;0;0" keyTimes="0;0.05;0.12;0.19;0.24;1" {...loop} />
        </ellipse>
        <rect x="124" y="60" width="52" height="38" rx="4" fill={YELLOW} opacity="0">
          <animate attributeName="opacity" values="0;0;0.35;0.08;0.35;0;0" keyTimes="0;0.40;0.45;0.5;0.54;0.58;1" {...loop} />
        </rect>

        {/* gum line over the roots */}
        <path d="M0 118 Q38 104 62 116 Q86 102 108 116 Q150 106 192 116 Q214 102 238 116 Q262 104 300 118 V170 H0 Z" fill="url(#mpd-gum)" />

        <Click x={150} y={40} color={GREEN} at={CLICK_TOP} />
        <Click x={160} y={80} color={YELLOW} at={CLICK_SIDE} />

        {/* placed: a blue fitted outline snaps onto the scan body, then a check */}
        <g transform="translate(150 78)">
          <g opacity="0">
            <animate attributeName="opacity" values="0;0;0.95;0.95;0" keyTimes="0;0.66;0.72;0.95;1" {...loop} />
            <animateTransform attributeName="transform" type="scale" values="1.3;1.3;1;1" keyTimes="0;0.66;0.72;1" {...loop} />
            <g transform="translate(-150 -78)" fill="none" stroke={BLUE} strokeWidth="2" filter="url(#mpd-glow)">
              <path d="M122 40 V114 M178 40 V114" />
              <ellipse cx="150" cy="40" rx="28" ry="7.5" />
              <ellipse cx="150" cy="114" rx="28" ry="6" strokeDasharray="4 3" />
            </g>
          </g>
        </g>
        <g opacity="0">
          <animate attributeName="opacity" values="0;0;1;1;0" keyTimes="0;0.74;0.77;0.95;1" {...loop} />
          <circle cx="200" cy="30" r="10" fill={GREEN} filter="url(#mpd-glow)" />
          <path d="M195 30 L198.5 33.5 L205 26.5" fill="none" stroke="#0b1020" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>

        {/* cursor: glides, presses (scale dip) on each click, then leaves */}
        <g>
          <animateTransform attributeName="transform" type="translate" values="262 20;150 40;150 40;205 28;160 80;160 80;262 20;262 20" keyTimes={`0;0.22;0.30;0.40;0.56;0.64;0.80;1`} {...loop} />
          <path d="M0 0 L0 17 L4.5 13 L7.5 20 L10.5 18.8 L7.5 12 L13 12 Z" fill="#fff" stroke="#0b1020" strokeWidth="1.2">
            <animateTransform attributeName="transform" type="scale" values={`1;1;0.75;1;1;0.75;1;1`} keyTimes={`0;${CLICK_TOP - 0.01};${CLICK_TOP};${CLICK_TOP + 0.02};${CLICK_SIDE - 0.01};${CLICK_SIDE};${CLICK_SIDE + 0.02};1`} {...loop} />
          </path>
        </g>

        {/* caption bar + progress */}
        <rect y="144" width="300" height="26" fill="#0b1020" />
        <Caption color={GREEN} values="1;0" keyTimes="0;0.30">Step 1 · Look down, click the centre of the flat top</Caption>
        <Caption color="#ffffff" values="0;1;0" keyTimes="0;0.30;0.40">Rotate the view to the side…</Caption>
        <Caption color={YELLOW} values="0;1;0" keyTimes="0;0.40;0.64">Step 2 · Click the side wall, halfway down</Caption>
        <Caption color={BLUE} values="0;1" keyTimes="0;0.64">Press Place Scan Body · placed ✓</Caption>
        <rect y="168" width="0" height="2" fill={GREEN}>
          <animate attributeName="width" values="0;300" {...loop} />
        </rect>
      </svg>
    </Box>
  );
}
