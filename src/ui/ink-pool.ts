import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** Paper around the ink, in CSS px: room for the seep and the swell. */
const INK_PAD = 6;

const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';

/** One hand-laid pool of ink, painted as the landing page's ink (socratink-landing-page src/lib/ink/finish.ts,
 * INK_LIGHT): unlit, a cloudy wash that is lighter at the top, an edge that thins into the paper, fine tooth.
 * Design jam direction B (2026-12-14, Jon: "It's elegant"). Hover soaks more ink in; a press blooms from the
 * press point, the rim swells, the pool takes one breath, the outline seeps into the paper and it settles darker. */
const FRAG = `
precision highp float;
uniform vec2 size;
uniform float pad;
uniform float dpr;
uniform vec3 paper;
uniform vec3 pigment;
uniform float bleed;
uniform float seed;
uniform float deepen;
uniform float settle;
uniform float spread;
uniform vec2 pressAt;
uniform float front;
uniform float ring;
uniform float breath;
float inkNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 n = fract(sin(vec4(
    dot(i, vec2(127.1, 311.7)),
    dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7)),
    dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7)),
    dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))
  )) * 43758.5453);
  return mix(mix(n.x, n.y, f.x), mix(n.z, n.w, f.x), f.y);
}
float capsule(vec2 xy, vec2 s) {
  float r = s.y * 0.5;
  vec2 c = vec2(clamp(xy.x, r, s.x - r), r);
  return length(xy - c) - r;
}
void main() {
  vec2 xy = gl_FragCoord.xy / dpr - vec2(pad);
  float u = xy.x / size.x;
  float d = capsule(xy, size);
  d += 0.55 * sin(u * 3.1416) * (xy.y < size.y * 0.5 ? -1.0 : 0.35);
  d -= 0.6 * (1.0 - smoothstep(0.0, 0.25, u));
  d += (inkNoise(xy * 0.045 + seed) - 0.5) * 0.9 + (inkNoise(xy * 0.16 + seed * 3.0) - 0.5) * 0.18;
  float pr = length(xy - pressAt);
  float band = exp(-pow(pr - front, 2.0) / 220.0);
  d -= ring * band * 1.2 + breath * 0.7;
  d -= spread;
  float fibre = inkNoise(xy * vec2(0.35, 0.6) + seed) * 0.75 + inkNoise(xy * 1.1) * 0.25;
  float fringe = spread > 0.01 ? (1.0 - smoothstep(0.0, 0.4 + spread * 0.6, d)) * smoothstep(0.45, 0.9, fibre) * 0.4 : 0.0;
  float body = 1.0 - smoothstep(-0.42, 0.42, d);
  float alpha = max(body, fringe * step(0.0, d));
  if (alpha <= 0.002) { gl_FragColor = vec4(0.0); return; }
  vec2 c = size * 0.5;
  vec2 p = (xy - c) / 72.0;
  vec2 q = (xy - c) / c;
  float wash = smoothstep(-0.95, 0.95, q.y + q.x * 0.1);
  float grazing = 1.0 - smoothstep(0.0, 2.6, -d);
  float cloud = inkNoise(p * 2.8 + vec2(3.2, 7.1) + seed) * 0.6 + inkNoise(p * 7.5 + seed) * 0.28 + inkNoise(p * 19.0) * 0.12;
  float tooth = inkNoise(xy * 1.6);
  float inside = 1.0 - smoothstep(front - 22.0, front + 4.0, pr);
  float soak = clamp(deepen * 0.5 + max(settle * 0.8, inside * step(0.01, front)) * 0.5, 0.0, 0.66);
  float washK = 0.8 * (1.0 - soak);
  float density = 0.96 - wash * washK * (0.3 + cloud * 0.25)
    - pow(grazing, 2.4) * bleed * (0.4 + wash) * (1.0 - 0.5 * soak)
    + (tooth - 0.5) * 0.055
    + ring * band * 0.06;
  density = mix(0.32 + fibre * 0.12, density, body);
  vec3 col = mix(paper, pigment, clamp(density, 0.18, 0.99));
  gl_FragColor = vec4(col * alpha, alpha);
}`;

type Rgb = [number, number, number];

/** A custom property as authored (#rgb or #rrggbb, as styles.css writes them), or null. */
function rgb(value: string): Rgb | null {
	const hex = value.trim().replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3');
	if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;
	return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;
}

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** How long a press takes to bloom and settle, in seconds: slow, so it reads as ink spreading, not a click. */
const BLOOM = 2.6;

type InkPool = { open: (x: number, y: number) => void; reset: () => void; hover: (on: boolean) => void };

/** Paints the pool on `canvas` behind `body` (the key's visible face). `ready` turns true once the first frame
 * is drawn, in the same frame as the first paint, so the flat ink fallback never pops into the pool. Without
 * WebGL, or after a lost context, `ready` stays false and the flat ink stays. */
