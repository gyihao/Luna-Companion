// SPDX-License-Identifier: MPL-2.0
import { useId } from 'react'

// The host supplies the blink, speech, breathing and pointer events.
// Keep the forehead above 32% and the cheeks between 32% and 52% of the stage.
const poses = {
  idle:      { tilt: -2, smile: 'M143 157 Q155 170 167 157' },
  smug:      { tilt:  5, smile: 'M143 157 Q158 169 171 151' },
  blush:     { tilt: -6, smile: 'M146 159 Q155 170 164 159' },
  annoyed:   { tilt:  0, smile: 'M142 165 Q155 151 168 165' },
  thinking:  { tilt:  7, smile: 'M151 161 Q158 157 165 161' },
  surprised: { tilt:  0, smile: 'M148 160 a7 9 0 1 0 14 0 a7 9 0 1 0 -14 0' },
  sleepy:    { tilt: -8, smile: 'M148 161 Q155 166 162 161' },
}

interface LunaPlaceholderProps {
  mood: keyof typeof poses
  blinking: boolean
  talking: boolean
}

function Eye({ mood, blinking, left }: Omit<LunaPlaceholderProps, 'talking'> & { left: boolean }) {
  if (blinking || mood === 'sleepy') return <path d="M-12 3 Q0 11 12 3" />
  if (mood === 'blush' || (mood === 'smug' && !left)) return <path d="M-13 4 Q0 -15 13 4" />
  if (mood === 'annoyed') return <path d={left ? 'M-14 -6 L12 5' : 'M-12 5 L14 -6'} />
  if (mood === 'surprised') return <ellipse rx="12" ry="16" strokeWidth="6" />
  return (
    <g transform={mood === 'thinking' ? 'translate(7 -8)' : undefined} stroke="none">
      <rect x="-10" y="-16" width="20" height="32" rx="10" fill="currentColor" />
      <circle cx="-2" cy="-9" r="4" fill="#fffef4" />
    </g>
  )
}

