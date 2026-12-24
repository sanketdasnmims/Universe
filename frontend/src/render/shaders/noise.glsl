// Value noise from a tiling 64^3 random texture: one fetch per octave.
precision highp sampler3D;
uniform sampler3D uNoise;

vec4 noise4(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return textureLod(uNoise, (i + f + 0.5) / 64.0, 0.0);
}
float noise(vec3 p) { return noise4(p).x; }
vec4 cell(ivec3 i) { return texelFetch(uNoise, i & 63, 0); }

const mat3 OCTAVE = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);

float fbm(vec3 p, int octaves) {
  float sum = 0.0, amp = 0.5, total = 0.0;
  for (int i = 0; i < octaves; i++) {
    sum += amp * noise(p); total += amp;
    amp *= 0.5; p = OCTAVE * p * 2.03 + 7.3;
  }
  return sum / total;
}
// Stops adding octaves once they are finer than a pixel, so close-ups gain detail without shimmer.
float fbmLod(vec3 p, float freq, float px, int octaves) {
  float sum = 0.0, amp = 0.5, total = 0.0;
  p = OCTAVE * p * freq;
  for (int i = 0; i < octaves; i++) {
    float keep = 1.0 - smoothstep(0.25, 0.7, freq * px);
    sum += amp * mix(0.5, noise(p), keep); total += amp;
    if (keep <= 0.0) break;
    amp *= 0.52; p = OCTAVE * p * 2.03 + 7.3; freq *= 2.03;
  }
  return sum / total;
}
float ridged(vec3 p, int octaves) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < octaves; i++) {
    float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
    sum += amp * n * n; amp *= 0.5; p = OCTAVE * p * 2.07 + 3.1;
  }
  return sum;
}
// Distance to the nearest of a set of scattered points: 0 at cell centres, about 1 at the borders.
float cells(vec3 p) {
  ivec3 base = ivec3(floor(p - 0.5));
  float a = 9.0, b = 9.0;
  for (int i = 0; i < 8; i++) {
    ivec3 c = base + ivec3(i & 1, (i >> 1) & 1, i >> 2);
    vec3 d = vec3(c) + 0.5 + (cell(c).xyz - 0.5) * 0.85 - p;
    float s = dot(d, d);
    if (s < a) { b = a; a = s; } else b = min(b, s);
  }
  return 1.0 - smoothstep(0.0, 0.42, sqrt(b) - sqrt(a));
}
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 blackbody(float kelvin) {
  float t = clamp(kelvin, 1000.0, 40000.0) / 100.0;
  vec3 c;
  c.r = t <= 66.0 ? 1.0 : 1.292936 * pow(t - 60.0, -0.1332047);
  c.g = t <= 66.0 ? 0.390082 * log(t) - 0.631841 : 1.129891 * pow(t - 60.0, -0.0755148);
  c.b = t >= 66.0 ? 1.0 : t <= 19.0 ? 0.0 : 0.543207 * log(t - 10.0) - 1.196254;
  return pow(clamp(c, 0.0, 1.0), vec3(2.2));
}
