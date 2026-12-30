import type { Pose } from "./motion";

/**
 * Draws the portrait with one WebGL shader that gently bends the original
 * photo. Everything stays photographic; only the irises and the eyelid edge
 * are drawn, using colours and positions measured from the photo.
 *
 * All measurements below are in pixels of the source photo and only fit
 * public/portrait/ganiyu.webp. A different photo needs new measurements.
 */
export const PORTRAIT_SRC = "/portrait/ganiyu.webp";
/** The part of the photo the image covers: left, top, width, height. */
export const PORTRAIT_BOX = { x: 146, y: 176, w: 490, h: 730 } as const;
/** Midpoint between the eyes, as a fraction of the box. */
export const EYES_AT = { x: (326 - PORTRAIT_BOX.x) / PORTRAIT_BOX.w, y: (303 - PORTRAIT_BOX.y) / PORTRAIT_BOX.h };

const VERTEX = `
attribute vec2 corner;
varying vec2 at;
void main() {
  at = vec2(corner.x * .5 + .5, .5 - corner.y * .5);
  gl_Position = vec4(corner, 0., 1.);
}`;

const FRAGMENT = `
precision highp float;
varying vec2 at;
uniform sampler2D photo;
uniform vec4 box;
uniform vec2 gaze, head, light;
uniform float lid, brow, smile, breath, tilt, scroll, parallax, glow, texel, verge;

float blob(vec2 p, vec2 c, vec2 r) { vec2 d = (p - c) / r; return exp(-dot(d, d)); }
float curve(vec3 k, float u) { return k.x + u * (k.y + u * k.z); }
vec4 sampleAt(vec2 p) { return texture2D(photo, (p - box.xy) / box.zw); }

// c: eye centre x and half width. top/bottom: lid curves. iris: centre and radius.
void eye(vec2 p, vec2 c, vec3 top, vec3 bottom, vec3 iris, vec2 gaze, inout vec2 src, inout vec4 ball, inout vec2 lids) {
  float u = (p.x - c.x) / c.y;
  if (abs(u) > 1.25 || p.y < top.x - 9. || p.y > bottom.x + 5.) return;
  // The upper lid lifts a little when looking up, as a real one does.
  float t = curve(top, u) - max(-gaze.y, 0.) * .7, b = curve(bottom, u);
  float inside = clamp(1. - u * u, 0., 1.);
  float edge = t + lid * (b - t + .3) * min(1., inside * 4.);

  // Eyeball: only shown inside the opening, so the iris can never leave the eye.
  float open = smoothstep(-.5, 1.1, p.y - t) * smoothstep(-.5, 1., b - p.y) * smoothstep(.02, .3, inside);
  vec2 centre = iris.xy + gaze * vec2(4.9, 1.8);
  float d = length((p - centre) * vec2(1., .97)) / iris.z;
  vec2 q = (p - centre) / iris.z;
  // Whites: greyer toward the corners, pink at the inner one.
  vec3 white = vec3(.66, .575, .585) * mix(1., .55, u * u);
  float inner = c.x < 326. ? u : -u;
  white = mix(white, vec3(.40, .25, .235), smoothstep(.45, .95, inner));
  // Very dark brown iris: a little light glows through its lower half, and the
  // sky reflects softly near the top. The pupil barely separates from it.
  vec3 brown = mix(vec3(.040, .032, .034), vec3(.135, .085, .066), smoothstep(-.35, .75, q.y) * smoothstep(1., .5, d));
  brown *= .88 + .12 * sin(atan(q.y, q.x) * 23.) * smoothstep(.35, .6, d);
  brown = mix(vec3(.016, .013, .016), brown, smoothstep(.34, .56, d));
  brown *= 1. - .55 * smoothstep(.72, 1., d);
  vec3 col = mix(brown, white, smoothstep(.84, 1.12, d));
  col *= mix(.24, 1., smoothstep(-.2, 4.4, p.y - edge)) * mix(.8, 1., smoothstep(-.2, 1.6, b - p.y));
  // Reflections stay almost still while the iris moves beneath them.
  vec2 glint = iris.xy + gaze * vec2(2.6, .9);
  col += vec3(.60, .66, .70) * blob(p, glint + vec2(2.5, -1.3), vec2(.85, .95));
  col += vec3(.085, .105, .125) * blob(p, glint + vec2(-1.2, -1.5), vec2(2.6, 1.3));
  col += vec3(.10, .09, .09) * blob(p, vec2(centre.x, b - .5), vec2(5., .45)); // wet lower lid
  if (open > ball.a) ball = vec4(col, open);

  // Eyelid: the real lid skin is stretched down to the closing edge.
  if (lid > .001 && abs(u) < 1.12) {
    float start = t - 7.;
    if (p.y > start && p.y < edge) src.y = start + (p.y - start) * (t - start) / max(edge - start, .1);
    float side = smoothstep(1.08, .82, abs(u));
    lids.x = max(lids.x, side * smoothstep(-5., 0., p.y - t) * smoothstep(0., 1.1, edge - p.y));
    lids.y = max(lids.y, side * exp(-pow((p.y - edge) / 1.05, 2.)));
    ball.a *= smoothstep(-.2, .7, p.y - edge);
  }
}

void main() {
  vec2 p = box.xy + at * box.zw;

  // Depth: chest, head, face and nose each drift a little further than the last.
  float headW = smoothstep(442., 378., p.y);
  float chest = smoothstep(906., 470., p.y);
  vec2 drift = head * parallax;
  p -= drift * vec2(2.4, 1.2) * chest;
  if (p.y < 460.) {
    p -= drift * vec2(4.2, 2.6) * headW;
    // The face is treated as a rounded surface: its middle travels, its outline
    // stays, so the head reads as turning rather than sliding.
    vec2 dome = (p - vec2(338., 312.)) / vec2(80., 118.);
    p -= drift * vec2(5.6, 3.4) * max(0., 1. - dot(dome, dome)) * headW;
    p -= drift * vec2(2.2, 1.4) * blob(p, vec2(323., 322.), vec2(19., 25.));
  } else if (p.y > 560.) {
    p -= drift * vec2(1.8, 1.1) * blob(p, vec2(292., 738.), vec2(110., 75.)); // hands are nearest
  }
  p.y -= scroll * parallax * (5. * chest + 3. * headW);

  bool isHead = p.y < 460.; // everything below skips the face maths
  // Head turns around the neck; shoulders rise with each breath.
  if (isHead) {
    float a = -tilt * headW, s = sin(a), c = cos(a);
    vec2 n = p - vec2(345., 412.);
    p = vec2(345., 412.) + vec2(n.x * c - n.y * s, n.x * s + n.y * c);
  }
  p.y += breath * 1.1 * chest;
  p.x -= (p.x - 370.) * breath * .0022 * blob(p, vec2(370., 560.), vec2(210., 150.));

  // Expression, kept very small so the face stays the same face.
  if (isHead) {
    p.y += brow * 1.7 * (blob(p, vec2(293., 287.), vec2(18., 8.)) + blob(p, vec2(355., 283.), vec2(24., 8.)));
    float left = blob(p, vec2(300., 357.), vec2(12., 9.)), right = blob(p, vec2(355., 350.), vec2(12., 9.));
    p += smile * vec2(1.7 * (left - right), 1.8 * (left + right));
  }

  vec2 src = p;
  vec4 ball = vec4(0.);
  vec2 lids = vec2(0.);
  if (isHead) {
    eye(p, vec2(297., 12.), vec3(302.9, -.85, 4.4), vec3(309.9, -.7, -2.9), vec3(298., 305.7, 6.2), gaze + vec2(verge, 0.), src, ball, lids);
    eye(p, vec2(354., 14.5), vec3(296.4, -1.9, 5.4), vec3(303.5, -1.8, -1.7), vec3(356., 299.4, 6.6), gaze - vec2(verge, 0.), src, ball, lids);
  }

  vec4 col = sampleAt(src);           // premultiplied
  if (col.a < .004) { gl_FragColor = vec4(0.); return; }
  col.rgb = mix(col.rgb, ball.rgb, ball.a);
  col.rgb = mix(col.rgb, vec3(.38, .25, .21), lids.x * .5 * lid);
  col.rgb = mix(col.rgb, vec3(.09, .055, .055), lids.y * .85 * smoothstep(.15, .5, lid));

  // Light that follows the cursor: a soft lift on the near side and a thin warm rim.
  vec2 toLight = light - at;
  float near = exp(-dot(toLight, toLight) * 3.2);
  // Rounded head and chest: the side facing the light lifts, the other falls off.
  vec2 facing = mix((p - vec2(372., 640.)) / vec2(250., 420.), (p - vec2(338., 312.)) / vec2(80., 125.), headW);
  float shade = dot(clamp(facing, -1., 1.), clamp(toLight * 1.6, -1., 1.));
  col.rgb *= 1. + (near * .12 + clamp(shade, -1., 1.) * .20) * glow;
  vec2 dir = normalize(toLight + vec2(1e-4)) * texel;
  float rim = clamp(col.a - texture2D(photo, (src - box.xy) / box.zw + dir * 2.2).a, 0., 1.);
  col.rgb += vec3(1., .80, .38) * rim * (.06 + .18 * near) * glow * col.a;
  gl_FragColor = col * (1. - clamp((at.y - .80) / .19, 0., 1.)); // melts away at the waist
}`;