export function useInkPool(body: RefObject<HTMLElement | null>, canvas: RefObject<HTMLCanvasElement | null>) {
	const [ready, setReady] = useState(false);
	const pool = useRef<InkPool>({ open() {}, reset() {}, hover() {} });

	useLayoutEffect(() => {
		const face = body.current;
		const el = canvas.current;
		const gl = el?.getContext('webgl', { premultipliedAlpha: true, antialias: false }) ?? null;
		if (!face || !el || !gl) return;
		const shader = (type: number, source: string) => {
			const s = gl.createShader(type)!;
			gl.shaderSource(s, source);
			gl.compileShader(s);
			return s;
		};
		const program = gl.createProgram()!;
		gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
		gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
		gl.useProgram(program);
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
		const at = gl.getAttribLocation(program, 'a');
		gl.enableVertexAttribArray(at);
		gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
		const u = (name: string) => gl.getUniformLocation(program, name);

		const s = { w: 0, h: 0, hover: 0, deepen: 0, settle: 0, spread: 0, front: 0, ring: 0, breath: 0, px: 0, py: 0, t0: -1, opened: false };
		let lost = false;

		/** The page's paper and ink, read again on every theme change. Dark ink bleeds less (the landing page's 0.2). */
		const colours = () => {
			const style = getComputedStyle(face);
			const paper = rgb(style.getPropertyValue('--paper'));
			const pigment = rgb(style.getPropertyValue('--ink'));
			if (!paper || !pigment) return false;
			gl.uniform3fv(u('paper'), paper);
			gl.uniform3fv(u('pigment'), pigment);
			gl.uniform1f(u('bleed'), paper[0] + paper[1] + paper[2] < 1.5 ? 0.2 : 0.3);
			return true;
		};
		const draw = () => {
			if (lost) return;
			gl.uniform1f(u('deepen'), s.deepen);
			gl.uniform1f(u('settle'), s.settle);
			gl.uniform1f(u('spread'), s.spread);
			gl.uniform2f(u('pressAt'), s.px, s.py);
			gl.uniform1f(u('front'), s.front);
			gl.uniform1f(u('ring'), s.ring);
			gl.uniform1f(u('breath'), s.breath);
			gl.clearColor(0, 0, 0, 0);
			gl.clear(gl.COLOR_BUFFER_BIT);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		};
		const resize = () => {
			const dpr = window.devicePixelRatio || 1;
			const box = face.getBoundingClientRect();
			s.w = Math.round(box.width);
			s.h = Math.round(box.height);
			const W = s.w + INK_PAD * 2, H = s.h + INK_PAD * 2;
			el.width = Math.round(W * dpr);
			el.height = Math.round(H * dpr);
			el.style.width = `${W}px`;
			el.style.height = `${H}px`;
			gl.viewport(0, 0, el.width, el.height);
			gl.uniform2f(u('size'), s.w, s.h);
			gl.uniform1f(u('pad'), INK_PAD);
			gl.uniform1f(u('dpr'), dpr);
			draw();
		};

		let raf = 0, last = 0;
		const tick = (now: number) => {
			const dt = Math.min(0.05, (now - (last || now)) / 1000);
			last = now;
			let busy = false;
			const tau = s.hover > s.deepen ? 0.5 : 0.35; // ink soaks in slowly and lifts a little faster
			s.deepen += (s.hover - s.deepen) * (1 - Math.exp(-dt / tau));
			if (Math.abs(s.hover - s.deepen) > 0.002) busy = true;
			else s.deepen = s.hover;
			if (s.t0 >= 0) {
				const t = (now - s.t0) / 1000;
				const reach = Math.hypot(Math.max(s.px, s.w - s.px), s.h) + 8;
				s.front = reach * (1 - Math.exp(-t * 1.7)); // viscous: quick at first, then it drags
				s.ring = smooth(0, 0.18, t) * (1 - smooth(1.0, 1.7, t));
				s.breath = t < 2.4 ? Math.exp(-Math.pow(t - 1.85, 2) / 0.06) : 0;
				s.spread = 1.4 * smooth(0.1, 1.6, t);
				s.settle = smooth(0.35, 2.0, t);
				if (t < BLOOM) busy = true;
				else Object.assign(s, { front: 0, ring: 0, breath: 0, t0: -1 });
			}
			draw();
			raf = busy ? requestAnimationFrame(tick) : 0;
			if (!raf) last = 0;
		};
		const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };

		pool.current = {
			hover(on) {
				s.hover = on ? 1 : 0;
				if (reducedMotion()) { s.deepen = s.hover; draw(); } else kick();
			},
			open(x, y) {
				if (s.opened) return;
				s.opened = true;
				if (reducedMotion()) { s.settle = 1; s.spread = 1.4; draw(); return; }
				s.px = x;
				s.py = s.h - y; // the shader's y runs up
				s.t0 = performance.now();
				kick();
			},
			reset() {
				Object.assign(s, { opened: false, t0: -1, settle: 0, spread: 0, front: 0, ring: 0, breath: 0 });
				draw();
			},
		};

		if (!colours()) return;
		gl.uniform1f(u('seed'), 1.7);
		resize();
		setReady(true);

		const sized = new ResizeObserver(resize);
		sized.observe(face);
		const themed = new MutationObserver(() => { colours(); draw(); });
		themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
		const scheme = window.matchMedia?.('(prefers-color-scheme: dark)');
		const onScheme = () => { colours(); draw(); };
		scheme?.addEventListener('change', onScheme);
		const onLost = (event: Event) => { event.preventDefault(); lost = true; setReady(false); };
		el.addEventListener('webglcontextlost', onLost);
		// A press opens a new conversation by reloading the page while the pool still blooms, and Safari's engine drew
		// the pool as a square black box for a frame or two as the page went (final dogfood of the map cards,
		// 2026-12-15). Giving the context back as the page goes stops it. A page kept for Back keeps its pool.
		const onHide = (event: PageTransitionEvent) => { if (!event.persisted) gl.getExtension('WEBGL_lose_context')?.loseContext(); };
		window.addEventListener('pagehide', onHide);
		return () => {
			cancelAnimationFrame(raf);
			sized.disconnect();
			themed.disconnect();
			scheme?.removeEventListener('change', onScheme);
			el.removeEventListener('webglcontextlost', onLost);
			window.removeEventListener('pagehide', onHide);
			pool.current = { open() {}, reset() {}, hover() {} };
			setReady(false);
		};
	}, [body, canvas]);

	return { ready, pool };
}
