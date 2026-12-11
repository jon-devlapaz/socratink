import { useEffect, useState } from 'react';

let known: boolean | undefined;

/** Whether this device draws liquid glass on its GPU. A software renderer (SwiftShader, llvmpipe) draws each
 * frame on the main thread, which held page start for seconds in tests: there the keys keep their plain fill. */
function glassOk(): boolean {
	if (known !== undefined) return known;
	try {
		const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
		const info = gl?.getExtension('WEBGL_debug_renderer_info');
		const renderer = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
		gl?.getExtension('WEBGL_lose_context')?.loseContext();
		known = !!gl && !/swiftshader|llvmpipe|software/i.test(renderer);
	} catch {
		known = false;
	}
	return known;
}

/** False on the server and on the first render, so a prerendered page hydrates; then the device's answer. */
export function useGlassOk(): boolean {
	const [ok, setOk] = useState(false);
	useEffect(() => { setOk(glassOk()); }, []);
	return ok;
}