const UNIFORMS = [
  "photo", "box", "gaze", "head", "light", "lid", "brow", "smile",
  "breath", "tilt", "scroll", "parallax", "glow", "texel", "verge",
] as const;

export type PortraitRenderer = {
  resize: (width: number, height: number) => void;
  draw: (pose: Pose, light: { x: number; y: number }, parallax: number, glow: number) => void;
  dispose: () => void;
};

/** False when the browser would draw WebGL on the processor, e.g. hardware acceleration is off. */
export function hasFastGraphics(): boolean {
  const gl = document.createElement("canvas").getContext("webgl", { failIfMajorPerformanceCaveat: true });
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return gl !== null;
}

/** Returns null when WebGL is unavailable; the caller keeps showing the plain photo. */
export function createPortraitRenderer(canvas: HTMLCanvasElement, image: HTMLImageElement): PortraitRenderer | null {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) return null;

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // freed together with the program
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  for (const [key, value] of [
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
  ]) gl.texParameteri(gl.TEXTURE_2D, key, value);

  const u = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(program, n)])) as
    Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  gl.uniform1i(u.photo, 0);
  gl.uniform4f(u.box, PORTRAIT_BOX.x, PORTRAIT_BOX.y, PORTRAIT_BOX.w, PORTRAIT_BOX.h);
  gl.uniform1f(u.texel, 1 / PORTRAIT_BOX.w);

  return {
    resize(width, height) {
      if (canvas.width === width && canvas.height === height) return;
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    },
    draw(pose, light, parallax, glow) {
      gl.uniform2f(u.gaze, pose.gazeX, pose.gazeY);
      gl.uniform2f(u.head, pose.headX, pose.headY);
      gl.uniform2f(u.light, light.x, light.y);
      gl.uniform1f(u.lid, pose.lid);
      gl.uniform1f(u.verge, pose.verge);
      gl.uniform1f(u.brow, pose.brow);
      gl.uniform1f(u.smile, pose.smile);
      gl.uniform1f(u.breath, pose.breath);
      gl.uniform1f(u.tilt, pose.tilt);
      gl.uniform1f(u.scroll, pose.scroll);
      gl.uniform1f(u.parallax, parallax);
      gl.uniform1f(u.glow, glow);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