/** Sprout, a vector robot for trying the desktop controls without an art pack. */
export function LunaPlaceholder({ mood, blinking, talking }: LunaPlaceholderProps) {
  const id = useId()
  const paint = (name: string) => 'url(#' + id + name + ')'
  const { tilt, smile } = poses[mood] ?? poses.idle
  const light = mood === 'annoyed' ? '#ffc078' : mood === 'sleepy' ? '#a3c6ff' : '#83ffdf'
  return (
    <svg className="luna-placeholder-svg sprout" viewBox="0 0 310 400"
      preserveAspectRatio="xMidYMax meet" role="img" aria-label="小芽机器人">
      <defs>
        <linearGradient id={id + 'shell'} x2="0.25" y2="1">
          <stop stopColor="#fffef8" />
          <stop offset=".6" stopColor="#fff7dc" />
          <stop offset="1" stopColor="#e3c6a3" />
        </linearGradient>
        <linearGradient id={id + 'leaf'} x2=".35" y2="1">
          <stop stopColor="#b8ffe1" />
          <stop offset=".52" stopColor="#58dfc5" />
          <stop offset="1" stopColor="#269e9d" />
        </linearGradient>
        <linearGradient id={id + 'glass'} x2=".4" y2="1">
          <stop stopColor="#38637c" />
          <stop offset=".55" stopColor="#1a3654" />
          <stop offset="1" stopColor="#142744" />
        </linearGradient>
        <linearGradient id={id + 'gold'} x2=".3" y2="1">
          <stop stopColor="#ffe692" />
          <stop offset=".55" stopColor="#ffb951" />
          <stop offset="1" stopColor="#ed7150" />
        </linearGradient>
      </defs>

      {/* Only painted shapes are interactive. The transparent corners stay clear. */}
      <g data-luna-hit="true" stroke="#213d51" strokeWidth="5" strokeLinejoin="round"
        strokeLinecap="round" fill={paint('shell')}>
        {/* Spring legs and enamel boots */}
        {[0, 1].map(i => (
          <g key={i} transform={i ? 'translate(310 0) scale(-1 1)' : undefined}>
            <rect x="99" y="297" width="36" height="60" rx="13" fill="#44677b" />
            <path d="M102 321 H132 M102 333 H132" />
            <path d="M104 329 H115 M104 337 H115" stroke="#85afbb" strokeWidth="2.5" />
            <path fill={paint('leaf')} d="M91 343 Q118 335 138 345 L141 371 Q140 383 124 383 H78
              Q62 383 63 371 Q64 354 91 343Z" />
            <path d="M64 370 Q88 375 140 370" strokeWidth="3" fill="none" />
            <path d="M79 362 Q85 355 96 354" stroke="#d8fff4" strokeWidth="4" />
          </g>
        ))}
        {/* One arm at rest, the other pivoting at the elbow. */}
        <path d="M96 239 Q53 244 53 287 M210 239 Q238 284 260 261"
          strokeWidth="30" fill="none" />
        <path d="M96 239 Q53 244 53 287 M210 239 Q238 284 260 261"
          stroke="#51768b" strokeWidth="19" fill="none" />
        <g transform="rotate(16 52 291)">
          <rect x="30" y="265" width="44" height="52" rx="22" />
          <path d="M34 277 Q52 271 70 277" stroke="#2ca99d" strokeWidth="7" fill="none" />
          <path d="M65 292 Q77 282 80 294 Q80 303 67 306" />
        </g>
        <g className="sprout-wave">
          <path d="M242 254 Q239 224 249 213 Q258 202 265 214 Q276 196 285 211
            Q299 230 283 257 Q259 271 242 254Z" />
          <path d="M249 253 L278 260 Q278 277 264 276 L246 272 Q236 269 239 257Z" fill={paint('leaf')} />
          <path d="M265 214 L262 225 M243 247 Q221 233 231 224 Q239 218 249 235" />
        </g>
        <rect x="124" y="193" width="62" height="52" rx="12" fill="#4d7f8e" />
        <path d="M107 223 Q155 215 203 223 Q226 230 225 274 Q224 322 196 324
          Q155 330 114 324 Q86 322 85 274 Q84 230 107 223Z" />
        <path d="M95 262 Q100 278 117 278 H193 Q211 278 216 262 L214 287 Q211 311 194 313
          Q155 319 116 313 Q99 311 96 287Z" stroke="none" fill={paint('leaf')} />
        <circle cx="155" cy="270" r="30" fill={paint('gold')} />
        <path className="sprout-light" d="M155 249 Q158 267 176 270 Q158 273 155 291
          Q152 273 134 270 Q152 267 155 249Z" stroke="none" fill="#fffced" />

        <g transform={'rotate(' + tilt + ' 155 208)'}>
          <g className="sprout-stem">
            <path d="M155 73 Q157 47 177 35" fill="none" strokeWidth="10" />
            <path d="M155 65 Q157 47 177 35" fill="none" stroke="#90e1cf" strokeWidth="4" />
            <path d="M155 56 Q119 61 113 26 Q149 20 155 56Z" fill={paint('leaf')} />
            <circle cx="181" cy="37" r="16" fill={paint('gold')} />
            <path d="M174 33 Q176 29 181 29" strokeWidth="4" stroke="#fff8cd" />
          </g>
          <rect x="130" y="57" width="50" height="25" rx="12" fill={paint('leaf')} />
          <rect x="25" y="113" width="260" height="63" rx="23" fill={paint('leaf')} />
          <path d="M43 136 Q40 77 99 70 Q155 63 211 70 Q270 77 267 136 L265 158
            Q261 208 213 212 Q155 219 97 212 Q49 208 45 158Z" />
          <path d="M71 93 Q84 80 117 80" stroke="#fff" strokeWidth="7" fill="none" />
          <rect x="60" y="89" width="190" height="107" rx="46" fill={paint('glass')} />
          <path d="M73 127 Q80 98 115 99 H175 Q115 105 73 127Z" fill="#fff" opacity=".17" stroke="none" />
          <g color={light} stroke="currentColor" strokeWidth="8" fill="none">
            <g transform="translate(115 139)"><Eye mood={mood} blinking={blinking} left /></g>
            <g transform="translate(195 139)"><Eye mood={mood} blinking={blinking} left={false} /></g>
            {talking
              ? <ellipse cx="155" cy="161" rx="11" ry="9" fill="#ffb7a3" strokeWidth="4" />
              : <path d={smile} strokeWidth="5" />}
          </g>
          <g fill="#ff9990" stroke="none" opacity={mood === 'blush' ? 1 : .72}>
            <ellipse cx="100" cy="163" rx={mood === 'blush' ? 16 : 9} ry={mood === 'blush' ? 8 : 4} />
            <ellipse cx="210" cy="163" rx={mood === 'blush' ? 16 : 9} ry={mood === 'blush' ? 8 : 4} />
          </g>
        </g>
      </g>
    </svg>
  )
}
