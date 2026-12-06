// GLSL for the night sky: a moon, twinkling stars and an aurora borealis. Kept in its own file (plain strings) so the same
// shader can be tested outside Three.js. `vDir` is the direction the pixel looks in; `uTime` is seconds.
export const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const SKY_FRAG = `
precision highp float;
varying vec3 vDir;
uniform float uTime;

float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 hash33(vec3 p) { return vec3(hash13(p), hash13(p + 17.3), hash13(p + 41.7)); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }

// one layer of stars: each cell of a 3-D grid may hold one star at a random spot
float starLayer(vec3 d, float scale, float density, float size) {
  vec3 q = d * scale, id = floor(q), f = fract(q) - 0.5;
  float h = hash13(id);
  if (h < density) return 0.0;
  vec3 off = (hash33(id) - 0.5) * 0.7;
  float s = smoothstep(size, 0.0, length(f - off));
  float tw = 0.65 + 0.35 * sin(uTime * (1.5 + 3.0 * hash13(id + 3.1)) + h * 80.0);
  return s * tw * (0.5 + 0.5 * hash13(id + 9.7));
}

vec3 aurora(vec3 d) {
  float e = d.y;
  if (e < 0.05) return vec3(0.0);
  vec2 p = d.xz / (e + 0.25) * 1.4;                  // project the sky onto a high plane so the curtains have perspective
  float t = uTime * 0.07;
  vec3 col = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    vec2 q = p * (0.55 + 0.18 * fk) + vec2(fk * 7.3, -t * (1.0 + 0.4 * fk));
    float w = fbm(q * 0.6 + vec2(t, 0.0)) * 2.2;
    float v = q.y * 0.9 + w + sin(q.x * 0.5 + t * 3.0 + fk) * 0.8;
    float ridge = pow(1.0 - abs(sin(v * 1.6)), 5.0);                    // thin bright curtain lines
    float rays = 0.55 + 0.45 * fbm(vec2(q.x * 5.0, t * 3.0 + fk));       // vertical streaks
    float glow = pow(max(0.0, 1.0 - abs(sin(v * 1.6))), 1.5) * 0.35;     // soft haze around them
    float inten = (ridge + glow) * rays;
    float hgt = smoothstep(0.06, 0.32, e) * (1.0 - smoothstep(0.78, 1.0, e));
    vec3 c = mix(vec3(0.10, 1.00, 0.45), vec3(0.15, 0.85, 0.95), smoothstep(0.15, 0.55, e));
    c = mix(c, vec3(0.70, 0.25, 0.95), smoothstep(0.50, 0.95, e) * (0.5 + 0.5 * sin(fk + t * 4.0)));
    c = mix(c, vec3(1.0, 0.25, 0.55), smoothstep(0.0, 0.22, 0.22 - e) * 0.5);
    col += c * inten * hgt * (0.55 - 0.12 * fk);
  }
  return col;
}

void main() {
  vec3 d = normalize(vDir);
  float e = d.y;
  vec3 col = mix(vec3(0.050, 0.035, 0.110), vec3(0.004, 0.004, 0.022), smoothstep(-0.05, 0.75, e));   // night gradient
  col += vec3(0.06, 0.03, 0.10) * smoothstep(0.35, 0.0, abs(e));                                         // faint glow at the horizon
  float st = starLayer(d, 60.0, 0.88, 0.20) + 0.8 * starLayer(d, 110.0, 0.86, 0.24) + 1.4 * starLayer(d, 28.0, 0.97, 0.13);
  col += vec3(0.85, 0.9, 1.0) * st * smoothstep(0.0, 0.15, e) * 1.8;
  vec3 a = aurora(d);
  col = col * (1.0 - clamp(max(a.r, max(a.g, a.b)), 0.0, 0.7)) + a * 1.15;                              // aurora hides stars behind it a bit
  vec3 moonDir = normalize(vec3(-0.45, 0.55, -0.70));
  float md = dot(d, moonDir);
  col += vec3(0.95, 0.97, 1.0) * smoothstep(0.9993, 0.9996, md) + vec3(0.35, 0.40, 0.70) * pow(max(md, 0.0), 220.0) * 0.55 + vec3(0.12, 0.14, 0.30) * pow(max(md, 0.0), 18.0) * 0.4;
  gl_FragColor = vec4(col, 1.0);
}`;
