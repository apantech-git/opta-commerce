/**
 * Ilustrações dos posts da conta de demonstração (uma ótica fictícia).
 * Só servem para a tela não ficar vazia sem um app da Meta: viram SVG em data URI.
 */

type Shape = 'round' | 'square' | 'cat' | 'aviator';
const FONT = `font-family="'Segoe UI', 'Helvetica Neue', Arial, sans-serif"`;

/** Uma lente centrada em (cx, cy), com meia-largura s. `side` -1 esquerda, 1 direita (para o gatinho). */
function lens(shape: Shape, cx: number, cy: number, s: number, side: number) {
  switch (shape) {
    case 'round':
      return `<circle cx="${cx}" cy="${cy}" r="${s}"/>`;
    case 'square':
      return `<rect x="${cx - s}" y="${cy - s * 0.78}" width="${s * 2}" height="${s * 1.56}" rx="${s * 0.28}"/>`;
    case 'cat': {
      const o = cx + side * s;
      const i = cx - side * s;
      return `<path d="M${i} ${cy - s * 0.45} Q${cx} ${cy - s * 0.85} ${o + side * s * 0.25} ${cy - s * 0.95} Q${o + side * s * 0.05} ${cy + s * 0.2} ${cx + side * s * 0.4} ${cy + s * 0.8} Q${cx - side * s * 0.5} ${cy + s * 0.95} ${i} ${cy + s * 0.2} Z"/>`;
    }
    case 'aviator':
      return `<path d="M${cx - s} ${cy - s * 0.62} L${cx + s} ${cy - s * 0.62} Q${cx + s * 1.08} ${cy + s * 0.85} ${cx + side * s * 0.15} ${cy + s * 0.98} Q${cx - s * 1.08} ${cy + s * 0.85} ${cx - s} ${cy - s * 0.62} Z"/>`;
  }
}

/** Óculos inteiro: duas lentes, ponte e o começo das hastes. */
function glasses(o: { x: number; y: number; s: number; shape: Shape; frame: string; tint: string; tintOpacity?: number; rotate?: number; shine?: boolean }) {
  const { x, y, s, shape, frame, tint } = o;
  const gap = s * 1.22;
  const sw = s * 0.15;
  const lenses = [-1, 1].map((side) => lens(shape, x + side * gap, y, s, side)).join('');
  const shine = o.shine === false ? '' : [-1, 1].map((side) => `<path d="M${x + side * gap - s * 0.55} ${y - s * 0.2} q${s * 0.2} ${-s * 0.4} ${s * 0.6} ${-s * 0.45}" stroke="#fff" stroke-opacity=".55" stroke-width="${sw * 0.7}" fill="none" stroke-linecap="round"/>`).join('');
  return `<g transform="rotate(${o.rotate ?? 0} ${x} ${y})">
  <g fill="${tint}" fill-opacity="${o.tintOpacity ?? 0.85}" stroke="${frame}" stroke-width="${sw}" stroke-linejoin="round">${lenses}</g>
  ${shine}
  <path d="M${x - gap + s * 0.92} ${y - s * 0.28} Q${x} ${y - s * 0.78} ${x + gap - s * 0.92} ${y - s * 0.28}" stroke="${frame}" stroke-width="${sw}" fill="none" stroke-linecap="round"/>
  <path d="M${x - gap - s} ${y - s * 0.35} l${-s * 0.5} ${-s * 0.12} M${x + gap + s} ${y - s * 0.35} l${s * 0.5} ${-s * 0.12}" stroke="${frame}" stroke-width="${sw}" stroke-linecap="round"/>
</g>`;
}

const text = (x: number, y: number, size: number, fill: string, body: string, extra = '') =>
  `<text x="${x}" y="${y}" font-size="${size}" ${extra.includes('font-weight') ? '' : 'font-weight="800"'} fill="${fill}" ${FONT} ${extra}>${body}</text>`;

const sparkle = (x: number, y: number, r: number, fill: string) =>
  `<path d="M${x} ${y - r} Q${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y} Q${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r} Q${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y} Q${x - r * 0.18} ${y - r * 0.18} ${x} ${y - r} Z" fill="${fill}"/>`;

/** As cenas, na ordem das legendas da conta de demonstração. 800 × 1000 (4:5, como no feed). */
const SCENES: (() => string)[] = [
  // Coleção nova
  () => `<rect width="800" height="1000" fill="#f4d9c6"/>
  <circle cx="620" cy="180" r="220" fill="#eebfa0"/>
  ${glasses({ x: 400, y: 330, s: 95, shape: 'round', frame: '#3b2a20', tint: '#7a5a46', rotate: -6 })}
  ${glasses({ x: 400, y: 560, s: 95, shape: 'square', frame: '#1f3a5f', tint: '#9cc3e6', rotate: 4 })}
  ${glasses({ x: 400, y: 790, s: 95, shape: 'cat', frame: '#a3324a', tint: '#2b1b1f', rotate: -3 })}
  ${text(60, 110, 64, '#3b2a20', 'Coleção nova')}`,

  // Bastidores da sessão de verão
  () => `<rect width="800" height="1000" fill="#ffd27a"/>
  <rect y="560" width="800" height="440" fill="#2f8fb8"/>
  <path d="M0 600 Q200 570 400 600 T800 600 V1000 H0Z" fill="#1f6f94"/>
  <rect y="800" width="800" height="200" fill="#f1d3a1"/>
  <circle cx="400" cy="420" r="150" fill="#ff8a3d"/>
  ${glasses({ x: 400, y: 880, s: 80, shape: 'aviator', frame: '#c9a24a', tint: '#2a2f3a', rotate: 8 })}
  <g stroke="#fff" stroke-width="10" fill="none" stroke-linecap="round"><path d="M70 150 V70 H150"/><path d="M730 150 V70 H650"/><path d="M70 850 V930 H150" stroke="#7a5a2e"/><path d="M730 850 V930 H650" stroke="#7a5a2e"/></g>
  <circle cx="110" cy="200" r="12" fill="#e0412f"/>${text(135, 212, 34, '#fff', 'REC')}`,

  // Dica: limpar as lentes
  () => `<rect width="800" height="1000" fill="#cfe9df"/>
  <rect x="140" y="560" width="520" height="300" rx="26" fill="#7fbfa8" transform="rotate(-8 400 710)"/>
  <path d="M170 600 L640 540" stroke="#a8d8c6" stroke-width="10" stroke-dasharray="4 18" stroke-linecap="round" transform="rotate(-8 400 710)"/>
  ${glasses({ x: 400, y: 420, s: 110, shape: 'square', frame: '#24423a', tint: '#ffffff', tintOpacity: 0.55 })}
  ${sparkle(250, 300, 34, '#fff')}${sparkle(560, 350, 24, '#fff')}${sparkle(610, 250, 16, '#fff')}
  ${text(60, 120, 56, '#24423a', 'Dica rápida')}
  ${text(60, 950, 40, '#24423a', 'Flanela e água, sem papel', 'font-weight="600"')}`,

  // Promoção de fim de ano
  () => `<rect width="800" height="1000" fill="#d7263d"/>
  <circle cx="400" cy="430" r="290" fill="#f7c548"/>
  ${text(400, 430, 190, '#d7263d', '15%', 'text-anchor="middle"')}
  ${text(400, 550, 92, '#d7263d', 'OFF', 'text-anchor="middle"')}
  <rect x="190" y="800" width="420" height="104" rx="52" fill="none" stroke="#fff" stroke-width="6" stroke-dasharray="16 12"/>
  ${text(400, 870, 52, '#fff', 'VERAO15', 'text-anchor="middle" letter-spacing="4"')}
  ${sparkle(110, 140, 30, '#f7c548')}${sparkle(700, 760, 24, '#f7c548')}${sparkle(680, 120, 18, '#fff')}`,

  // Best-seller de volta
  () => `<rect width="800" height="1000" fill="#1e2433"/>
  <ellipse cx="400" cy="780" rx="260" ry="54" fill="#2e3850"/>
  <rect x="140" y="620" width="520" height="160" fill="#2e3850"/>
  <ellipse cx="400" cy="620" rx="260" ry="54" fill="#3b4866"/>
  <path d="M400 120 L200 600 H600Z" fill="#fff" fill-opacity=".06"/>
  ${glasses({ x: 400, y: 520, s: 105, shape: 'round', frame: '#e8b04b', tint: '#3d6b5a' })}
  ${text(400, 200, 60, '#e8b04b', 'De volta', 'text-anchor="middle"')}
  ${text(400, 900, 36, '#c4cbe0', 'o mais vendido da loja', 'text-anchor="middle" font-weight="600"')}`,

  // Reel: formatos de rosto
  () => {
    const faces = [
      { x: 150, shape: 'square' as Shape, face: `<ellipse cx="150" cy="520" rx="105" ry="140"/>`, label: 'Oval' },
      { x: 400, shape: 'square' as Shape, face: `<circle cx="400" cy="520" r="122"/>`, label: 'Redondo' },
      { x: 650, shape: 'round' as Shape, face: `<rect x="540" y="390" width="220" height="260" rx="40"/>`, label: 'Quadrado' },
    ];
    return `<rect width="800" height="1000" fill="#efe6fb"/>
  ${faces.map((f) => `<g fill="#f6c9a8" stroke="#5b3f8c" stroke-width="6">${f.face}</g>${glasses({ x: f.x, y: 500, s: 36, shape: f.shape, frame: '#2a1f3d', tint: '#5b3f8c', shine: false })}${text(f.x, 740, 36, '#5b3f8c', f.label, 'text-anchor="middle"')}`).join('')}
  ${text(60, 150, 64, '#2a1f3d', '3 rostos,')}${text(60, 230, 64, '#2a1f3d', '3 armações')}
  <circle cx="400" cy="880" r="50" fill="#5b3f8c"/><path d="M385 855 L425 880 L385 905Z" fill="#fff"/>`;
  },

  // Clientes felizes
  () => `<rect width="800" height="1000" fill="#fff1d6"/>
  ${[
    { x: 230, y: 380, c: '#f2a65a' },
    { x: 570, y: 380, c: '#7cc6a4' },
    { x: 400, y: 660, c: '#8fb3e8' },
  ]
    .map(
      (p, i) =>
        `<circle cx="${p.x}" cy="${p.y}" r="130" fill="${p.c}"/><path d="M${p.x - 55} ${p.y + 45} Q${p.x} ${p.y + 100} ${p.x + 55} ${p.y + 45}" stroke="#2b2b2b" stroke-width="10" fill="none" stroke-linecap="round"/>${glasses({ x: p.x, y: p.y - 15, s: 40, shape: (['round', 'cat', 'square'] as Shape[])[i]!, frame: '#2b2b2b', tint: '#2b2b2b', tintOpacity: 0.15, shine: false })}`,
    )
    .join('')}
  ${[0, 1, 2, 3, 4].map((i) => sparkle(240 + i * 80, 910, 28, '#f2a65a')).join('')}
  ${text(60, 150, 58, '#2b2b2b', 'Quem usa, indica')}`,

  // Estojo novo
  () => `<rect width="800" height="1000" fill="#2f3e46"/>
  <rect x="120" y="360" width="560" height="280" rx="140" fill="#cad2c5"/>
  <rect x="150" y="390" width="500" height="220" rx="110" fill="none" stroke="#84a98c" stroke-width="5" stroke-dasharray="14 12"/>
  <path d="M120 500 H680" stroke="#84a98c" stroke-width="6"/>
  <rect x="370" y="480" width="60" height="40" rx="8" fill="#52796f"/>
  <rect x="200" y="700" width="400" height="150" rx="14" fill="#84a98c" transform="rotate(4 400 775)"/>
  ${text(60, 180, 60, '#cad2c5', 'Estojo novo')}
  ${text(60, 250, 36, '#84a98c', 'com flanela inclusa', 'font-weight="600"')}`,

  // Sorteio
  () => `<rect width="800" height="1000" fill="#3a0ca3"/>
  ${Array.from({ length: 26 }, (_, i) => `<rect x="${(i * 137) % 760 + 20}" y="${(i * 241) % 230 + 320}" width="16" height="30" rx="4" fill="${['#f72585', '#4cc9f0', '#ffd166', '#06d6a0'][i % 4]}" transform="rotate(${(i * 47) % 180} ${(i * 137) % 760 + 28} ${(i * 241) % 230 + 335})"/>`).join('')}
  <rect x="200" y="620" width="400" height="300" rx="16" fill="#f72585"/>
  <rect x="170" y="560" width="460" height="90" rx="16" fill="#ff5ca8"/>
  <rect x="370" y="560" width="60" height="360" fill="#ffd166"/>
  ${glasses({ x: 400, y: 470, s: 80, shape: 'cat', frame: '#ffd166', tint: '#14213d', rotate: -8 })}
  ${text(400, 220, 96, '#fff', 'SORTEIO', 'text-anchor="middle" letter-spacing="6"')}
  ${text(400, 280, 36, '#4cc9f0', 'marque dois amigos', 'text-anchor="middle" font-weight="600"')}`,

  // Lente para dirigir
  () => `<rect width="800" height="1000" fill="#9ad1f5"/>
  <rect y="480" width="800" height="520" fill="#6aa84f"/>
  <path d="M330 480 H470 L800 1000 H0Z" fill="#4a4a4a"/>
  <path d="M400 500 V560 M400 620 V720 M400 790 V940" stroke="#fff" stroke-width="14" stroke-linecap="round"/>
  <circle cx="620" cy="200" r="80" fill="#ffe066"/>
  ${glasses({ x: 400, y: 330, s: 130, shape: 'aviator', frame: '#5c4a2e', tint: '#3e5c4a', tintOpacity: 0.7 })}
  ${text(60, 110, 54, '#1d3557', 'Lente para dirigir')}`,

  // Acetato reciclado
  () => `<rect width="800" height="1000" fill="#dfe8cf"/>
  <g fill="none" stroke="#5a7d3a" stroke-width="14" stroke-linecap="round">
    <path d="M250 780 A190 190 0 0 1 400 590"/><path d="M550 780 A190 190 0 0 0 600 700"/><path d="M330 900 A190 190 0 0 0 520 890"/>
  </g>
  <path d="M400 560 l40 30 -45 22z M610 660 l10 50 -45 -20z M300 920 l-40 -30 48 -14z" fill="#5a7d3a"/>
  ${glasses({ x: 400, y: 380, s: 110, shape: 'square', frame: '#7a4a24', tint: '#c48a52', tintOpacity: 0.55 })}
  ${[[-160, -30], [-120, 40], [-190, 20], [130, -20], [180, 35], [110, 50]].map(([dx, dy]) => `<circle cx="${400 + dx!}" cy="${380 + dy!}" r="13" fill="#5a3418" fill-opacity=".55"/>`).join('')}
  ${text(60, 130, 58, '#3d5a26', 'Acetato reciclado')}`,

  // Bom dia, UV400
  () => `<rect width="800" height="1000" fill="#ffb347"/>
  <circle cx="400" cy="460" r="300" fill="#ffd56b"/>
  <g stroke="#ffd56b" stroke-width="18" stroke-linecap="round">${Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    return `<path d="M${400 + Math.cos(a) * 340} ${460 + Math.sin(a) * 340} L${400 + Math.cos(a) * 400} ${460 + Math.sin(a) * 400}"/>`;
  }).join('')}</g>
  ${glasses({ x: 400, y: 450, s: 115, shape: 'cat', frame: '#2b1d0e', tint: '#2b1d0e', tintOpacity: 0.9 })}
  <path d="M320 600 Q400 660 480 600" stroke="#2b1d0e" stroke-width="16" fill="none" stroke-linecap="round"/>
  ${text(400, 940, 84, '#7a3e00', 'UV400', 'text-anchor="middle" letter-spacing="6"')}`,
];

/** Imagem do post `i` (0 em diante) da conta de demonstração. */
export function demoPostImage(i: number): string {
  const scene = SCENES[i % SCENES.length]!;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000" width="800" height="1000">${scene()}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Foto de perfil da conta de demonstração. */
export function demoAvatar(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#f4d9c6"/>${glasses({ x: 100, y: 105, s: 30, shape: 'round', frame: '#3b2a20', tint: '#7a5a46' })}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
